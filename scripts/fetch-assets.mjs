// Descarga los assets CC0 de Poly Haven que usa la app a apps/webxr/public/assets.
// Uso: `pnpm assets` (o `node scripts/fetch-assets.mjs`). Los archivos ya presentes no se vuelven a bajar.
import { execFileSync } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "webxr", "public", "assets");
const API = "https://api.polyhaven.com";
// Poly Haven rechaza el User-Agent por defecto de algunos clientes; uno genérico basta.
const HEADERS = { "User-Agent": "vr-planets-asset-fetch/1.0" };

/** Cielos: 2k es el mínimo que no se ve borroso como fondo en el visor. */
const HDRIS = [
  "kloofendal_48d_partly_cloudy_puresky",
  "industrial_sunset_02_puresky",
  "qwantani_moonrise_puresky",
  "kloofendal_misty_morning_puresky",
  "qwantani_night_puresky",
];

/** Texturas PBR 1k (albedo, normal OpenGL y ARM = oclusión/rugosidad/metal). */
const TEXTURES = [
  "leafy_grass",
  "mossy_rock",
  "pine_bark",
  "dark_rock",
  "rock_boulder_cracked",
  "dense_sand",
  "rusty_metal_02",
  "brown_mud_leaves_01",
  "snow_02",
  "metal_plate",
];

/** Modelos glTF 1k de pocos polígonos: los árboles de Poly Haven tienen millones y el Quest no los aguanta. */
const MODELS = [
  // Objetos agarrables.
  "adjustable_wrench",
  "rubber_duck_toy",
  "food_apple_01",
  "baseball_01",
  "retro_multimeter",
  // Decorado de los planetas.
  "fern_02",
  "moon_rock_03",
  "old_tyre",
  "barrel_03",
  "can_rusted",
  "propane_tank",
  "old_military_crate",
];

/** Descarga un JSON de la API. */
async function api(path) {
  const res = await fetch(`${API}${path}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** Descarga `url` a `file` salvo que ya exista. */
async function download(url, file) {
  if (await stat(file).catch(() => null)) return;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  if (file.endsWith(".jpg")) recompress(file);
  console.log("  ✓", file.slice(OUT.length + 1));
}

/**
 * Recomprime un JPG a calidad 80 con ImageMagick si está instalado: reduce el peso casi a la mitad sin
 * diferencia visible a la distancia de VR. Sin ImageMagick se queda el original.
 */
function recompress(file) {
  try {
    execFileSync("magick", ["mogrify", "-quality", "80", "-strip", file]);
  } catch {
    // ImageMagick no disponible: no es imprescindible.
  }
}

/** Descarga todos los assets y escribe la lista de créditos. */
async function main() {
  console.log("HDRIs");
  for (const id of HDRIS) {
    const files = await api(`/files/${id}`);
    await download(files.hdri["2k"].hdr.url, join(OUT, "hdri", `${id}.hdr`));
  }

  console.log("Texturas");
  for (const id of TEXTURES) {
    const files = await api(`/files/${id}`);
    const maps = { diff: files.Diffuse, nor: files.nor_gl, arm: files.arm };
    for (const [name, map] of Object.entries(maps)) {
      await download(map["1k"].jpg.url, join(OUT, "textures", id, `${name}.jpg`));
    }
  }

  console.log("Modelos");
  for (const id of MODELS) {
    const gltf = (await api(`/files/${id}`)).gltf["1k"].gltf;
    await download(gltf.url, join(OUT, "models", id, `${id}.gltf`));
    // El .gltf referencia el .bin y las texturas con rutas relativas: se respetan tal cual.
    for (const [path, file] of Object.entries(gltf.include)) {
      await download(file.url, join(OUT, "models", id, path));
    }
  }

  const all = [...HDRIS, ...TEXTURES, ...MODELS];
  const credits = [
    "# Créditos de assets",
    "",
    "Todos los assets de esta carpeta son de [Poly Haven](https://polyhaven.com) bajo licencia",
    "[CC0](https://creativecommons.org/publicdomain/zero/1.0/). Se descargan con `pnpm assets`.",
    "",
    ...all.map((id) => `- [${id}](https://polyhaven.com/a/${id})`),
    "",
  ].join("\n");
  await writeFile(join(OUT, "CREDITS.md"), credits);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
