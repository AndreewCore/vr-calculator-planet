// Marco y soporte del espejo, procedurales. Igual que characterParts, solo depende de three
// para que el script de exportación a Blender pueda ejecutarlo en Node.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Superficie reflectante (el hueco interior del marco), en metros. */
export const MIRROR_SIZE = { width: 1.0, height: 1.9, bottom: 0.12 };
/** Medidas del cristal: ancho, alto y altura de su borde inferior sobre el suelo. */
export type MirrorSize = typeof MIRROR_SIZE;
const BORDER = 0.06;
const DEPTH = 0.05;
/** Grosor total del marco detrás del cristal: a esta distancia de una pared el espejo queda pegado a ella. */
export const FRAME_DEPTH = DEPTH;

/** Une cajas sin índice y con normales por cara, como el resto de piezas exportables. */
function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geometries.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  merged.computeVertexNormals();
  return merged;
}

/** Caja centrada en (x, y, z). */
function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/**
 * Marco octogonal alrededor del cristal: el origen está en el suelo, centrado, y el cristal
 * queda en el plano z = 0 mirando a +Z.
 * @param size medidas del cristal; por defecto las del espejo de pie que se exporta a Blender.
 */
export function buildMirrorFrame(size: MirrorSize = MIRROR_SIZE): THREE.Mesh {
  const { width: w, height: h, bottom } = size;
  const cy = bottom + h / 2;
  const cut = 0.14;
  const pieces = [
    box(w + BORDER * 2, BORDER, DEPTH, 0, bottom - BORDER / 2, -DEPTH / 2 + 0.01),
    box(w + BORDER * 2, BORDER, DEPTH, 0, bottom + h + BORDER / 2, -DEPTH / 2 + 0.01),
    box(BORDER, h, DEPTH, -(w + BORDER) / 2, cy, -DEPTH / 2 + 0.01),
    box(BORDER, h, DEPTH, (w + BORDER) / 2, cy, -DEPTH / 2 + 0.01),
    // Trasera: tapa el reverso para que el espejo no se vea hueco desde atrás.
    box(w + BORDER * 2, h + BORDER * 2, 0.02, 0, cy, -DEPTH + 0.01),
  ];
  // Esquinas achaflanadas: un triángulo extruido en cada esquina da el contorno octogonal.
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(sx * -cut, 0), new THREE.Vector2(0, sy * -cut)]);
    const corner = new THREE.ExtrudeGeometry(shape, { depth: DEPTH - 0.012, bevelEnabled: false });
    corner.deleteAttribute("uv");
    corner.translate(sx * (w / 2), cy + sy * (h / 2), -DEPTH + 0.02);
    pieces.push(corner);
  }
  pieces.forEach((g) => g.deleteAttribute("uv"));
  const frame = new THREE.Mesh(merge(pieces), new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.55, metalness: 0.1, flatShading: true }));
  frame.name = "marco_espejo";
  (frame.material as THREE.MeshStandardMaterial).name = "madera_marco";
  frame.castShadow = true;
  frame.receiveShadow = true;
  return frame;
}

/** Patas en A detrás del marco, para que se sostenga de pie sin pared. */
export function buildMirrorStand(): THREE.Mesh {
  const { height: h, bottom } = MIRROR_SIZE;
  const legLength = Math.hypot(bottom + h * 0.6, 0.45);
  const legs = [-1, 1].map((s) => {
    const g = new THREE.BoxGeometry(0.05, legLength, 0.05);
    g.translate(0, -legLength / 2, 0);
    // Inclinada hacia atrás desde la mitad alta del marco hasta el suelo.
    g.rotateX(Math.atan2(0.45, bottom + h * 0.6));
    g.translate(s * (MIRROR_SIZE.width / 2 - 0.1), bottom + h * 0.6, -0.06);
    g.deleteAttribute("uv");
    return g;
  });
  const feet = [-1, 1].map((s) => {
    const g = box(0.08, 0.03, 0.62, s * (MIRROR_SIZE.width / 2 - 0.1), 0.015, -0.25);
    g.deleteAttribute("uv");
    return g;
  });
  const stand = new THREE.Mesh(merge([...legs, ...feet]), new THREE.MeshStandardMaterial({ color: 0x3f2c1a, roughness: 0.7, flatShading: true }));
  stand.name = "soporte_espejo";
  (stand.material as THREE.MeshStandardMaterial).name = "madera_soporte";
  stand.castShadow = true;
  return stand;
}
