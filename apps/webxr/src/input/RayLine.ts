import * as THREE from "three";

/** Vértices máximos: origen, varios rebotes y el final del rayo. */
export const MAX_RAY_POINTS = 8;

/** Línea de varios tramos para dibujar el rayo rebotado; vive en el espacio de `parent`. */
export class RayLine {
  readonly line: THREE.Line;
  private readonly positions: THREE.BufferAttribute;
  private readonly local = new THREE.Vector3();

  /** Reserva vértices para el origen, cada rebote y el final. */
  constructor(color = 0x9fd4ff) {
    this.positions = new THREE.BufferAttribute(new Float32Array(MAX_RAY_POINTS * 3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.positions);
    this.line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
    // Los vértices cambian cada frame y el bounding sphere quedaría obsoleto.
    this.line.frustumCulled = false;
  }

  /** Copia los puntos del mundo al espacio local del padre de la línea. */
  setPoints(points: THREE.Vector3[]): void {
    const count = Math.min(points.length, MAX_RAY_POINTS);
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
