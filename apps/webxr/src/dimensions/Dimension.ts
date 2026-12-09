import * as THREE from "three";

/**
 * Una dimensión: un mundo paralelo que comparte la habitación pero tiene sus propios objetos (y su
 * propio espejo). Lo que pertenece a ella vive en su capa de render, así que solo lo ven las cámaras
 * que la tienen activada: la del jugador para la dimensión 0, la del espejo que lleva a ella para el resto.
 */
export class Dimension {
  /** Primera capa de three.js reservada a dimensiones (las anteriores son la habitación, el avatar...). */
  static readonly LAYER_BASE = 10;

  /**
   * @param index profundidad: 0 = la del jugador, k = la que se ve a través de k espejos.
   * @param accent color con que se tiñen sus objetos y el marco del espejo que lleva a ella.
   */
  constructor(
    readonly index: number,
    readonly name: string,
    readonly accent: THREE.Color,
  ) {}

  /** Capa de render de esta dimensión. */
  get layer(): number {
    return Dimension.LAYER_BASE + this.index;
  }

  /** true si es la dimensión del jugador. */
  get isOrigin(): boolean {
    return this.index === 0;
  }

  /** Mueve un objeto y todos sus hijos a la capa de esta dimensión. */
  assign(object: THREE.Object3D): void {
    object.traverse((child) => child.layers.set(this.layer));
  }
}
