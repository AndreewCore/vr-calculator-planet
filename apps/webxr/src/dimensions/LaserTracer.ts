import * as THREE from "three";
import { MAX_RAY_POINTS } from "../input/RayLine";
import type { Dimension } from "./Dimension";
import type { DimensionSet } from "./DimensionSet";
import type { DimensionMirror } from "./DimensionMirror";

/** Separa el nuevo origen del cristal para que el siguiente tramo no choque con el mismo espejo. */
const SURFACE_EPSILON = 1e-3;

/** Quien sabe qué objetos alcanzables hay en cada dimensión. */
export interface TargetProvider {
  /** Mallas que el rayo puede tocar dentro de esa dimensión. */
  targetsIn(dimension: Dimension): THREE.Object3D[];
}

/** Un objetivo alcanzado por el rayo. */
export interface LaserHit {
  object: THREE.Object3D;
  point: THREE.Vector3;
  /** Dimensión del objeto: la que corresponde al número de rebotes. */
  dimension: Dimension;
  /** Espejos en los que rebotó, del primero (el de la dimensión del jugador) al último. */
  path: DimensionMirror[];
  /** Punto de rebote en cada espejo de `path`, en el mismo orden. */
  bounces: THREE.Vector3[];
}

export interface LaserTrace {
  /** Origen, cada punto de rebote y el final del rayo, en coordenadas del mundo. */
  points: THREE.Vector3[];
  hit: LaserHit | null;
  /** Si el rayo tocó algún espejo o su marco por el camino. */
  touchedMirror: boolean;
}

/**
 * Traza el rayo del mando a través de las dimensiones. Cada tramo pertenece a una dimensión (el número de
 * rebotes) y solo puede tocar los objetos y espejos de esa dimensión: rebotar en el espejo de la dimensión
 * k lleva el tramo siguiente a la k + 1. Como todas las dimensiones comparten las coordenadas de la
 * habitación, el tramo rebotado viaja por el espacio real y chocar allí con un objeto de la otra dimensión
 * equivale a tocar lo que se ve en el cristal.
 */
export class LaserTracer {
  private readonly raycaster = new THREE.Raycaster();

  /** @param maxLength longitud total del rayo, sumando todos sus tramos. */
  constructor(
    private readonly dimensions: DimensionSet,
    private readonly mirrors: readonly DimensionMirror[],
    private readonly targets: TargetProvider,
    private readonly maxLength = 10,
  ) {
    // Las listas de candidatos ya filtran por dimensión; las capas solo estorbarían.
    this.raycaster.layers.enableAll();
  }

  /** Lanza el rayo y lo sigue rebote a rebote hasta un objetivo, un marco o el final de su longitud. */
  trace(ray: THREE.Ray): LaserTrace {
    const origin = ray.origin.clone();
    const direction = ray.direction.clone().normalize();
    const points = [origin.clone()];
    const path: DimensionMirror[] = [];
    const bounces: THREE.Vector3[] = [];
    let remaining = this.maxLength;
    let dimension: Dimension | null = this.dimensions.origin;

    while (dimension && points.length < MAX_RAY_POINTS) {
      const mirrors = this.mirrors.filter((m) => m.home === dimension);
      const targets = this.targets.targetsIn(dimension);
      const candidates = [...targets, ...mirrors.flatMap((m) => [m.surface, ...m.blockers])];
      this.raycaster.set(origin, direction);
      this.raycaster.near = 0;
      this.raycaster.far = remaining;
      const [hit] = this.raycaster.intersectObjects(candidates, false);
      if (!hit) break;
      points.push(hit.point.clone());

      const mirror = mirrors.find((m) => m.surface === hit.object);
      if (!mirror) {
        // Un objetivo termina el rayo; un marco lo corta sin objetivo.
        const isTarget = targets.includes(hit.object);
        const result = isTarget ? { object: hit.object, point: hit.point.clone(), dimension, path, bounces } : null;
        return { points, hit: result, touchedMirror: path.length > 0 || !isTarget };
      }
      const normal = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
      direction.reflect(normal).normalize();
      origin.copy(hit.point).addScaledVector(direction, SURFACE_EPSILON);
      remaining -= hit.distance;
      path.push(mirror);
      bounces.push(hit.point.clone());
      dimension = mirror.target;
    }
    points.push(origin.clone().addScaledVector(direction, remaining));
    return { points, hit: null, touchedMirror: path.length > 0 };
  }

  /**
   * Lleva un objeto de una dimensión interior a su pose aparente desde la del jugador: donde se ve a
   * través de los espejos del camino. Se refleja primero en el espejo más interior, que es lo que hace la
   * cadena de reflejos al mostrarlo.
   */
  static applyApparentPose(object: THREE.Object3D, path: readonly DimensionMirror[]): void {
    for (let i = path.length - 1; i >= 0; i--) path[i].reflectPose(object);
  }
}
