import * as THREE from "three";
import { loadModel } from "../scene/worlds/assets";
import { FLAT_RADIUS } from "../scene/worlds/common";

/** Modelos de Poly Haven y su posición inicial en el suelo, alrededor del punto de partida del jugador. */
const ITEMS: { id: string; spawn: THREE.Vector3Tuple; yaw: number }[] = [
  { id: "adjustable_wrench", spawn: [-0.7, 0, -0.4], yaw: 0.6 },
  { id: "rubber_duck_toy", spawn: [0.7, 0, -0.3], yaw: -2.4 },
  { id: "food_apple_01", spawn: [-1.0, 0, 0.4], yaw: 0 },
  { id: "baseball_01", spawn: [1.0, 0, 0.5], yaw: 0 },
  { id: "retro_multimeter", spawn: [0.1, 0, 0.9], yaw: 2.8 },
];

const GRAVITY = 9.8;
/** Distancia extra al radio del objeto dentro de la cual la mano lo agarra directamente. */
const NEAR_GRAB = 0.08;
/** Duración del vuelo hacia la mano al agarrar a distancia, en segundos. */
const PULL_TIME = 0.2;
/** Fracción de velocidad que se conserva en cada bote, y fricción horizontal al tocar el suelo. */
const BOUNCE = 0.3;
const FRICTION = 0.6;
/** Por debajo de esta velocidad un objeto en el suelo se considera en reposo. */
const REST_SPEED = 0.25;
/** Frames de historial de la mano para estimar la velocidad del lanzamiento. */
const VELOCITY_SAMPLES = 6;

interface Item {
  root: THREE.Object3D;
  spawn: THREE.Vector3;
  /** Orientación inicial, para reaparecer tal cual si sale de la zona de juego. */
  spawnQuaternion: THREE.Quaternion;
  radius: number;
  velocity: THREE.Vector3;
  holder: THREE.Object3D | null;
  /** Tiempo restante del vuelo hacia la mano (0 = ya en la mano). */
  pull: number;
  pullFrom: THREE.Vector3;
  resting: boolean;
}

/** Cinco objetos del suelo que se agarran con el gatillo (de cerca o a distancia), se sueltan y se lanzan. */
export class Grabbables {
  /** Mallas de todos los objetos, para el raycast de los mandos. */
  readonly meshes: THREE.Mesh[] = [];
  private readonly items: Item[] = [];
  /** Posiciones recientes de cada mano (en mundo) con su dt, para la velocidad de lanzamiento. */
  private readonly history = new Map<THREE.Object3D, { pos: THREE.Vector3; dt: number }[]>();
  private readonly box = new THREE.Box3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  /** @param scene los objetos cuelgan de la escena (no del mundo) para conservarse entre planetas. */
  constructor(private readonly scene: THREE.Scene) {}

