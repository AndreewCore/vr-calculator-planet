// Piezas del personaje low-poly, construidas solo con geometría procedural (sin assets).
// Este módulo solo importa three: el script de exportación a Blender lo ejecuta en Node tal cual.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Lado del cuerpo. El personaje mira a +Z, así que su izquierda es +X. */
export type Side = "left" | "right";

export type PartId =
  | "head"
  | "upperTorso"
  | "lowerTorso"
  | "upperArmL"
  | "upperArmR"
  | "forearmL"
  | "forearmR"
  | "handL"
  | "handR"
  | "thighL"
  | "thighR"
  | "shinL"
  | "shinR"
  | "footL"
  | "footR";

/**
 * Medidas en metros. Cada pieza tiene su origen en la articulación que la une a su padre,
 * y los miembros cuelgan hacia -Y: así una versión editada en Blender encaja sin recolocarla.
 */
export const DIMENSIONS = {
  hipHeight: 0.95,
  lowerTorsoTop: 0.1,
  upperTorsoHeight: 0.42,
  hipOffsetX: 0.09,
  shoulderOffsetX: 0.2,
  shoulderHeight: 0.36,
  upperArm: 0.3,
  forearm: 0.27,
  thigh: 0.44,
  shin: 0.42,
  /** Ojos respecto al origen de la cabeza (base del cuello). */
  eye: new THREE.Vector3(0, 0.18, 0.09),
};

/** Paleta: cada pieza con un tono propio para que se distingan a simple vista. */
export const PART_COLORS = {
  skin: 0xe2b48c,
  skinShade: 0xc99772,
  shirt: 0x3d7bd9,
  sleeve: 0x2f62b3,
  belt: 0x1f2a3d,
  pants: 0x2d3445,
  pantsShade: 0x3b4458,
  shoe: 0x1c1c1f,
  eye: 0x111111,
};

/** Definición de una pieza: su malla, su padre y dónde se ancla respecto al origen del padre. */
export interface PartDef {
  id: PartId;
  /** Nombre en español, usado en los archivos exportados. */
  label: string;
  parent: PartId | null;
  /** Posición del origen de la pieza en el espacio del padre (o del suelo si no tiene). */
  offset: THREE.Vector3Tuple;
  build(): THREE.Object3D;
}

const D = DIMENSIONS;

/** Árbol completo del personaje, ordenado de padres a hijos. */
export const PART_DEFS: readonly PartDef[] = [
  { id: "lowerTorso", label: "torso_inferior", parent: null, offset: [0, D.hipHeight, 0], build: buildLowerTorso },
  { id: "upperTorso", label: "torso_superior", parent: "lowerTorso", offset: [0, D.lowerTorsoTop, 0], build: buildUpperTorso },
  { id: "head", label: "cabeza", parent: "upperTorso", offset: [0, D.upperTorsoHeight, 0], build: buildHead },
  ...(["left", "right"] as const).flatMap((side): PartDef[] => {
    const s = side === "left" ? 1 : -1;
    const k = side === "left" ? "L" : "R";
    const es = side === "left" ? "izquierdo" : "derecho";
    const esF = side === "left" ? "izquierda" : "derecha";
    return [
      { id: `upperArm${k}`, label: `brazo_${es}`, parent: "upperTorso", offset: [s * D.shoulderOffsetX, D.shoulderHeight, 0], build: buildUpperArm },
      { id: `forearm${k}`, label: `antebrazo_${es}`, parent: `upperArm${k}`, offset: [0, -D.upperArm, 0], build: buildForearm },
      { id: `hand${k}`, label: `mano_${esF}`, parent: `forearm${k}`, offset: [0, -D.forearm, 0], build: () => buildHand(side) },
      { id: `thigh${k}`, label: `muslo_${es}`, parent: "lowerTorso", offset: [s * D.hipOffsetX, -0.02, 0], build: buildThigh },
      { id: `shin${k}`, label: `pierna_${esF}`, parent: `thigh${k}`, offset: [0, -D.thigh, 0], build: buildShin },
      { id: `foot${k}`, label: `pie_${es}`, parent: `shin${k}`, offset: [0, -D.shin, 0], build: buildFoot },
    ];
  }),
];

