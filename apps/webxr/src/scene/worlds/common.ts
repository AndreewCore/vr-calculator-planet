import * as THREE from "three";

/**
 * Radio de curvatura del planeta. Con 500 m el horizonte queda a unos 40 m de los ojos:
 * se nota que es un planeta sin que los volcanes o icebergs lejanos se escondan tras la curva.
 */
export const GROUND_RADIUS = 500;
/** Tamaño del terreno; más allá la niebla de cada mundo lo oculta. */
const GROUND_SIZE = 600;
/** Radio plano alrededor de la calculadora: el teletransporte asume suelo en y = 0. */
const FLAT_RADIUS = 6;
/** Distancia a la que el relieve alcanza su amplitud completa. */
const RELIEF_RADIUS = 12;

export interface GroundOptions {
  /** Dos colores que se mezclan según el ruido, para que el suelo no sea monocromo. */
  colors: [THREE.ColorRepresentation, THREE.ColorRepresentation];
  /** Altura máxima del relieve, en metros. */
  amplitude: number;
  roughness?: number;
  metalness?: number;
}

/** Suelo: malla con curvatura planetaria, relieve determinista y colores por vértice; plano en el centro. */
export function createGround(opts: GroundOptions): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 180, 180).rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color(opts.colors[0]);
  const b = new THREE.Color(opts.colors[1]);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const noise = terrainNoise(x, z);
    pos.setY(i, terrainHeight(x, z, opts.amplitude));
    c.lerpColors(a, b, THREE.MathUtils.clamp(noise * 0.5 + 0.5, 0, 1));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.95,
    metalness: opts.metalness ?? 0,
    flatShading: true,
  });
  return new THREE.Mesh(geometry, material);
}

/** Altura del terreno en (x, z) para un relieve de amplitud dada; sirve para apoyar objetos en el suelo. */
export function terrainHeight(x: number, z: number, amplitude: number): number {
  const dist = Math.hypot(x, z);
  // Transición suave desde la zona plana para que no aparezca un escalón en el borde.
  const ramp = THREE.MathUtils.smoothstep(dist, FLAT_RADIUS, RELIEF_RADIUS);
  return surfaceY(dist) + terrainNoise(x, z) * amplitude * ramp;
}

/** Ruido barato y determinista en [-1, 1] aprox., suma de senos a dos escalas. */
function terrainNoise(x: number, z: number): number {
  return (Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin(x * 0.63 + z * 0.51) * 0.4) / 1.4;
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
  return mesh;
}

/** Cúpula de estrellas como nube de puntos lejana. */
export function createStarfield(count: number, color: THREE.ColorRepresentation = 0xffffff, size = 1.2): THREE.Points {
  const positions = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.randomDirection().multiplyScalar(450 + Math.random() * 50);
    // Sin estrellas bajo el horizonte: el suelo las taparía igualmente y así no gastan vértices.
    v.y = Math.abs(v.y);
    positions.set([v.x, v.y, v.z], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  // Sin niebla: las estrellas están más allá del far de la niebla y desaparecerían.
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: true, fog: false }));
}

/** Astro en el cielo (sol, luna, planeta vecino); ignora la niebla para seguir visible a lo lejos. */
export function createSkyBody(radius: number, color: THREE.ColorRepresentation, position: THREE.Vector3Tuple, glow = false): THREE.Mesh {
  const material = glow
    ? new THREE.MeshBasicMaterial({ color, fog: false })
    : new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, fog: false });
  const body = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  body.position.set(...position);
  return body;
}

/** Superficie líquida infinita (mar, pantano) a una altura dada; el suelo emerge como una isla. */
export function createLiquidPlane(y: number, material: THREE.Material): THREE.Mesh {
  const plane = new THREE.Mesh(new THREE.CircleGeometry(400, 64), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = y;
  return plane;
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
