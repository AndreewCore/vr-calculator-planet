import * as THREE from "three";
import type { Dimension } from "../dimensions/Dimension";
import type { RoomBounds } from "../scene/Room";
import { DimensionalObject } from "./DimensionalObject";
import type { ShapeSpec } from "./shapeCatalog";

const GRAVITY = 9.8;
/** Fracción de velocidad que se conserva en cada bote, y fricción horizontal al tocar el suelo. */
const BOUNCE = 0.3;
const FRICTION = 0.6;
/** Por debajo de esta velocidad una figura en el suelo se considera en reposo. */
const REST_SPEED = 0.25;
/** Brillo propio de una figura fuera de la dimensión del jugador (fracción del color de su dimensión). */
const GLOW = 0.3;

/** Vuelo sin mano, en coordenadas del mundo. */
interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  duration: number;
  remaining: number;
}

/** Suavizado de entrada y salida para los vuelos. */
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Figura geométrica agarrable con una física mínima (el equivalente a un objeto con Rigidbody en Unity).
 * Puede estar en reposo, cayendo, en la mano (con un vuelo previo hasta ella) o en un vuelo libre.
 */
export class ShapeItem extends DimensionalObject {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly radius: number;
  readonly velocity = new THREE.Vector3();
  private readonly spawn: THREE.Vector3;
  private readonly spawnQuaternion: THREE.Quaternion;
  /** Mano que la sostiene, o null si está suelta. */
  private holder: THREE.Object3D | null = null;
  /** Vuelo hacia la mano: tiempo restante, duración y posición local inicial respecto a la mano. */
  private pull = { remaining: 0, duration: 1, from: new THREE.Vector3() };
  private flight: Flight | null = null;
  private resting = true;
  private readonly box = new THREE.Box3();
  private readonly upright = new THREE.Quaternion();