const materialCache = new Map<number, THREE.MeshStandardMaterial>();

/** Material plano compartido por color; flatShading refuerza el aspecto poligonal. */
function material(color: number): THREE.MeshStandardMaterial {
  let m = materialCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true });
    m.name = `color_${color.toString(16).padStart(6, "0")}`;
    materialCache.set(color, m);
  }
  return m;
}

/** Une geometrías y las deja sin índices con normales por cara, para que el OBJ exportado conserve las facetas. */
function facet(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Sin uv ni índice todas encajan en mergeGeometries aunque vengan de primitivas distintas.
  const clean = parts.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute("uv");
    flat.deleteAttribute("normal");
    return flat;
  });
  const merged = mergeGeometries(clean)!;
  merged.computeVertexNormals();
  return merged;
}

/** Malla con nombre, lista para sombras. */
function mesh(name: string, geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material(color));
  m.name = name;
  m.castShadow = true;
  return m;
}

/**
 * Tramo de miembro: prisma troncocónico que cuelga del origen hacia -Y.
 * @param depthScale aplana la sección en Z para que no parezca un tubo perfecto.
 */
function limb(rTop: number, rBottom: number, length: number, sides: number, depthScale = 0.85): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, length, sides, 1);
  g.translate(0, -length / 2, 0);
  g.scale(1, 1, depthScale);
  return g;
}

/** Esfera facetada que tapa la articulación y evita huecos al doblar. */
function joint(radius: number): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(radius, 0);
}

/** Pelvis con cinturón; las caderas cuelgan de ella. */
function buildLowerTorso(): THREE.Object3D {
  const group = new THREE.Group();
  const hips = new THREE.CylinderGeometry(0.145, 0.16, 0.16, 8);
  hips.translate(0, -0.02, 0);
  hips.scale(1, 1, 0.68);
  const crotch = new THREE.CylinderGeometry(0.09, 0.05, 0.08, 6);
  crotch.translate(0, -0.13, 0);
  crotch.scale(1, 1, 0.8);
  group.add(mesh("pelvis", facet(hips, crotch), PART_COLORS.pants));
  const belt = new THREE.CylinderGeometry(0.148, 0.148, 0.04, 8);
  belt.translate(0, 0.075, 0);
  belt.scale(1, 1, 0.7);
  group.add(mesh("cinturon", facet(belt), PART_COLORS.belt));
  return group;
}

/** Pecho en forma de V: estrecho en la cintura, ancho en los hombros. */
function buildUpperTorso(): THREE.Object3D {
  const chest = new THREE.CylinderGeometry(0.21, 0.14, 0.34, 8);
  chest.translate(0, 0.17, 0);
  chest.scale(1, 1, 0.62);
  // Tapa superior redondeada hacia el cuello.
  const top = new THREE.CylinderGeometry(0.08, 0.21, 0.06, 8);
  top.translate(0, 0.37, 0);
  top.scale(1, 1, 0.62);
  const shoulders = [-1, 1].map((s) => {
    const g = joint(0.065);
    g.translate(s * D.shoulderOffsetX, D.shoulderHeight, 0);
    return g;
  });
  return mesh("torso_superior", facet(chest, top, ...shoulders), PART_COLORS.shirt);
}

/** Cabeza con cuello, nariz y ojos: la nariz deja claro hacia dónde mira en el espejo. */
function buildHead(): THREE.Object3D {
  const group = new THREE.Group();
  const neck = new THREE.CylinderGeometry(0.045, 0.055, 0.09, 6);
  neck.translate(0, 0.03, 0);
  const skull = new THREE.IcosahedronGeometry(0.12, 1);
  skull.scale(0.92, 1.08, 1);
  skull.translate(0, 0.19, 0.01);
  const jaw = new THREE.CylinderGeometry(0.085, 0.06, 0.08, 6);
  jaw.translate(0, 0.1, 0.03);
  const nose = new THREE.ConeGeometry(0.022, 0.05, 4);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, 0.16, 0.135);
  group.add(mesh("craneo", facet(neck, skull, jaw, nose), PART_COLORS.skin));

  const eyes = [-1, 1].map((s) => {
    const g = new THREE.BoxGeometry(0.03, 0.022, 0.01);
    g.translate(s * 0.042, D.eye.y, 0.118);
    return g;
  });
  group.add(mesh("ojos", facet(...eyes), PART_COLORS.eye));
  return group;
}

