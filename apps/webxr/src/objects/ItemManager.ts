import * as THREE from "three";
import type { Updatable } from "../core/Updatable";
import type { Dimension } from "../dimensions/Dimension";
import type { DimensionSet } from "../dimensions/DimensionSet";
import type { DimensionMirror } from "../dimensions/DimensionMirror";
import { LaserTracer, type LaserHit, type TargetProvider } from "../dimensions/LaserTracer";
import type { RoomBounds } from "../scene/Room";
import { SHAPES, type ShapeSpec } from "./shapeCatalog";
import { ShapeItem } from "./ShapeItem";

/** Distancia extra al radio de la figura dentro de la cual la mano la agarra directamente. */
const NEAR_GRAB = 0.08;
/** Duración del vuelo hacia la mano al agarrar a distancia, en segundos. */
const PULL_TIME = 0.2;
/** Vuelo más lento al sacar una figura de un espejo, para que se vea cruzar el cristal. */
const MIRROR_PULL_TIME = 0.6;
/** Distancia delante del cristal a la que se deja caer una figura sacada de un espejo sin mando. */
const DROP_DISTANCE = 0.9;
/** Velocidad horizontal con que se lanza una figura contra un espejo desde el escritorio. */
const LAUNCH_SPEED = 4.5;
const GRAVITY = 9.8;
/**
 * Tiempo normalizado en que un vuelo con salida y llegada suaves (smoothstep) ha recorrido la fracción
 * `s` del camino: la inversa cerrada de 3t² − 2t³.
 */
function smoothstepInverse(s: number): number {
  return 0.5 - Math.sin(Math.asin(1 - 2 * THREE.MathUtils.clamp(s, 0, 1)) / 3);
}

/** Frames de historial de la mano para estimar la velocidad del lanzamiento. */
const VELOCITY_SAMPLES = 6;

/**
 * Dueño de todas las figuras (el equivalente a un manager en Unity): las agarra y suelta con las manos,
 * las saca de los espejos, las mete en ellos al lanzarlas contra el cristal y avanza su física.
 * Solo las figuras de la dimensión del jugador se pueden tocar con la mano.
 */
export class ItemManager implements Updatable, TargetProvider {
  readonly items: ShapeItem[];
  private mirrors: readonly DimensionMirror[] = [];
  private hands: readonly THREE.Object3D[] = [];
  /** Posiciones recientes de cada mano (en mundo) con su dt, para la velocidad de lanzamiento. */
  private readonly history = new Map<THREE.Object3D, { pos: THREE.Vector3; dt: number }[]>();

