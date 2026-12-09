// Exporta cada pieza procedural (personaje y espejo) a OBJ + MTL para editarla en Blender.
// Uso: `pnpm export:blender` desde apps/webxr. Node ejecuta el TypeScript directamente (type stripping),
// por eso los módulos importados solo dependen de three y llevan la extensión .ts.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { assembleCharacter, buildParts, PART_DEFS } from "../src/scene/models/characterParts.ts";
import { buildMirrorFrame, buildMirrorStand, MIRROR_SIZE } from "../src/scene/models/mirrorParts.ts";

const OUT = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "blender"));

interface ObjFile {
  obj: string;
  mtl: string;
}

/**
 * Serializa las mallas de un objeto a OBJ/MTL. Suelda los vértices por posición para que en Blender
 * cada pieza sea una malla conectada y editable, no un montón de triángulos sueltos.
 * @param applyWorld hornea la transformación de cada malla (para el personaje montado).
 */
function toObj(root: THREE.Object3D, name: string, applyWorld: boolean): ObjFile {
  root.updateMatrixWorld(true);
  const lines = [`# ${name} — generado por scripts/export-blender.ts`, `mtllib ${name}.mtl`];
  const materials = new Map<string, THREE.Color>();
  let base = 1;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const mat = node.material as THREE.MeshStandardMaterial;
    materials.set(mat.name || "material", mat.color);
    const pos = node.geometry.attributes.position as THREE.BufferAttribute;
    const matrix = applyWorld ? node.matrixWorld : new THREE.Matrix4().multiplyMatrices(inverseOf(root), node.matrixWorld);
    const index = new Map<string, number>();
    const verts: THREE.Vector3[] = [];
    const remap: number[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      const key = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
      let id = index.get(key);
      if (id === undefined) {
        id = verts.length;
        index.set(key, id);
        verts.push(v.clone());
      }
      remap.push(id);
    }
    lines.push(`o ${node.name}`, `usemtl ${mat.name || "material"}`);
    for (const p of verts) lines.push(`v ${p.x.toFixed(5)} ${p.y.toFixed(5)} ${p.z.toFixed(5)}`);
    const tri = node.geometry.index ? Array.from(node.geometry.index.array) : remap.map((_, i) => i);
    for (let i = 0; i < tri.length; i += 3) {
      const [a, b, c] = [remap[tri[i]], remap[tri[i + 1]], remap[tri[i + 2]]];
      // Triángulos degenerados (polos de las cápsulas al soldar) solo ensucian la malla en Blender.
      if (a === b || b === c || a === c) continue;
      lines.push(`f ${a + base} ${b + base} ${c + base}`);
    }
    base += verts.length;
  });
  const mtl = [...materials].flatMap(([matName, c]) => [
    `newmtl ${matName}`,
    // Kd lineal: el importador de Blender lo usa tal cual como Base Color, que también es lineal.
    `Kd ${c.r.toFixed(4)} ${c.g.toFixed(4)} ${c.b.toFixed(4)}`,
    "Ns 50",
    "",
  ]);
  return { obj: lines.join("\n") + "\n", mtl: mtl.join("\n") };
}

/** Inversa de la matriz de mundo: deja cada pieza en su propio espacio, con el origen en su articulación. */
function inverseOf(o: THREE.Object3D): THREE.Matrix4 {
  return o.matrixWorld.clone().invert();
}

/** Escribe name.obj y name.mtl en una carpeta. */
async function save(dir: string, name: string, root: THREE.Object3D, applyWorld = false): Promise<void> {
  const { obj, mtl } = toObj(root, name, applyWorld);
  await writeFile(join(dir, `${name}.obj`), obj);
  await writeFile(join(dir, `${name}.mtl`), mtl);
}

/** three (Y arriba, -Z adelante) → Blender (Z arriba, -Y adelante), el mismo cambio que hace su importador OBJ. */
function toBlender([x, y, z]: THREE.Vector3Tuple): string {
  const r = (n: number) => Number(n.toFixed(4));
  return `(${r(x)}, ${r(-z)}, ${r(y)})`;
}