  /** Descarga los modelos y los coloca en el suelo. */
  async load(): Promise<void> {
    const models = await Promise.all(ITEMS.map((item) => loadModel(item.id)));
    models.forEach((model, i) => {
      const { spawn, yaw } = ITEMS[i];
      // Pivote en el centro del objeto: así gira de forma natural en la mano y al lanzarlo.
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.sub(center);
      const root = new THREE.Group().add(model);
      root.rotation.y = yaw;
      root.position.set(spawn[0], center.y - box.min.y, spawn[2]);
      this.scene.add(root);
      const item: Item = {
        root,
        spawn: root.position.clone(),
        spawnQuaternion: root.quaternion.clone(),
        radius: box.getBoundingSphere(new THREE.Sphere()).radius,
        velocity: new THREE.Vector3(),
        holder: null,
        pull: 0,
        pullFrom: new THREE.Vector3(),
        resting: true,
      };
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.item = item;
          this.meshes.push(obj as THREE.Mesh);
        }
      });
      this.items.push(item);
    });
  }

  /**
   * Agarra el objeto más cercano a la mano si está a su alcance; devuelve true si agarró algo.
   * Incluye los que sostiene la otra mano, para poder pasarlos de una mano a otra.
   */
  grabNear(hand: THREE.Object3D): boolean {
    const handPos = hand.getWorldPosition(new THREE.Vector3());
    let best: Item | null = null;
    let bestDist = Infinity;
    for (const item of this.items) {
      if (item.holder === hand) continue;
      const d = item.root.getWorldPosition(this.tmp).distanceTo(handPos) - item.radius;
      if (d < NEAR_GRAB && d < bestDist) [best, bestDist] = [item, d];
    }
    if (!best) return false;
    this.attach(best, hand, 0);
    return true;
  }

  /** Agarra a distancia el objeto de una malla impactada por el rayo: vuela hasta la mano. */
  grabMesh(mesh: THREE.Object3D, hand: THREE.Object3D): void {
    const item = mesh.userData.item as Item | undefined;
    if (item && item.holder !== hand) this.attach(item, hand, PULL_TIME);
  }

  /** Suelta lo que tenga esa mano, con la velocidad que llevaba la mano. */
  release(hand: THREE.Object3D): void {
    for (const item of this.items) {
      if (item.holder !== hand) continue;
      this.scene.attach(item.root);
      item.holder = null;
      item.pull = 0;
      item.resting = false;
      this.handVelocity(hand, item.velocity);
    }
  }

  /** true si la malla pertenece a un objeto agarrable. */
  owns(mesh: THREE.Object3D): boolean {
    return mesh.userData.item !== undefined;
  }

  /** Registra el movimiento de las manos, anima los vuelos hacia la mano y la caída de los objetos sueltos. */
  update(dt: number, hands: THREE.Object3D[]): void {
    for (const hand of hands) this.track(hand, dt);
    for (const item of this.items) {
      if (item.holder) {
        if (item.pull > 0) {
          item.pull = Math.max(0, item.pull - dt);
          // Interpolación con salida suave desde la posición inicial hasta la palma (origen local).
          const t = 1 - item.pull / PULL_TIME;
          item.root.position.copy(item.pullFrom).multiplyScalar(1 - t * t * (3 - 2 * t));
        }
        continue;
      }
      if (!item.resting) this.fall(item, dt);
    }
  }

  /** Cuelga el objeto de la mano conservando su pose en el mundo; con `pull` > 0, luego vuela hasta ella. */
  private attach(item: Item, hand: THREE.Object3D, pull: number): void {
    hand.attach(item.root);
    item.holder = hand;
    item.pull = pull;
    item.pullFrom.copy(item.root.position);
    item.velocity.set(0, 0, 0);
    item.resting = false;
  }

  /** Física mínima: gravedad, bote amortiguado contra y = 0, fricción y vuelta a la postura erguida. */
  private fall(item: Item, dt: number): void {
    const { root, velocity } = item;
    velocity.y -= GRAVITY * dt;
    root.position.addScaledVector(velocity, dt);

    this.box.setFromObject(root);
    const grounded = this.box.min.y <= 0;
    if (grounded) {
      root.position.y -= this.box.min.y;
      if (velocity.y < 0) velocity.y = -velocity.y * BOUNCE;
      velocity.x *= 1 - FRICTION * Math.min(1, dt * 10);
      velocity.z *= 1 - FRICTION * Math.min(1, dt * 10);
      // En el suelo vuelve poco a poco a su postura erguida (la del modelo), conservando hacia dónde miraba:
      // sin colisiones reales, es lo que evita que quede en equilibrio sobre una arista.
      const yaw = new THREE.Euler().setFromQuaternion(root.quaternion, "YXZ").y;
      this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      root.quaternion.slerp(this.tmpQuat, Math.min(1, dt * 8));
      if (velocity.length() < REST_SPEED && root.quaternion.angleTo(this.tmpQuat) < 0.01) {
        velocity.set(0, 0, 0);
        item.resting = true;
      }
    }

    // Fuera de la zona plana el suelo ya no está en y = 0: el objeto vuelve a su sitio.
    if (Math.hypot(root.position.x, root.position.z) > FLAT_RADIUS || root.position.y < -2) {
      root.position.copy(item.spawn);
      root.quaternion.copy(item.spawnQuaternion);
      velocity.set(0, 0, 0);
      item.resting = true;
    }
  }

  /** Guarda la posición actual de la mano en su historial. */
  private track(hand: THREE.Object3D, dt: number): void {
    const samples = this.history.get(hand) ?? [];
    samples.push({ pos: hand.getWorldPosition(new THREE.Vector3()), dt });
    if (samples.length > VELOCITY_SAMPLES) samples.shift();
    this.history.set(hand, samples);
  }

  /** Velocidad media de la mano en los últimos frames. */
  private handVelocity(hand: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    const samples = this.history.get(hand) ?? [];
    out.set(0, 0, 0);
    if (samples.length < 2) return out;
    const elapsed = samples.slice(1).reduce((sum, s) => sum + s.dt, 0);
    return out.subVectors(samples[samples.length - 1].pos, samples[0].pos).divideScalar(Math.max(elapsed, 1e-3));
  }
}
