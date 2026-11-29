import { describe, expect, it } from "vitest";
import { E, N, PipePuzzle, S, W, rotateMask, tileMask, type Tile } from "../src";

/** Generador pseudoaleatorio con semilla (mulberry32) para que los tests sean reproducibles. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("rotateMask", () => {
  it("gira en sentido horario N→E→S→W", () => {
    expect(rotateMask(N, 1)).toBe(E);
    expect(rotateMask(N | E, 1)).toBe(E | S);
    expect(rotateMask(W, 1)).toBe(N);
  });

  it("cuatro giros vuelven al origen", () => {
    for (let mask = 0; mask < 16; mask++) expect(rotateMask(mask, 4)).toBe(mask);
  });
});

describe("PipePuzzle", () => {
  it("genera puzzles desordenados y resolubles con su solución", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const puzzle = PipePuzzle.generate(6, 6, seeded(seed));
      expect(puzzle.isSolved).toBe(false);
      puzzle.tiles.forEach((tile, i) => (tile.rotation = puzzle.solution[i]));
      expect(puzzle.isSolved).toBe(true);
    }
  });

  it("rotate gira un tile un cuarto de vuelta y vuelve tras cuatro", () => {
    const puzzle = PipePuzzle.generate(4, 4, seeded(7));
    const before = puzzle.connections(1, 1);
    const rotation = puzzle.tile(1, 1).rotation;
    puzzle.rotate(1, 1);
    expect(puzzle.tile(1, 1).rotation).toBe((rotation + 1) % 4);
    for (let i = 0; i < 3; i++) puzzle.rotate(1, 1);
    expect(puzzle.connections(1, 1)).toBe(before);
  });

  it("la corriente solo cruza conexiones mutuas", () => {
    // Fila única: A (recta horizontal) → codo que no mira al oeste → recta.
    const tiles: Tile[] = [
      { kind: "straight", rotation: 1 },
      { kind: "elbow", rotation: 0 },
      { kind: "straight", rotation: 1 },
    ];
    const puzzle = new PipePuzzle(3, 1, tiles, { x: 0, y: 0 }, { x: 2, y: 0 }, [1, 1, 1]);
    expect([...puzzle.powered()]).toEqual([0]);
    expect(puzzle.isSolved).toBe(false);

    tiles[1] = { kind: "straight", rotation: 1 };
    expect(puzzle.powered().size).toBe(3);
    expect(puzzle.isSolved).toBe(true);
  });

  it("A sin salida al oeste no recibe corriente", () => {
    const tiles: Tile[] = [{ kind: "straight", rotation: 0 }];
    const puzzle = new PipePuzzle(1, 1, tiles, { x: 0, y: 0 }, { x: 0, y: 0 }, [1]);
    expect(tileMask(tiles[0])).toBe(N | S);
    expect(puzzle.powered().size).toBe(0);
  });
});