/** Script de Blender que importa las piezas y las emparenta en su sitio, listo para editar. */
function blenderImportScript(): string {
  const rows = PART_DEFS.map((d) => `    ("${d.label}", ${d.parent ? `"${PART_DEFS.find((p) => p.id === d.parent)!.label}"` : "None"}, ${toBlender(d.offset)}),`);
  return `# Importa el personaje por piezas y lo monta con su jerarquía.
# Uso en Blender: pestaña Scripting > Open > este archivo > Run Script (Blender 3.6 o superior).
import os
import bpy

# Desde el editor de texto __file__ no es una ruta real: se usa la del archivo abierto.
texto = getattr(bpy.context.space_data, "text", None)
BASE = os.path.dirname(bpy.path.abspath(texto.filepath)) if texto and texto.filepath else os.path.dirname(os.path.abspath(__file__))
CARPETA = os.path.join(BASE, "personaje")

# (pieza, padre, posición del origen relativa al padre, en ejes de Blender)
PIEZAS = [
${rows.join("\n")}
]

objetos = {}
for nombre, padre, pos in PIEZAS:
    antes = set(bpy.data.objects)
    bpy.ops.wm.obj_import(filepath=os.path.join(CARPETA, nombre + ".obj"), forward_axis="NEGATIVE_Z", up_axis="Y")
    nuevos = [o for o in bpy.data.objects if o not in antes]
    # El importador aplica el cambio de ejes como rotación del objeto; se hornea en la malla
    # para que los hijos no hereden esa rotación y los orígenes queden en ejes de Blender.
    for o in nuevos:
        o.data.transform(o.matrix_basis)
        o.matrix_basis.identity()
    # Una pieza con varias mallas (cabeza + ojos) se agrupa bajo un Empty con el nombre de la pieza.
    if len(nuevos) == 1:
        raiz = nuevos[0]
        raiz.name = nombre
    else:
        raiz = bpy.data.objects.new(nombre, None)
        bpy.context.collection.objects.link(raiz)
        for o in nuevos:
            o.parent = raiz
    raiz.location = pos
    if padre:
        raiz.parent = objetos[padre]
    objetos[nombre] = raiz
`;
}

/** Instrucciones para editar las piezas y devolverlas. */
function readme(): string {
  const table = PART_DEFS.map((d) => {
    const parent = d.parent ? PART_DEFS.find((p) => p.id === d.parent)!.label : "suelo";
    return `| \`${d.label}\` | ${parent} | ${d.offset.map((n) => n.toFixed(3)).join(", ")} |`;
  });
  return `# Modelos poligonales para Blender

Generados por \`apps/webxr/scripts/export-blender.ts\` desde la geometría procedural del juego
(no hay assets externos). Unidades en **metros**.

## Contenido

- \`personaje/\` — una pieza por archivo (\`.obj\` + \`.mtl\` con su color).
- \`personaje_completo.obj\` — el personaje montado, solo de referencia.
- \`espejo/\` — \`marco_espejo\`, \`soporte_espejo\` y \`espejo_completo\`. El cristal
  (${MIRROR_SIZE.width} × ${MIRROR_SIZE.height} m, su borde inferior a ${MIRROR_SIZE.bottom} m) es el
  plano z = 0 y lo pinta el motor: no es una malla.
- \`importar_personaje.py\` — importa todas las piezas en Blender y las emparenta en su sitio.

## Importar en Blender

- Una pieza: *File > Import > Wavefront (.obj)*, con **Forward: -Z** y **Up: Y** (los valores por defecto).
- Todo el personaje montado: abre \`importar_personaje.py\` en la pestaña *Scripting* y pulsa *Run Script*.

## Reglas para que las nuevas versiones encajen

1. **No muevas el origen** de cada pieza: es la articulación con su padre (hombro, codo, muñeca,
   cadera, rodilla, tobillo, cuello, cintura). Brazos, manos y piernas cuelgan hacia abajo desde él.
2. El personaje mira hacia **+Z del juego**, que en Blender es **-Y** (hacia la vista *Front*, tecla 1).
3. Mantén la escala aproximada (altura total ≈ 1,77 m) o las articulaciones no coincidirán.
4. Las mallas salen trianguladas: *Edit Mode > Face > Tris to Quads* (Alt+J) las deja más cómodas.
5. Para devolverlas: selecciona la pieza y exporta con *File > Export > Wavefront (.obj)*,
   **Selection Only**, Forward -Z, Up Y, con el **mismo nombre de archivo**. También vale \`.glb\`.

## Jerarquía y articulaciones (coordenadas del juego: X izquierda del personaje, Y arriba, Z delante)

| Pieza | Padre | Origen respecto al padre (m) |
| --- | --- | --- |
${table.join("\n")}
`;
}

/** Genera la carpeta completa. */
async function main(): Promise<void> {
  const charDir = join(OUT, "personaje");
  const mirrorDir = join(OUT, "espejo");
  await mkdir(charDir, { recursive: true });
  await mkdir(mirrorDir, { recursive: true });

  const parts = buildParts();
  for (const def of PART_DEFS) await save(charDir, def.label, parts[def.id]);
  await save(OUT, "personaje_completo", assembleCharacter().root, true);

  const frame = buildMirrorFrame();
  const stand = buildMirrorStand();
  await save(mirrorDir, "marco_espejo", frame);
  await save(mirrorDir, "soporte_espejo", stand);
  const mirror = new THREE.Group().add(frame.clone(), stand.clone());
  await save(mirrorDir, "espejo_completo", mirror, true);

  await writeFile(join(OUT, "importar_personaje.py"), blenderImportScript());
  await writeFile(join(OUT, "LEEME.md"), readme());
  console.log(`Exportado en ${OUT}`);
}

await main();
