/** Algo que avanza con el bucle principal (equivale a `MonoBehaviour.Update` en Unity). */
export interface Updatable {
  /** Avanza `dt` segundos. */
  update(dt: number): void;
}
