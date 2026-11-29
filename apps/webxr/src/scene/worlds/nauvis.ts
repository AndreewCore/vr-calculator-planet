import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "./types";
import { instanceModel, loadModel, loadPbr, loadSky } from "./assets";
import { createGround, createInstanced, createRockGeometry, createSun, createWater, randomRingPoint, skyFog, terrainHeight } from "./common";

/** Amplitud del relieve; los objetos la usan para apoyarse sobre el terreno. */
const RELIEF = 0.9;

/** Nauvis: pradera templada con pinares, rocas con musgo, helechos, lagunas y cielo de nubes dispersas. */
export async function createNauvis(): Promise<World> {
  const [sky, ground, rock, bark, fern] = await Promise.all([
    loadSky("kloofendal_48d_partly_cloudy_puresky"),
    loadPbr("leafy_grass", { repeat: 1 / 3 }),
    loadPbr("mossy_rock"),
    loadPbr("pine_bark"),
    loadModel("fern_02"),
  ]);
  const group = new THREE.Group();

  group.add(createGround({ material: ground, amplitude: RELIEF, tint: [0xffffff, 0xb8c48a] }));
  const lake = createWater({ y: -0.55, color: 0x1d3a44, roughness: 0.04 });
  group.add(lake.mesh);
  group.add(createPines(bark, ground.map!, 70));
  group.add(createRocks(rock, 36));
  group.add(
    instanceModel(fern, 45, (d) => {
      const p = randomRingPoint(3.5, 30, RELIEF);
      d.position.copy(p);
      d.rotation.y = Math.random() * Math.PI * 2;
      d.scale.setScalar(0.7 + Math.random() * 0.8);
    }, 0.55),
  );
  const grass = createGrass(5000);
  group.add(grass.mesh);

  group.add(createSun(sky, 0xfff1d6, 2.2));

  return {
    group,
    sky,
    fog: skyFog(sky, 40, 260),
    update(dt) {
      lake.update(dt);
      grass.update(dt);
    },
  };
}

/** Pinos: tronco con corteza real y copa de varios conos deformados, todo instanciado. */
function createPines(bark: THREE.MeshStandardMaterial, leaves: THREE.Texture, count: number): THREE.Group {
  const spots = Array.from({ length: count }, () => ({
    p: randomRingPoint(9, 60, RELIEF),
    s: 0.8 + Math.random() * 1.4,
    yaw: Math.random() * Math.PI * 2,
  }));
  for (const map of [bark.map, bark.normalMap, bark.aoMap]) map?.repeat.set(2, 3);
  const trunks = createInstanced(new THREE.CylinderGeometry(0.12, 0.22, 3, 10).translate(0, 1.5, 0), bark, count, (d, i) => {
    const { p, s } = spots[i];
    d.position.copy(p);
    d.scale.setScalar(s);
  });

  // Copa en capas: cada cono algo deformado para que la silueta no sea un cono de libro.
  const layers = [0, 1, 2, 3].map((i) => {
    const radius = 1.5 - i * 0.32;
    const cone = new THREE.ConeGeometry(radius, 1.9, 14, 3, true).translate(0, 1.6 + i * 0.95, 0);
    const pos = cone.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const k = 1 + (Math.random() - 0.5) * 0.25;
      pos.setX(v, pos.getX(v) * k);
      pos.setZ(v, pos.getZ(v) * k);
    }
    cone.computeVertexNormals();
    return cone;
  });
  const needles = leaves.clone();
  needles.repeat.set(3, 2);
  const crowns = createInstanced(
    mergeGeometries(layers)!,
    new THREE.MeshStandardMaterial({ map: needles, color: 0x4d6a3a, roughness: 0.9, side: THREE.DoubleSide }),
    count,
    (d, i) => {
      const { p, s, yaw } = spots[i];
      d.position.copy(p);
      d.rotation.y = yaw;
      d.scale.setScalar(s);
      return new THREE.Color().setHSL(0.27 + Math.random() * 0.05, 0.25, 0.45 + Math.random() * 0.15);
    },
  );
  return new THREE.Group().add(trunks, crowns);
}

/** Rocas con musgo semienterradas, en tres formas distintas para que no se repitan. */
function createRocks(material: THREE.MeshStandardMaterial, count: number): THREE.Group {
  const group = new THREE.Group();
  for (let variant = 0; variant < 3; variant++) {
    group.add(
      createInstanced(createRockGeometry(variant * 10), material, Math.ceil(count / 3), (d) => {
        const p = randomRingPoint(4, 40, RELIEF);
        const s = 0.2 + Math.random() * 0.9;
        d.position.set(p.x, p.y + s * 0.15, p.z);
        d.rotation.set(Math.random() * 0.4, Math.random() * Math.PI * 2, Math.random() * 0.4);
        d.scale.set(s * (1 + Math.random() * 0.6), s * 0.6, s);
      }),
    );
  }
  return group;
}

/**
 * Césped: briznas instanciadas alrededor del jugador que se mecen con un desplazamiento en el
 * vertex shader (más barato que actualizar miles de matrices por frame).
 */
function createGrass(count: number): { mesh: THREE.InstancedMesh; update: (dt: number) => void } {
  // Brizna: tira de 3 segmentos que se estrecha hacia la punta; uv.y = altura relativa.
  const blade = new THREE.PlaneGeometry(0.035, 1, 1, 3).translate(0, 0.5, 0);
  const pos = blade.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(0x2f4a18);
  const tip = new THREE.Color(0x9fb85a);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i);
    pos.setX(i, pos.getX(i) * (1 - h));
    c.lerpColors(base, tip, h);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  blade.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  blade.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  const time = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      // Fase según la posición de la instancia: el viento recorre el prado como una ola.
      vec3 root = instanceMatrix[3].xyz;
      float sway = sin(uTime * 1.8 + root.x * 0.35 + root.z * 0.25) * 0.5 + sin(uTime * 3.1 + root.x) * 0.15;
      transformed.x += sway * 0.25 * uv.y * uv.y;`,
    );
  };

  const mesh = createInstanced(blade, material, count, (d) => {
    // Distribución sesgada hacia el centro: más briznas cerca, donde se ven, y menos a lo lejos.
    const dist = 0.6 + Math.pow(Math.random(), 1.6) * 16;
    const angle = Math.random() * Math.PI * 2;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    d.position.set(x, terrainHeight(x, z, RELIEF) - 0.02, z);
    d.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI, 0);
    // Césped segado en la zona de juego: si no, taparía los objetos agarrables del suelo.
    const mown = THREE.MathUtils.smoothstep(dist, 3, 5);
    d.scale.set(1, 0.05 + Math.random() * (0.06 + 0.25 * mown) + 0.07 * mown, 1);
  });
  // Las sombras de miles de briznas cuestan demasiado en el Quest y apenas se notarían.
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return { mesh, update: (dt) => (time.value += dt) };
}