  /** Crea las figuras del catálogo, cada una en su dimensión, y las añade a la escena. */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly dimensions: DimensionSet,
    private readonly bounds: RoomBounds,
    specs: readonly ShapeSpec[] = SHAPES,
  ) {
    this.items = specs.map((spec) => new ShapeItem(spec, dimensions.get(spec.dimension)));
    for (const item of this.items) scene.add(item.root);
  }

  /** Espejos que las figuras lanzadas pueden atravesar. */
  setMirrors(mirrors: readonly DimensionMirror[]): void {
    this.mirrors = mirrors;
  }

  /** Manos cuyo movimiento se registra para calcular la velocidad al soltar. */
  setHands(hands: readonly THREE.Object3D[]): void {
    this.hands = hands;
  }

  /** Mallas de las figuras que están en esa dimensión (las sostenidas se excluyen: no se apuntan a sí mismas). */
  targetsIn(dimension: Dimension): THREE.Object3D[] {
    return this.items.filter((item) => item.dimension === dimension && !item.heldBy).map((item) => item.mesh);
  }

  /**
   * Agarra la figura de la dimensión del jugador más cercana a la mano, si está a su alcance; devuelve true
   * si agarró algo. Incluye las que sostiene la otra mano, para poder pasarlas de una mano a otra.
   */
  grabNear(hand: THREE.Object3D): boolean {
    const handPos = hand.getWorldPosition(new THREE.Vector3());
    const tmp = new THREE.Vector3();
    let best: ShapeItem | null = null;
    let bestDist = Infinity;
    for (const item of this.items) {
      // La mano puede estar justo donde está una figura de otra dimensión, pero esa no existe aquí.
      if (item.heldBy === hand || !item.dimension.isOrigin) continue;
      const d = item.root.getWorldPosition(tmp).distanceTo(handPos) - item.radius;
      if (d < NEAR_GRAB && d < bestDist) [best, bestDist] = [item, d];
    }
    if (!best) return false;
    best.attachTo(hand, 0);
    return true;
  }

  /**
   * Actúa sobre lo que tocó el rayo: una figura de la dimensión del jugador vuela a la mano; una de otra
   * dimensión sale primero del espejo.
   */
  grabHit(hit: LaserHit, hand: THREE.Object3D): void {
    const item = ShapeItem.of(hit.object);
    if (!item || item.heldBy === hand) return;
    if (hit.path.length === 0) return item.attachTo(hand, PULL_TIME);
    this.bringOut(item, hit);
    this.rippleOnCrossing(hit.path[0], item.position, hand.getWorldPosition(new THREE.Vector3()), MIRROR_PULL_TIME);
    item.attachTo(hand, MIRROR_PULL_TIME);
  }

  /**
   * Variante sin mando (escritorio): una figura de otra dimensión sale del espejo volando hacia quien mira
   * y cae delante del cristal.
   * @param viewer punto desde el que se miraba; el vuelo sigue esa línea, que cruza el cristal.
   */
  dropHit(hit: LaserHit, viewer: THREE.Vector3): void {
    const item = ShapeItem.of(hit.object);
    if (!item || hit.path.length === 0) return;
    this.bringOut(item, hit);
    const plane = hit.path[0].plane();
    const from = item.position;
    const start = plane.distanceToPoint(from);
    const end = plane.distanceToPoint(viewer);
    // Punto de la línea figura→ojo a DROP_DISTANCE delante del cristal (sin pasar del propio ojo).
    const t = Math.min(1, (DROP_DISTANCE - start) / Math.max(end - start, 1e-3));
    const to = from.clone().lerp(viewer, t);
    this.rippleOnCrossing(hit.path[0], from, to, MIRROR_PULL_TIME);
    item.flyTo(to, MIRROR_PULL_TIME);
  }

  /** Lanza una figura en parábola hacia el centro del cristal de un espejo (escritorio: probar la entrada). */
  launchAt(object: THREE.Object3D, mirror: DimensionMirror): void {
    const item = ShapeItem.of(object);
    if (!item || !item.isFree) return;
    const target = mirror.surface.getWorldPosition(new THREE.Vector3());
    const delta = target.sub(item.position);
    const horizontal = Math.hypot(delta.x, delta.z);
    const time = Math.max(horizontal / LAUNCH_SPEED, 0.1);
    // Altura inicial necesaria para llegar a la del centro del cristal en ese tiempo.
    const vy = (delta.y + 0.5 * GRAVITY * time * time) / time;
    item.launch(new THREE.Vector3(delta.x / time, vy, delta.z / time));
  }

  /** Suelta lo que tenga esa mano, con la velocidad que llevaba la mano. */
  release(hand: THREE.Object3D): void {
    const velocity = this.handVelocity(hand);
    for (const item of this.items) if (item.heldBy === hand) item.release(this.scene, velocity);
  }

  /** Devuelve todas las figuras a su sitio y a su dimensión de origen. */
  reset(): void {
    for (const item of this.items) item.reset(this.scene);
  }

  /** Registra las manos y avanza todas las figuras, pasando de dimensión las que entran en un espejo. */
  update(dt: number): void {
    for (const hand of this.hands) this.track(hand, dt);
    for (const item of this.items) item.update(dt, this.bounds, (moving) => this.enterMirror(moving));
  }

  /**
   * Saca una figura de su dimensión a la del jugador, colocándola donde se veía a través de los espejos.
   * Los espejos interiores del camino ondean al momento: se ven pequeños y lejos, la onda solo acompaña.
   */
  private bringOut(item: ShapeItem, hit: LaserHit): void {
    for (let i = 1; i < hit.path.length; i++) hit.path[i].ripple(hit.bounces[i]);
    LaserTracer.applyApparentPose(item.root, hit.path);
    item.moveTo(this.dimensions.origin);
  }

  /**
   * Abre una onda en el cristal donde lo cruza un vuelo de `from` (detrás) a `to` (delante), retrasada hasta
   * el instante en que la figura llega al cristal.
   */
  private rippleOnCrossing(mirror: DimensionMirror, from: THREE.Vector3, to: THREE.Vector3, duration: number): void {
    const plane = mirror.plane();
    const behind = -plane.distanceToPoint(from);
    const ahead = plane.distanceToPoint(to);
    const s = behind / Math.max(behind + ahead, 1e-6);
    mirror.ripple(from.clone().lerp(to, s), smoothstepInverse(s) * duration);
  }

  /**
   * Si la figura toca el cristal de un espejo de su dimensión, pasa a la dimensión del otro lado: su pose y
   * su velocidad se reflejan, así que sigue volando dentro del reflejo.
   */
  private enterMirror(item: ShapeItem): void {
    const mirror = this.mirrors.find((m) => m.home === item.dimension && m.absorbs(item.position, item.radius, item.velocity));
    if (!mirror) return;
    mirror.ripple(item.position);
    mirror.reflectPose(item.root);
    mirror.reflectVector(item.velocity);
    // El reflejo de un punto pegado al cristal queda detrás: se adelanta para que no vuelva a tocarlo.
    const plane = mirror.plane();
    const gap = item.radius - plane.distanceToPoint(item.position);
    if (gap > 0) item.position.addScaledVector(plane.normal, gap);
    item.moveTo(mirror.target);
  }

  /** Guarda la posición actual de la mano en su historial. */
  private track(hand: THREE.Object3D, dt: number): void {
    const samples = this.history.get(hand) ?? [];
    samples.push({ pos: hand.getWorldPosition(new THREE.Vector3()), dt });
    if (samples.length > VELOCITY_SAMPLES) samples.shift();
    this.history.set(hand, samples);
  }

  /** Velocidad media de la mano en los últimos frames. */
  private handVelocity(hand: THREE.Object3D): THREE.Vector3 {
    const samples = this.history.get(hand) ?? [];
    const out = new THREE.Vector3();
    if (samples.length < 2) return out;
    const elapsed = samples.slice(1).reduce((sum, s) => sum + s.dt, 0);
    return out.subVectors(samples[samples.length - 1].pos, samples[0].pos).divideScalar(Math.max(elapsed, 1e-3));
  }
}
