/** Lados de una celda como bits: se combinan en una máscara con las salidas de cable de un tile. */
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

/** Formas de cable disponibles. `end` es un tramo sin salida que solo aparece como señuelo. */
export type PieceKind = "straight" | "elbow" | "tee" | "cross" | "end";

/** Un tile de la cuadrícula: forma y número de giros de 90° en sentido horario (0-3). */
export interface Tile {
  kind: PieceKind;
  rotation: number;
}

export interface Cell {
  x: number;
  y: number;
}

/** Salidas de cada forma sin girar. y crece hacia abajo, así que N es la fila de arriba. */
const BASE_MASK: Record<PieceKind, number> = {
  straight: N | S,
  elbow: N | E,
  tee: N | E | S,
  cross: N | E | S | W,
  end: N,
};

/** Desplazamiento (dx, dy) y lado opuesto de cada dirección. */
const STEPS: { bit: number; dx: number; dy: number; opposite: number }[] = [
  { bit: N, dx: 0, dy: -1, opposite: S },
  { bit: E, dx: 1, dy: 0, opposite: W },
  { bit: S, dx: 0, dy: 1, opposite: N },
  { bit: W, dx: -1, dy: 0, opposite: E },
];

/** Formas que rellenan las celdas fuera del camino, con su peso relativo. */
const DECOYS: [PieceKind, number][] = [
  ["elbow", 0.35],
  ["straight", 0.25],
  ["tee", 0.25],
  ["end", 0.1],
  ["cross", 0.05],
];

/** Probabilidad de que el DFS pruebe primero el paso que más acerca a B. */
const TOWARD_TARGET = 0.55;

/** Probabilidad de que un tramo del camino se convierta en T: añade ramas falsas y despista. */
const TEE_CHANCE = 0.25;

/** Gira una máscara de salidas `turns` cuartos de vuelta en sentido horario (N→E→S→W). */
export function rotateMask(mask: number, turns: number): number {
  const r = ((turns % 4) + 4) % 4;
  return ((mask << r) | (mask >> (4 - r))) & 0b1111;
}

/** Máscara de salidas de un tile con su rotación aplicada. */
export function tileMask(tile: Tile): number {
  return rotateMask(BASE_MASK[tile.kind], tile.rotation);
}

/**
 * Puzzle de cables: hay que girar los tiles hasta que la corriente que entra por el lado oeste de
 * `source` llegue al lado este de `sink`.
 */
export class PipePuzzle {
  /**
   * @param tiles fila a fila, de arriba abajo (índice = y * width + x).
   * @param solution rotación de cada tile que conecta A con B; sirve para tests y pistas.
   */
  constructor(
    readonly width: number,
    readonly height: number,
    readonly tiles: Tile[],
    readonly source: Cell,
    readonly sink: Cell,
    readonly solution: readonly number[],
  ) {}

  /** Crea un puzzle aleatorio resoluble de `width` × `height`, ya desordenado. */
  static generate(width: number, height: number, rng: () => number = Math.random): PipePuzzle {
    const source = { x: 0, y: Math.floor(rng() * height) };
    const sink = { x: width - 1, y: Math.floor(rng() * height) };
    const path = randomPath(width, height, source, sink, rng);

    const tiles: Tile[] = Array.from({ length: width * height }, () => ({ kind: pickDecoy(rng), rotation: 0 }));
    path.forEach((cell, i) => {
      const prev = path[i - 1];
      const next = path[i + 1];
      // El primer tramo recibe corriente por el oeste y el último la entrega por el este, fuera del tablero.
      const mask = (prev ? directionTo(cell, prev) : W) | (next ? directionTo(cell, next) : E);
      const tile = fitTile(mask, rng() < TEE_CHANCE);
      tiles[cell.y * width + cell.x] = tile;
    });
    const solution = tiles.map((t) => t.rotation);

    const puzzle = new PipePuzzle(width, height, tiles, source, sink, solution);
    // Desordenar hasta que no quede resuelto por casualidad (con caminos cortos puede pasar).
    do {
      for (const tile of tiles) tile.rotation = Math.floor(rng() * 4);
    } while (puzzle.isSolved);
    return puzzle;
  }

  /** Tile en (x, y). */
  tile(x: number, y: number): Tile {
    return this.tiles[y * this.width + x];
  }

