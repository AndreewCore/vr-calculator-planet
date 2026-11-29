import * as THREE from "three";
import type { World } from "./types";
import { createGround, createInstanced, createSkyBody, randomRingPoint } from "./common";

/** Amplitud del relieve; los objetos la usan para apoyarse sobre el terreno. */
const RELIEF = 0.9;

/** Nauvis: planeta templado de praderas verdes, bosques bajos, charcas y cielo despejado. */
export function createNauvis(): World {
  const group = new THREE.Group();
  const sky = new THREE.Color(0x9cc6e4);

  group.add(createGround({ colors: [0x46702f, 0x7d8f3c], amplitude: RELIEF }));
  group.add(createTrees(70));
  group.add(createRocks(35));
  group.add(createPuddles(6));

  const clouds = createClouds(14);
  group.add(clouds);
  group.add(createSkyBody(10, 0xd8dde6, [170, 140, -260]));

  group.add(new THREE.HemisphereLight(0xcfe6ff, 0x3a5a22, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(60, 90, 40);
  group.add(sun);

  return {
    group,
    background: sky,
    fog: new THREE.Fog(sky, 25, 150),
    update(dt) {
      // Las nubes giran lentamente alrededor del jugador: viento sin tener que reciclar posiciones.
      clouds.rotation.y += dt * 0.01;
    },
  };
}

/** Bosque bajo: troncos y copas cónicas instanciadas, dejando libre el entorno de la calculadora. */
function createTrees(count: number): THREE.Group {
  const spots = Array.from({ length: count }, () => ({
    p: randomRingPoint(8, 55, RELIEF),
    s: 0.8 + Math.random() * 1.2,
    yaw: Math.random() * Math.PI,
  }));
  const trunks = createInstanced(
    new THREE.CylinderGeometry(0.12, 0.18, 1.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x5a3b24, roughness: 1, flatShading: true }),
    count,
    (d, i) => {
      const { p, s } = spots[i];
      d.position.set(p.x, p.y + 0.6 * s, p.z);
      d.scale.setScalar(s);
    },
  );
  const crowns = createInstanced(
    new THREE.ConeGeometry(0.9, 2.4, 7),
    new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
    count,
    (d, i) => {
      const { p, s, yaw } = spots[i];
      d.position.set(p.x, p.y + 2.1 * s, p.z);
      d.rotation.y = yaw;
      d.scale.setScalar(s);
      return new THREE.Color().setHSL(0.27 + Math.random() * 0.06, 0.5, 0.22 + Math.random() * 0.1);
    },
  );
  return new THREE.Group().add(trunks, crowns);
}

/** Rocas grises dispersas para dar escala. */
function createRocks(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0x80807a, roughness: 1, flatShading: true }),
    count,
    (d) => {
      const p = randomRingPoint(6, 40, RELIEF);
      const s = 0.15 + Math.random() * 0.7;
      d.position.set(p.x, p.y + s * 0.3, p.z);
      d.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      d.scale.set(s, s * 0.7, s);
    },
  );
}

/** Charcas de agua azul que reflejan el cielo. */
function createPuddles(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3b78a8, roughness: 0.1, metalness: 0.4 }),
    count,
    (d) => {
      const p = randomRingPoint(9, 30, RELIEF);
      d.position.set(p.x, p.y + 0.05, p.z);
      d.scale.set(1.5 + Math.random() * 3, 1, 1 + Math.random() * 2);
      d.rotation.y = Math.random() * Math.PI;
    },
  );
}

/** Nubes blancas achatadas a gran altura. */
function createClouds(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.85 }),
    count,
    (d) => {
      const angle = Math.random() * Math.PI * 2;
      const dist = 60 + Math.random() * 120;
      d.position.set(Math.cos(angle) * dist, 45 + Math.random() * 30, Math.sin(angle) * dist);
      d.scale.set(12 + Math.random() * 14, 3 + Math.random() * 2, 7 + Math.random() * 6);
    },
  );
}
