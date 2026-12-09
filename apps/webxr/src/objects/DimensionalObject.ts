import * as THREE from "three";
import type { Dimension } from "../dimensions/Dimension";

/**
 * Base de todo lo que existe en una dimensión concreta y puede cambiar de dimensión (el equivalente a un
 * componente base en Unity). Cambiar de dimensión es cambiar de capa de render, que decide qué cámaras lo ven.
 */
export abstract class DimensionalObject {
  readonly root = new THREE.Group();
  private current: Dimension;

  /** @param dimension dimensión en la que nace. */
  constructor(dimension: Dimension) {
    this.current = dimension;
  }

  /** Dimensión en la que está ahora. */
  get dimension(): Dimension {
    return this.current;
  }

  /** Pasa el objeto a otra dimensión. */
  moveTo(dimension: Dimension): void {
    this.current = dimension;
    dimension.assign(this.root);
    this.onDimensionChanged(dimension);
  }

  /** Gancho para que cada subclase adapte su aspecto o su física a la nueva dimensión. */
  protected onDimensionChanged(_dimension: Dimension): void {}
}
