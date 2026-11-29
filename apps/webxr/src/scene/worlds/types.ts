import type * as THREE from "three";

export type PlanetId = "nauvis" | "vulcanus" | "fulgora" | "gleba" | "aquilo";

/** Orden canónico: decide qué botón lleva a cada planeta en el mapeo dinámico. */
export const PLANET_ORDER: readonly PlanetId[] = ["nauvis", "vulcanus", "fulgora", "gleba", "aquilo"];

/** Nombre visible y color de acento (usado en las etiquetas de los mandos) de cada planeta. */
export const PLANETS: Record<PlanetId, { name: string; accent: string }> = {
  nauvis: { name: "Nauvis", accent: "#7fd35a" },
  vulcanus: { name: "Vulcanus", accent: "#ff7a2a" },
  fulgora: { name: "Fulgora", accent: "#b48cff" },
  gleba: { name: "Gleba", accent: "#ff9cc8" },
  aquilo: { name: "Aquilo", accent: "#8fdcff" },
};

export type ActionButton = "A" | "B" | "X" | "Y";

/** Orden en que los botones reciben los 4 destinos posibles (izquierdo primero, de abajo arriba). */
export const BUTTON_ORDER: readonly ActionButton[] = ["X", "Y", "A", "B"];

/** Un escenario planetario construido y listo para añadirse a la escena. */
export interface World {
  group: THREE.Group;
  background: THREE.Color;
  fog: THREE.Fog | null;
  /** Anima los elementos vivos del mundo (lava, relámpagos, nieve...). */
  update(dt: number): void;
}