/** Brazo (húmero): manga de la camiseta. */
function buildUpperArm(): THREE.Object3D {
  return mesh("brazo", facet(limb(0.055, 0.045, D.upperArm, 6), joint(0.05)), PART_COLORS.sleeve);
}

/** Antebrazo con el codo redondeado. */
function buildForearm(): THREE.Object3D {
  return mesh("antebrazo", facet(limb(0.044, 0.034, D.forearm, 6), joint(0.044)), PART_COLORS.skin);
}

/**
 * Mano tipo manopla: palma y dedos en un solo bloque, más el pulgar separado.
 * En reposo la palma mira hacia el cuerpo y el pulgar hacia delante (+Z).
 */
function buildHand(side: Side): THREE.Object3D {
  const s = side === "left" ? 1 : -1;
  const mitten = new THREE.CapsuleGeometry(0.042, 0.08, 2, 6);
  mitten.scale(0.55, 1, 1);
  mitten.translate(0, -0.085, 0);
  const wrist = joint(0.034);
  const thumb = new THREE.CapsuleGeometry(0.016, 0.045, 1, 5);
  // Abierto 35° hacia delante y ligeramente hacia la palma (lado interior del cuerpo).
  thumb.translate(0, -0.03, 0);
  thumb.rotateX(0.6);
  thumb.rotateZ(s * 0.25);
  thumb.translate(-s * 0.012, -0.035, 0.03);
  return mesh(`mano_${side === "left" ? "izquierda" : "derecha"}`, facet(mitten, wrist, thumb), PART_COLORS.skinShade);
}

/** Muslo: pantalón, más ancho en la cadera. */
function buildThigh(): THREE.Object3D {
  return mesh("muslo", facet(limb(0.078, 0.056, D.thigh, 7), joint(0.07)), PART_COLORS.pants);
}

/** Pierna (espinilla) con la rodilla redondeada. */
function buildShin(): THREE.Object3D {
  return mesh("pierna", facet(limb(0.056, 0.04, D.shin, 7), joint(0.056)), PART_COLORS.pantsShade);
}

/** Zapato en cuña: la punta baja y avanza hacia +Z; el origen es el tobillo. */
function buildFoot(): THREE.Object3D {
  const shoe = new THREE.BoxGeometry(0.095, 0.07, 0.24, 1, 1, 2);
  const pos = shoe.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    // Rebaja la parte de arriba de la puntera para que no sea un ladrillo.
    if (pos.getY(i) > 0 && pos.getZ(i) > 0) pos.setY(i, pos.getY(i) - 0.035);
    if (pos.getZ(i) > 0.1) pos.setX(i, pos.getX(i) * 0.8);
  }
  shoe.translate(0, -0.035, 0.05);
  return mesh("pie", facet(shoe, joint(0.04)), PART_COLORS.shoe);
}

/** Construye todas las piezas sueltas, cada una con su origen en su articulación. */
export function buildParts(): Record<PartId, THREE.Object3D> {
  const parts = {} as Record<PartId, THREE.Object3D>;
  for (const def of PART_DEFS) {
    const part = def.build();
    part.name = def.label;
    parts[def.id] = part;
  }
  return parts;
}

/** Monta el personaje completo en pose de reposo (brazos colgando), con los pies en y = 0. */
export function assembleCharacter(parts = buildParts()): { root: THREE.Group; parts: Record<PartId, THREE.Object3D> } {
  const root = new THREE.Group();
  root.name = "personaje";
  for (const def of PART_DEFS) {
    const part = parts[def.id];
    part.position.fromArray(def.offset);
    (def.parent ? parts[def.parent] : root).add(part);
  }
  return { root, parts };
}
