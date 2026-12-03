import * as THREE from "three";

/** Rebotes máximos: con espejos enfrentados el rayo rebotaría sin fin. */
export const MAX_BOUNCES = 6;
/** Separa el nuevo origen del cristal para que el siguiente tramo no choque con el mismo espejo. */
const SURFACE_EPSILON = 1e-3;

/** Lo que un espejo aporta al trazado: el cristal refleja, el resto (marco, soporte) corta el rayo. */
export interface RayMirror {
  surface: THREE.Mesh;
  blockers: THREE.Object3D[];
}

export interface TraceResult {
  /** Origen, cada punto de rebote y el final del rayo, en coordenadas del mundo. */
  points: THREE.Vector3[];
  /** Objetivo alcanzado (tile, botón u objeto), o null si el rayo se pierde o choca con un marco. */
  hit: THREE.Intersection | null;
  /** Si el rayo tocó algún espejo o su marco por el camino. */
  touchedMirror: boolean;
}

/**
 * Traza un rayo que rebota en los espejos (ángulo de incidencia = ángulo de reflexión) hasta dar
 * con un objetivo, chocar con algo opaco o agotar su longitud total.
 * @param raycaster con origen y dirección ya puestos; se modifica durante el trazado.
 */
export function traceReflectiveRay(
  raycaster: THREE.Raycaster,
  targets: THREE.Object3D[],
  mirrors: readonly RayMirror[],
  maxLength: number,
): TraceResult {
  const origin = raycaster.ray.origin.clone();
  const direction = raycaster.ray.direction.clone();
  const points = [origin.clone()];
  const surfaces = new Set<THREE.Object3D>(mirrors.map((m) => m.surface));
  const candidates = [...targets, ...mirrors.flatMap((m) => [m.surface, ...m.blockers])];
  let remaining = maxLength;
  let touchedMirror = false;

  for (let bounce = 0; bounce <= MAX_BOUNCES; bounce++) {
    raycaster.set(origin, direction);
    raycaster.near = 0;
    raycaster.far = remaining;
    const [hit] = raycaster.intersectObjects(candidates, false);
    if (!hit) break;
    points.push(hit.point.clone());
    if (!surfaces.has(hit.object) || bounce === MAX_BOUNCES) {
      // Un objetivo termina el rayo; un marco o el último rebote permitido lo cortan sin objetivo.
      const isTarget = targets.includes(hit.object);
      return { points, hit: isTarget ? hit : null, touchedMirror: touchedMirror || !isTarget };
    }
    const normal = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
    direction.reflect(normal).normalize();
    origin.copy(hit.point).addScaledVector(direction, SURFACE_EPSILON);
    remaining -= hit.distance;
    touchedMirror = true;
  }
  points.push(origin.clone().addScaledVector(direction, remaining));
  return { points, hit: null, touchedMirror };
}

/** Línea de varios tramos para dibujar el rayo rebotado; vive en el espacio de `parent`. */
export class RayLine {
  readonly line: THREE.Line;
  private readonly positions: THREE.BufferAttribute;
  private readonly local = new THREE.Vector3();

  /** Reserva vértices para el origen, cada rebote y el final. */
  constructor(color = 0x9fd4ff) {
    this.positions = new THREE.BufferAttribute(new Float32Array((MAX_BOUNCES + 2) * 3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.positions);
    this.line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
    // Los vértices cambian cada frame y el bounding sphere quedaría obsoleto.
    this.line.frustumCulled = false;
  }

  /** Copia los puntos del mundo al espacio local del padre de la línea. */
  setPoints(points: THREE.Vector3[]): void {
    const count = Math.min(points.length, MAX_BOUNCES + 2);
    for (let i = 0; i < count; i++) {
      this.local.copy(points[i]);
      this.line.parent?.worldToLocal(this.local);
      this.positions.setXYZ(i, this.local.x, this.local.y, this.local.z);
    }
    this.positions.needsUpdate = true;
    this.line.geometry.setDrawRange(0, count);
  }

  /** Oculta la línea sin tocar `visible`, que controla el teletransporte. */
  clear(): void {
    this.line.geometry.setDrawRange(0, 0);
  }
}
