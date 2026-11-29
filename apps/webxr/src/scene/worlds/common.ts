import * as THREE from "three";
import { ImprovedNoise } from "three/examples/jsm/math/ImprovedNoise.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Sky } from "./assets";

/**
 * Radio de curvatura del planeta. Con 500 m el horizonte queda a unos 40 m de los ojos:
 * se nota que es un planeta sin que los volcanes o icebergs lejanos se escondan tras la curva.
 */
export const GROUND_RADIUS = 500;
/** Tamaño del terreno; más allá la niebla de cada mundo lo oculta. */
const GROUND_SIZE = 600;
/** Radio plano alrededor del tablero: el teletransporte y los objetos agarrables asumen suelo en y = 0. */
export const FLAT_RADIUS = 6;
/** Distancia a la que el relieve alcanza su amplitud completa. */
const RELIEF_RADIUS = 12;
/** Centro de la zona que proyecta sombras (entre el jugador y el tablero) y su semiancho, en metros. */
const SHADOW_CENTER = new THREE.Vector3(0, 0, -1);
const SHADOW_HALF_SIZE = 9;

const noise = new ImprovedNoise();

export interface GroundOptions {
  /** Material PBR con UV en metros (repeat = 1 / metros por repetición). */
  material: THREE.MeshStandardMaterial;
  /** Altura máxima del relieve, en metros. */
  amplitude: number;
  /** Dos tintes que se mezclan según el ruido para romper la repetición de la textura. */
  tint?: [THREE.ColorRepresentation, THREE.ColorRepresentation];
}

/** Suelo: malla con curvatura planetaria, relieve determinista y UV en metros; plano en el centro. */
export function createGround(opts: GroundOptions): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 200, 200).rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color(opts.tint?.[0] ?? 0xffffff);
  const b = new THREE.Color(opts.tint?.[1] ?? 0xffffff);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z, opts.amplitude));
    uv.setXY(i, x, z);
    // Ruido de baja frecuencia: manchas de decenas de metros que disimulan el mosaico de la textura.
    c.lerpColors(a, b, THREE.MathUtils.clamp(noise.noise(x * 0.05, 0, z * 0.05) + 0.5, 0, 1));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  opts.material.vertexColors = true;
  const ground = new THREE.Mesh(geometry, opts.material);
  ground.receiveShadow = true;
  return ground;
}

/** Altura del terreno en (x, z) para un relieve de amplitud dada; sirve para apoyar objetos en el suelo. */
export function terrainHeight(x: number, z: number, amplitude: number): number {
  const dist = Math.hypot(x, z);
  // Transición suave desde la zona plana para que no aparezca un escalón en el borde.
  const ramp = THREE.MathUtils.smoothstep(dist, FLAT_RADIUS, RELIEF_RADIUS);
  return surfaceY(dist) + terrainNoise(x, z) * amplitude * ramp;
}

/** Ruido de terreno determinista en [-1, 1] aprox.: dos octavas de Perlin. */
function terrainNoise(x: number, z: number): number {
  return noise.noise(x * 0.06, 0.5, z * 0.06) * 1.4 + noise.noise(x * 0.2, 1.5, z * 0.2) * 0.5;
}

/** Altura del suelo (sin relieve) a una distancia horizontal del centro, por la curvatura del planeta. */
export function surfaceY(dist: number): number {
  return -(dist * dist) / (2 * GROUND_RADIUS);
}

/** Punto aleatorio en un anillo [min, max] alrededor del origen, apoyado en un terreno de amplitud dada. */
export function randomRingPoint(min: number, max: number, amplitude = 0): THREE.Vector3 {
  const angle = Math.random() * Math.PI * 2;
  const dist = min + Math.random() * (max - min);
  const x = Math.cos(angle) * dist;
  const z = Math.sin(angle) * dist;
  return new THREE.Vector3(x, terrainHeight(x, z, amplitude), z);
}

/**
 * Crea un InstancedMesh y deja que `place` posicione cada copia mediante un Object3D auxiliar.
 * Agrupar objetos repetidos en una sola llamada de dibujo es lo que mantiene los 72 fps en el Quest.
 */
export function createInstanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  count: number,
  place: (dummy: THREE.Object3D, index: number) => THREE.ColorRepresentation | void,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    const color = place(dummy, i);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (color !== undefined) mesh.setColorAt(i, new THREE.Color(color));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Roca irregular: icosaedro subdividido y deformado con ruido 3D, con normales suaves y UV planas.
 * @param seed desplaza el ruido para que cada llamada dé una forma distinta.
 */
