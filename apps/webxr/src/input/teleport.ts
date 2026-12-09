import * as THREE from "three";
import type { ControllerState } from "./controllers";

/** Velocidad inicial del arco de teletransporte (m/s); con 7 m/s el alcance máximo ronda los 5 m. */
const ARC_SPEED = 7;
const GRAVITY = 9.8;
const ARC_SEGMENTS = 40;
const ARC_TIME_STEP = 0.03;
/** Umbral del stick hacia delante para empezar a apuntar, y zona muerta para confirmar al soltar. */
const AIM_THRESHOLD = -0.6;
const RELEASE_THRESHOLD = -0.3;

const VALID_COLOR = 0x5dff8a;
const INVALID_COLOR = 0xff5d5d;

/** Rectángulo del suelo (x, z). */
export interface FloorRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Zona transitable: el suelo de la habitación menos unas zonas bloqueadas (p. ej. el espejo). */
export class PlayArea {
  /**
   * @param bounds rectángulo por el que puede moverse el jugador.
   * @param blocked rectángulos dentro de `bounds` donde no se puede estar (no atravesar objetos sólidos).
   */
  constructor(
    readonly bounds: FloorRect,
    readonly blocked: FloorRect[] = [],
  ) {}

  /** Indica si un punto del suelo (x, z) está dentro del área permitida. */
  contains(point: THREE.Vector3): boolean {
    return inside(point, this.bounds) && !this.blocked.some((rect) => inside(point, rect));
  }

  /** Devuelve el desplazamiento XZ necesario para devolver un punto al área (cero si ya está dentro). */
  correction(point: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const x = THREE.MathUtils.clamp(point.x, minX, maxX);
    const z = THREE.MathUtils.clamp(point.z, minZ, maxZ);
    out.set(x - point.x, 0, z - point.z);
    for (const rect of this.blocked) {
      if (!inside(new THREE.Vector3(x, 0, z), rect)) continue;
      // Salir por el lado más cercano de la zona bloqueada, el empujón más pequeño posible.
      const exits: [number, number][] = [
        [rect.minX - x, 0],
        [rect.maxX - x, 0],
        [0, rect.minZ - z],
        [0, rect.maxZ - z],
      ];
      const [dx, dz] = exits.reduce((a, b) => (Math.hypot(...a) <= Math.hypot(...b) ? a : b));
      out.x += dx;
      out.z += dz;
    }
    return out;
  }
}

/** true si el punto (x, z) cae dentro del rectángulo. */
function inside(point: THREE.Vector3, rect: FloorRect): boolean {
  return point.x >= rect.minX && point.x <= rect.maxX && point.z >= rect.minZ && point.z <= rect.maxZ;
}

interface AimState {
  aiming: boolean;
  target: THREE.Vector3 | null;
}

/**
 * Teletransporte con arco parabólico: stick hacia delante para apuntar, soltar para saltar.
 * Mueve el rig del jugador de forma que la cabeza (no el centro del espacio real) quede en el destino.
 */
export class Teleport {
  private readonly arc: THREE.Line;
  private readonly arcAttr: THREE.BufferAttribute;
  private readonly arcMaterial: THREE.LineBasicMaterial;
  private readonly marker: THREE.Mesh;
  private readonly markerMaterial: THREE.MeshBasicMaterial;
  private readonly aims = new Map<ControllerState, AimState>();
  private readonly head = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  /** Crea el arco y el marcador de destino (ocultos hasta que se apunte). */
  constructor(
    scene: THREE.Scene,
    private readonly player: THREE.Object3D,
    private readonly camera: THREE.Camera,
    private readonly states: ControllerState[],
    private readonly area: PlayArea,
  ) {
    this.arcAttr = new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 1) * 3), 3);
    this.arcMaterial = new THREE.LineBasicMaterial({ color: VALID_COLOR });
    this.arc = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", this.arcAttr), this.arcMaterial);
    // Los vértices se reescriben cada frame; la bounding sphere inicial no sirve para el culling.
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    scene.add(this.arc);

    this.markerMaterial = new THREE.MeshBasicMaterial({ color: VALID_COLOR, side: THREE.DoubleSide });
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 32).rotateX(-Math.PI / 2), this.markerMaterial);
    this.marker.visible = false;
    scene.add(this.marker);

    for (const state of states) this.aims.set(state, { aiming: false, target: null });
  }

  /** Lee los sticks, dibuja el arco, ejecuta el salto al soltar y mantiene al jugador dentro del área. */
  update(): void {
    this.arc.visible = this.marker.visible = false;
    for (const state of this.states) {
      const aim = this.aims.get(state)!;
      // xr-standard: ejes 2/3 = stick (x, y); y negativo = hacia delante.
      const stickY = state.source?.gamepad?.axes[3] ?? 0;
      if (!aim.aiming && stickY < AIM_THRESHOLD) aim.aiming = true;
      if (aim.aiming && stickY > RELEASE_THRESHOLD) {
        aim.aiming = false;
        if (aim.target && this.area.contains(aim.target)) this.teleportTo(aim.target);
      }
      state.ray.visible = !aim.aiming;
      aim.target = aim.aiming ? this.drawArc(state.controller) : null;
    }
    this.keepInside();
  }

  /** true si ese mando está apuntando un teletransporte (stick hacia delante). */
  isAiming(state: ControllerState): boolean {
    return this.aims.get(state)?.aiming ?? false;
  }

  /** Coloca el rig para que la cabeza quede sobre el punto indicado. */
  teleportTo(target: THREE.Vector3): void {
    this.camera.getWorldPosition(this.head);
    this.player.position.x += target.x - this.head.x;
    this.player.position.z += target.z - this.head.z;
  }

  /** Muestrea la parábola desde el mando hasta el plano del suelo; devuelve el punto de impacto. */
  private drawArc(controller: THREE.XRTargetRaySpace): THREE.Vector3 | null {
    const origin = controller.getWorldPosition(new THREE.Vector3());
    const velocity = controller.getWorldDirection(new THREE.Vector3()).negate().multiplyScalar(ARC_SPEED);
    let hit: THREE.Vector3 | null = null;
    let count = 0;
    const prev = origin.clone();
    for (let i = 0; i <= ARC_SEGMENTS; i++) {
      const t = i * ARC_TIME_STEP;
      const p = this.tmp.copy(origin).addScaledVector(velocity, t);
      p.y -= 0.5 * GRAVITY * t * t;
      if (p.y <= 0) {
        // Interpolar el cruce exacto con y = 0 para que el marcador no salte entre muestras.
        const k = prev.y / (prev.y - p.y);
        hit = prev.clone().lerp(p, k).setY(0);
        this.arcAttr.setXYZ(count++, hit.x, hit.y, hit.z);
        break;
      }
      this.arcAttr.setXYZ(count++, p.x, p.y, p.z);
      prev.copy(p);
    }
    this.arc.geometry.setDrawRange(0, count);
    this.arcAttr.needsUpdate = true;

    const valid = hit !== null && this.area.contains(hit);
    const color = valid ? VALID_COLOR : INVALID_COLOR;
    this.arcMaterial.color.setHex(color);
    this.markerMaterial.color.setHex(color);
    this.arc.visible = true;
    if (hit) {
      this.marker.position.copy(hit).setY(0.01);
      this.marker.visible = true;
    }
    return hit;
  }

  /** Si el jugador camina físicamente fuera del área (o hacia el espejo), lo devuelve al borde. */
  private keepInside(): void {
    this.camera.getWorldPosition(this.head);
    const fix = this.area.correction(this.head, this.tmp);
    this.player.position.add(fix);
  }
}
