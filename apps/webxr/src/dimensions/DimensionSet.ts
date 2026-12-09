import * as THREE from "three";
import { Dimension } from "./Dimension";

/** Nombre y color de cada dimensión, de la del jugador hacia dentro. */
const DEFAULT_SPECS: { name: string; accent: THREE.ColorRepresentation }[] = [
  { name: "Real", accent: 0xffffff },
  { name: "Espejo I", accent: 0x38d6ff },
  { name: "Espejo II", accent: 0xff5ad1 },
];

/** Las dimensiones de la demo, ordenadas por profundidad. */
export class DimensionSet {
  readonly all: readonly Dimension[];

  /** Crea una dimensión por especificación; la primera es la del jugador. */
  constructor(specs = DEFAULT_SPECS) {
    this.all = specs.map((spec, i) => new Dimension(i, spec.name, new THREE.Color(spec.accent)));
  }

  /** Número de dimensiones. */
  get count(): number {
    return this.all.length;
  }

  /** La dimensión del jugador. */
  get origin(): Dimension {
    return this.all[0];
  }

  /** Dimensión por profundidad; lanza si no existe para detectar pronto un catálogo mal escrito. */
  get(index: number): Dimension {
    const dimension = this.all[index];
    if (!dimension) throw new Error(`No existe la dimensión ${index}`);
    return dimension;
  }

  /** La siguiente dimensión hacia dentro, o null si es la última. */
  next(dimension: Dimension): Dimension | null {
    return this.all[dimension.index + 1] ?? null;
  }
}
