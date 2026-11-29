import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Carpeta de assets servida por Vite desde `public/` (descargados con `pnpm assets`). */
const BASE = `${import.meta.env.BASE_URL}assets/`;

const textureLoader = new THREE.TextureLoader();
const hdrLoader = new RGBELoader();
const gltfLoader = new GLTFLoader();
/** Filtrado anisótropo: sin él, el suelo a ras de vista se emborrona a pocos metros. */
let anisotropy = 1;

/** Fija el filtrado anisótropo máximo que admite la GPU; llamar una vez al crear el renderer. */
export function configureAssets(renderer: THREE.WebGLRenderer): void {
  anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
}

/** Cielo HDRI ya analizado: textura equirectangular, color del horizonte y dirección del sol. */
export interface Sky {
  texture: THREE.DataTexture;
  /** Color medio justo sobre el horizonte; la niebla lo usa para fundir el suelo con el cielo. */
  horizon: THREE.Color;
  /** Dirección (unitaria) hacia el punto más brillante: el sol o la luna del HDRI. */
  sunDirection: THREE.Vector3;
}

/**
 * Carga un HDRI de `public/assets/hdri` y extrae el color de horizonte y la dirección del sol.
 * @param tint factores RGB lineales por los que se multiplica el cielo (incluida la exposición): convierte un cielo
 *   terrestre real en uno alienígena sin perder las nubes ni la iluminación físicamente correcta.
 */
export async function loadSky(id: string, tint?: THREE.Vector3Tuple): Promise<Sky> {
  const texture = await hdrLoader.loadAsync(`${BASE}hdri/${id}.hdr`);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  if (tint) tintSky(texture, tint);
  return { texture, ...analyzeSky(texture) };
}

/** Multiplica en sitio los píxeles half float del HDRI por un color (se hace una vez, durante el fundido). */
function tintSky(texture: THREE.DataTexture, factors: THREE.Vector3Tuple): void {
  const data = (texture.image as unknown as { data: Uint16Array }).data;
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      data[i + c] = THREE.DataUtils.toHalfFloat(THREE.DataUtils.fromHalfFloat(data[i + c]) * factors[c]);
    }
  }
}

/**
 * Recorre los píxeles del HDRI (half float RGBA). Con flipY la fila 0 es el cénit, y el mapeo
 * equirectangular de three.js es u = atan(z, x) / 2π + 0.5, v = asin(y) / π + 0.5.
 */
function analyzeSky(texture: THREE.DataTexture): { horizon: THREE.Color; sunDirection: THREE.Vector3 } {
  const { width, height, data } = texture.image as unknown as { width: number; height: number; data: Uint16Array };
  const half = (i: number) => THREE.DataUtils.fromHalfFloat(data[i]);
  const horizon = new THREE.Color(0, 0, 0);
  let samples = 0;
  let best = -1;
  let bestRow = 0;
  let bestCol = 0;
  // Filas de 0° a ~8° sobre el horizonte; el sol se busca solo en el hemisferio superior.
  const horizonRows = [Math.floor(height * 0.455), Math.floor(height * 0.5)];
  for (let row = 0; row < height / 2; row += 2) {
    for (let col = 0; col < width; col += 2) {
      const i = (row * width + col) * 4;
      const r = half(i);
      const g = half(i + 1);
      const b = half(i + 2);
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      if (lum > best) [best, bestRow, bestCol] = [lum, row, col];
      if (row >= horizonRows[0] && row < horizonRows[1]) {
        horizon.r += r;
        horizon.g += g;
        horizon.b += b;
        samples++;
      }
    }
  }
  horizon.multiplyScalar(1 / Math.max(1, samples));
  const lat = (0.5 - (bestRow + 0.5) / height) * Math.PI;
  const lon = ((bestCol + 0.5) / width - 0.5) * Math.PI * 2;
  const sunDirection = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  // Si el astro está casi en el horizonte, la luz rasante deja el suelo negro: se eleva un poco.
  if (sunDirection.y < 0.25) sunDirection.setY(0.25).normalize();
  return { horizon, sunDirection };
}

export interface PbrOptions {
  /** Metros que ocupa una repetición de la textura (en geometrías con UV en metros) o repeticiones (UV 0-1). */
  repeat?: number;
  color?: THREE.ColorRepresentation;
  normalScale?: number;
  /** Fuerza metalness; por defecto 1 para que el canal B del mapa ARM mande. */
  metalness?: number;
  roughness?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
}

/**
 * Material PBR a partir de una textura de Poly Haven (albedo, normal y ARM).
 * Espera a que carguen las imágenes para que el mundo no aparezca sin texturas tras el fundido.
 */
export async function loadPbr(id: string, opts: PbrOptions = {}): Promise<THREE.MeshStandardMaterial> {
  const load = async (name: string, srgb: boolean) => {
    const texture = await textureLoader.loadAsync(`${BASE}textures/${id}/${name}.jpg`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.setScalar(opts.repeat ?? 1);
    texture.anisotropy = anisotropy;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  const [map, normalMap, arm] = await Promise.all([load("diff", true), load("nor", false), load("arm", false)]);
  const material = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    // ARM: R = oclusión, G = rugosidad, B = metal; three.js lee cada mapa del canal correspondiente.
    aoMap: arm,
    roughnessMap: arm,
    metalnessMap: arm,
    color: opts.color ?? 0xffffff,
    roughness: opts.roughness ?? 1,
    metalness: opts.metalness ?? 1,
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
  });
  material.normalScale.setScalar(opts.normalScale ?? 1);
  return material;
}

/** Carga un modelo glTF de `public/assets/models/<id>/<id>.gltf` (ya en metros). */
export async function loadModel(id: string): Promise<THREE.Group> {
  const gltf = await gltfLoader.loadAsync(`${BASE}models/${id}/${id}.gltf`);
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.castShadow = obj.receiveShadow = true;
  });
  return gltf.scene;
}

/**
 * Convierte un modelo en una malla instanciada por material, con `count` copias colocadas por `place`.
 * Cada material del modelo es una llamada de dibujo, así que un modelo sencillo cuesta 1-2 por mundo.
 * @param fit altura deseada del modelo, en metros (el modelo se reescala y se apoya en y = 0).
 * @param tint color por el que se multiplica el albedo del modelo.
 */
export function instanceModel(
  model: THREE.Object3D,
  count: number,
  place: (dummy: THREE.Object3D, index: number) => void,
  fit?: number,
  tint?: THREE.ColorRepresentation,
): THREE.Group {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const scale = fit ? fit / (box.max.y - box.min.y) : 1;
  // Normaliza: base del modelo en y = 0, centrado en XZ y a la escala pedida.
  const normalize = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));

  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, mesh.matrixWorld));
    let material = mesh.material as THREE.Material;
    if (tint !== undefined) {
      // Copia para no teñir el material original del modelo (lo comparten todas las instancias).
      material = (material as THREE.MeshStandardMaterial).clone();
      (material as THREE.MeshStandardMaterial).color.multiply(new THREE.Color(tint));
    }
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), geometry]);
  });

  const transforms: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    place(dummy, i);
    dummy.updateMatrix();
    transforms.push(dummy.matrix.clone());
  }

  const group = new THREE.Group();
  for (const [material, geometries] of byMaterial) {
    // Si los atributos no casan (raro en un mismo material), se dibuja solo la primera pieza antes que fallar.
    const geometry = (geometries.length > 1 ? mergeGeometries(geometries) : null) ?? geometries[0];
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