  /** Crea la figura apoyada en el suelo en su punto de aparición. */
  constructor(
    readonly spec: ShapeSpec,
    readonly home: Dimension,
  ) {
    super(home);
    const geometry = spec.geometry();
    // Pivote en el centro de la figura: así gira de forma natural en la mano y al lanzarla.
    geometry.center();
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.35, metalness: 0.1 }));
    this.mesh.receiveShadow = true;
    this.mesh.userData.item = this;
    this.root.name = spec.name;
    this.root.add(this.mesh);
    this.root.rotation.y = spec.yaw;
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root);
    this.root.position.set(spec.spawn[0], -box.min.y, spec.spawn[1]);
    this.radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    this.spawn = this.root.position.clone();
    this.spawnQuaternion = this.root.quaternion.clone();
    this.moveTo(home);
  }

  /** Figura dueña de una malla, si la malla es de una figura. */
  static of(object: THREE.Object3D): ShapeItem | null {
    return (object.userData.item as ShapeItem | undefined) ?? null;
  }

  /** Posición en el mundo (la figura cuelga de la escena salvo cuando está en la mano). */
  get position(): THREE.Vector3 {
    return this.root.position;
  }

  /** Mano que la sostiene, o null. */
  get heldBy(): THREE.Object3D | null {
    return this.holder;
  }

  /** true si la mueve la física (ni en la mano ni en un vuelo guiado). */
  get isFree(): boolean {
    return !this.holder && !this.flight;
  }

  /** Cuelga la figura de la mano conservando su pose en el mundo; con `pullTime` > 0, luego vuela hasta ella. */
  attachTo(hand: THREE.Object3D, pullTime: number): void {
    hand.attach(this.root);
    this.holder = hand;
    this.flight = null;
    this.pull = { remaining: pullTime, duration: pullTime || 1, from: this.root.position.clone() };
    this.velocity.set(0, 0, 0);
    this.resting = false;
  }

  /** Suelta la figura en la escena con la velocidad dada (la de la mano, para lanzarla). */
  release(scene: THREE.Scene, velocity: THREE.Vector3): void {
    scene.attach(this.root);
    this.holder = null;
    this.pull.remaining = 0;
    this.velocity.copy(velocity);
    this.resting = false;
  }

  /** Vuela en línea recta hasta un punto del mundo y después cae. */
  flyTo(to: THREE.Vector3, duration: number): void {
    this.flight = { from: this.root.position.clone(), to: to.clone(), duration, remaining: duration };
    this.velocity.set(0, 0, 0);
    this.resting = false;
  }

  /** Lanza la figura con una velocidad inicial. */
  launch(velocity: THREE.Vector3): void {
    this.velocity.copy(velocity);
    this.resting = false;
  }

  /** Vuelve a su sitio y a su dimensión de origen, soltándola de la mano si hace falta. */
  reset(scene: THREE.Scene): void {
    scene.add(this.root);
    this.root.position.copy(this.spawn);
    this.root.quaternion.copy(this.spawnQuaternion);
    this.holder = null;
    this.pull.remaining = 0;
    this.flight = null;
    this.velocity.set(0, 0, 0);
    this.resting = true;
    this.moveTo(this.home);
  }

  /**
   * Avanza el vuelo hacia la mano, el vuelo libre o la física, según el estado.
   * @param afterMove se llama con la física ya movida pero antes de chocar con las paredes: es cuando hay
   *   que comprobar si la figura entra en un espejo, porque el cristal está pegado a la pared y el rebote
   *   invertiría antes la velocidad.
   */
  update(dt: number, bounds: RoomBounds, afterMove?: (item: ShapeItem) => void): void {
    if (this.holder) this.updatePull(dt);
    else if (this.flight) this.updateFlight(dt);
    else if (!this.resting) this.updatePhysics(dt, bounds, afterMove);
  }

  /** Brilla con el color de su dimensión si no es la del jugador, y solo proyecta sombra en la del jugador. */
  protected override onDimensionChanged(dimension: Dimension): void {
    const material = this.mesh.material;
    if (dimension.isOrigin) material.emissive.setRGB(0, 0, 0);
    else material.emissive.copy(dimension.accent).multiplyScalar(GLOW);
    // El mapa de sombras se calcula con la cámara del jugador: fuera de su dimensión no aportaría nada.
    this.mesh.castShadow = dimension.isOrigin;
  }

  /** Interpolación suave desde la posición inicial hasta la palma (origen local de la mano). */
  private updatePull(dt: number): void {
    if (this.pull.remaining <= 0) return;
    this.pull.remaining = Math.max(0, this.pull.remaining - dt);
    const t = 1 - this.pull.remaining / this.pull.duration;
    this.root.position.copy(this.pull.from).multiplyScalar(1 - smoothstep(t));
  }

  /** Avanza el vuelo libre; al terminarlo la figura queda a merced de la gravedad. */
  private updateFlight(dt: number): void {
    const flight = this.flight!;
    flight.remaining = Math.max(0, flight.remaining - dt);
    const t = 1 - flight.remaining / flight.duration;
    this.root.position.lerpVectors(flight.from, flight.to, smoothstep(t));
    if (flight.remaining === 0) this.flight = null;
  }

  /** Física mínima: gravedad, botes amortiguados contra suelo, paredes y techo, fricción y vuelta a la postura erguida. */
  private updatePhysics(dt: number, bounds: RoomBounds, afterMove?: (item: ShapeItem) => void): void {
    const { root, velocity } = this;
    velocity.y -= GRAVITY * dt;
    root.position.addScaledVector(velocity, dt);
    afterMove?.(this);
    this.bounceOffWalls(bounds);

    this.box.setFromObject(root);
    if (this.box.min.y <= 0) {
      root.position.y -= this.box.min.y;
      if (velocity.y < 0) velocity.y = -velocity.y * BOUNCE;
      velocity.x *= 1 - FRICTION * Math.min(1, dt * 10);
      velocity.z *= 1 - FRICTION * Math.min(1, dt * 10);
      // Sin colisiones reales, volver poco a poco a la postura de origen (conservando hacia dónde mira)
      // evita que quede en equilibrio sobre una arista.
      const yaw = new THREE.Euler().setFromQuaternion(root.quaternion, "YXZ").y;
      this.upright.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      root.quaternion.slerp(this.upright, Math.min(1, dt * 8));
      if (velocity.length() < REST_SPEED && root.quaternion.angleTo(this.upright) < 0.01) {
        velocity.set(0, 0, 0);
        this.resting = true;
      }
    }

    // Red de seguridad por si algo atraviesa el suelo.
    if (root.position.y < -2) this.reset(root.parent as THREE.Scene);
  }

  /** Mantiene la figura dentro de la habitación, devolviendo parte de la velocidad al chocar. */
  private bounceOffWalls(bounds: RoomBounds): void {
    const { root, velocity, radius } = this;
    const limits: [axis: "x" | "y" | "z", min: number, max: number][] = [
      ["x", bounds.minX + radius, bounds.maxX - radius],
      ["z", bounds.minZ + radius, bounds.maxZ - radius],
      ["y", -Infinity, bounds.height - radius],
    ];
    for (const [axis, min, max] of limits) {
      if (root.position[axis] < min && velocity[axis] < 0) {
        root.position[axis] = min;
        velocity[axis] *= -BOUNCE;
      } else if (root.position[axis] > max && velocity[axis] > 0) {
        root.position[axis] = max;
        velocity[axis] *= -BOUNCE;
      }
    }
  }
}