export function createRockGeometry(seed: number, detail = 3, roughness = 0.35): THREE.BufferGeometry {
  let geometry: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  // El poliedro llega sin indexar: unir vértices es lo que permite normales suaves tras deformarlo.
  geometry = mergeVertices(geometry);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = noise.noise(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3) + noise.noise(v.x * 3 + seed, v.y * 3, v.z * 3) * 0.4;
    v.multiplyScalar(1 + n * roughness);
    pos.setXYZ(i, v.x, v.y, v.z);
    uvs.set([v.x + v.z * 0.5, v.y + v.z * 0.5], i * 2);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Niebla del color del horizonte del HDRI, para que el suelo lejano se funda con el cielo. */
export function skyFog(sky: Sky, near: number, far: number, tint: THREE.ColorRepresentation = 0xffffff): THREE.Fog {
  return new THREE.Fog(sky.horizon.clone().multiply(new THREE.Color(tint)), near, far);
}

/**
 * Luz direccional alineada con el sol del HDRI, con sombras solo alrededor del jugador:
 * un único mapa de 1024 cubriendo 18 m es lo que el Quest puede permitirse.
 */
export function createSun(sky: Sky, color: THREE.ColorRepresentation, intensity: number): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.position.copy(SHADOW_CENTER).addScaledVector(sky.sunDirection, 40);
  sun.target.position.copy(SHADOW_CENTER);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(1024);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_HALF_SIZE;
  cam.right = cam.top = SHADOW_HALF_SIZE;
  cam.near = 1;
  cam.far = 90;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  // El target debe estar en la escena para que su matriz se actualice.
  sun.add(sun.target);
  sun.target.position.sub(sun.position);
  return sun;
}

export interface WaterOptions {
  y: number;
  color: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  /** Velocidad de deriva de las ondas, en repeticiones por segundo. */
  flow?: number;
}

/**
 * Superficie líquida infinita (mar, pantano, aceite) que refleja el HDRI. En vez del Water de three
 * (que renderiza la escena dos veces, inviable en el Quest) usa un mapa de normales que se desplaza.
 */
export function createWater(opts: WaterOptions): { mesh: THREE.Mesh; update: (dt: number) => void } {
  const normalMap = createWaveNormals();
  normalMap.repeat.setScalar(60);
  const material = new THREE.MeshStandardMaterial({
    color: opts.color,
    roughness: opts.roughness ?? 0.05,
    metalness: opts.metalness ?? 0.1,
    normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    transparent: (opts.opacity ?? 1) < 1,
    opacity: opts.opacity ?? 1,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(400, 64), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = opts.y;
  mesh.receiveShadow = true;
  const flow = opts.flow ?? 0.02;
  const update = (dt: number) => {
    normalMap.offset.x += flow * dt;
    normalMap.offset.y += flow * 0.6 * dt;
  };
  return { mesh, update };
}

/** Mapa de normales repetible de oleaje, calculado a partir de una suma de senos de frecuencia entera. */
function createWaveNormals(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const TAU = Math.PI * 2;
  // Frecuencias enteras: el patrón encaja en los bordes y la textura se repite sin costuras.
  const waves = Array.from({ length: 10 }, () => ({
    fx: Math.round((Math.random() - 0.5) * 12),
    fy: Math.round((Math.random() - 0.5) * 12) || 1,
    phase: Math.random() * TAU,
    amp: 0.3 + Math.random(),
  }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const k = Math.cos(((w.fx * x + w.fy * y) / size) * TAU + w.phase) * w.amp;
        dx += k * w.fx;
        dy += k * w.fy;
      }
      const n = new THREE.Vector3(-dx * 0.02, -dy * 0.02, 1).normalize();
      const i = (y * size + x) * 4;
      img.data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], i);
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * Partículas que caen o suben (nieve, ceniza, brasas) dentro de una caja centrada en el jugador.
 * Devuelve los puntos y una función de actualización que recicla las que tocan el suelo.
 */
export function createFallingParticles(opts: {
  count: number;
  color: THREE.ColorRepresentation;
  size: number;
  speed: number;
  halfSize: number;
  height: number;
  opacity?: number;
}): { points: THREE.Points; update: (dt: number, time: number) => void } {
  const positions = new Float32Array(opts.count * 3);
  for (let i = 0; i < opts.count; i++) {
    positions.set(
      [(Math.random() * 2 - 1) * opts.halfSize, Math.random() * opts.height, (Math.random() * 2 - 1) * opts.halfSize],
      i * 3,
    );
  }
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute("position", attr);
  const material = new THREE.PointsMaterial({
    color: opts.color,
    map: createDotTexture(),
    size: opts.size,
    transparent: true,
    opacity: opts.opacity ?? 0.9,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  // La caja se mueve poco y la nube cambia cada frame: calcular su bounding sphere no compensa.
  points.frustumCulled = false;
  const update = (dt: number, time: number) => {
    for (let i = 0; i < opts.count; i++) {
      // Módulo en ambos sentidos: sirve tanto para lo que cae (nieve) como para lo que sube (brasas).
      const y = attr.getY(i) - opts.speed * dt;
      attr.setY(i, ((y % opts.height) + opts.height) % opts.height);
      // Deriva lateral leve para que no caigan en línea recta.
      attr.setX(i, attr.getX(i) + Math.sin(time * 0.7 + i) * 0.15 * dt);
    }
    attr.needsUpdate = true;
  };
  return { points, update };
}

/** Textura de punto redondo con borde difuso; sin ella, PointsMaterial dibuja cuadrados. */
export function createDotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.5, "rgba(255,255,255,0.8)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** Libera geometrías, materiales y texturas de un árbol de objetos para no acumular memoria de GPU. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}