  /** Gira un tile 90° en sentido horario. */
  rotate(x: number, y: number): void {
    const tile = this.tile(x, y);
    tile.rotation = (tile.rotation + 1) % 4;
  }

  /** Salidas actuales del tile en (x, y). */
  connections(x: number, y: number): number {
    return tileMask(this.tile(x, y));
  }

  /** Celdas por las que circula corriente: las alcanzables desde A cruzando solo conexiones mutuas. */
  powered(): Set<number> {
    const lit = new Set<number>();
    if (!(this.connections(this.source.x, this.source.y) & W)) return lit;
    const queue = [this.source];
    lit.add(this.index(this.source));
    while (queue.length) {
      const cell = queue.shift()!;
      const mask = this.connections(cell.x, cell.y);
      for (const step of STEPS) {
        if (!(mask & step.bit)) continue;
        const next = { x: cell.x + step.dx, y: cell.y + step.dy };
        if (!this.inside(next) || lit.has(this.index(next))) continue;
        if (!(this.connections(next.x, next.y) & step.opposite)) continue;
        lit.add(this.index(next));
        queue.push(next);
      }
    }
    return lit;
  }

  /** true si la corriente llega a B y sale por su lado este. */
  get isSolved(): boolean {
    return this.powered().has(this.index(this.sink)) && (this.connections(this.sink.x, this.sink.y) & E) !== 0;
  }

  /** Índice lineal de una celda. */
  index(cell: Cell): number {
    return cell.y * this.width + cell.x;
  }

  /** true si la celda está dentro del tablero. */
  private inside(cell: Cell): boolean {
    return cell.x >= 0 && cell.y >= 0 && cell.x < this.width && cell.y < this.height;
  }
}

/** Camino aleatorio sin cruces de `from` a `to` (DFS con vecinos barajados). */
function randomPath(width: number, height: number, from: Cell, to: Cell, rng: () => number): Cell[] {
  const visited = new Set<number>([from.y * width + from.x]);
  const path: Cell[] = [from];
  const walk = (cell: Cell): boolean => {
    if (cell.x === to.x && cell.y === to.y) return true;
    const steps = shuffle([...STEPS], rng);
    // Sin sesgo, el DFS serpentea por casi todo el tablero; acercarse a B la mitad de las veces da caminos medianos.
    if (rng() < TOWARD_TARGET) steps.sort((a, b) => distance(cell, a, to) - distance(cell, b, to));
    for (const step of steps) {
      const next = { x: cell.x + step.dx, y: cell.y + step.dy };
      const key = next.y * width + next.x;
      if (next.x < 0 || next.y < 0 || next.x >= width || next.y >= height || visited.has(key)) continue;
      visited.add(key);
      path.push(next);
      if (walk(next)) return true;
      path.pop();
    }
    return false;
  };
  // En una cuadrícula siempre hay camino entre dos celdas, así que el DFS no puede fallar.
  walk(from);
  return path;
}

/** Distancia Manhattan a `to` tras dar un paso desde `cell`. */
function distance(cell: Cell, step: { dx: number; dy: number }, to: Cell): number {
  return Math.abs(cell.x + step.dx - to.x) + Math.abs(cell.y + step.dy - to.y);
}

/** Dirección (bit) para ir de una celda a otra vecina. */
function directionTo(from: Cell, to: Cell): number {
  return STEPS.find((s) => from.x + s.dx === to.x && from.y + s.dy === to.y)!.bit;
}

/** Tile cuya rotación cubre exactamente las salidas de `mask` (o las contiene, si se pide una T). */
function fitTile(mask: number, preferTee: boolean): Tile {
  const kinds: PieceKind[] = preferTee ? ["tee"] : ["straight", "elbow"];
  for (const kind of kinds) {
    for (let rotation = 0; rotation < 4; rotation++) {
      const m = rotateMask(BASE_MASK[kind], rotation);
      if (preferTee ? (m & mask) === mask : m === mask) return { kind, rotation };
    }
  }
  throw new Error(`Sin pieza para la máscara ${mask}`);
}

/** Forma aleatoria para una celda fuera del camino, según los pesos de DECOYS. */
function pickDecoy(rng: () => number): PieceKind {
  let r = rng();
  for (const [kind, weight] of DECOYS) {
    if ((r -= weight) < 0) return kind;
  }
  return "elbow";
}

/** Fisher-Yates in situ. */
function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
