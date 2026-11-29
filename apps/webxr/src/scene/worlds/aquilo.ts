import * as THREE from "three";
import type { World } from "./types";
import { loadPbr, loadSky } from "./assets";
import {
  createFallingParticles,
  createGround,
  createInstanced,
  createRockGeometry,
  createSun,
  createWater,
  randomRingPoint,
  skyFog,
} from "./common";

/** Altura del océano helado; el suelo sobresale como una pequeña isla de nieve. */
const SEA_LEVEL = -0.4;

/** Aquilo: isla nevada en un océano polar nocturno, con témpanos, icebergs, nieve y auroras. */
export async function createAquilo(): Promise<World> {
  const [sky, ground] = await Promise.all([loadSky("qwantani_night_puresky", [0.05, 0.07, 0.13]), loadPbr("snow_02", { repeat: 1 / 2.5 })]);
  const group = new THREE.Group();

  group.add(createGround({ material: ground, amplitude: 0.3, tint: [0xe8f0ff, 0xb8c8e0] }));
  const ocean = createWater({ y: SEA_LEVEL, color: 0x041428, roughness: 0.03, flow: 0.012 });
  group.add(ocean.mesh);

  // Hielo: capa de barniz (clearcoat) sobre una base algo rugosa, como el hielo pulido por el viento.
  const ice = new THREE.MeshPhysicalMaterial({
    color: 0xbfe0f4,
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    sheen: 0.3,
    sheenColor: 0x9fd8ff,
  });
  group.add(createIceFloes(ice, 70));
  group.add(createIcebergs(ice, 26));

  const snow = createFallingParticles({ count: 1400, color: 0xffffff, size: 0.04, speed: 0.8, halfSize: 16, height: 12 });
  group.add(snow.points);

  const aurora = createAurora();
  group.add(aurora.mesh);

  // Luz de luna fría y una pizca de verde de la aurora sobre la nieve.
  group.add(createSun(sky, 0xbfd8ff, 0.9));
  group.add(new THREE.HemisphereLight(0x5fd0a0, 0x0c1424, 0.35));

  let time = 0;
  return {
    group,
    sky,
    fog: skyFog(sky, 20, 170, 0x9ab0ff),
    environmentIntensity: 2.5,
    update(dt) {
      time += dt;
      ocean.update(dt);
      snow.update(dt, time);
      aurora.update(time);
    },
  };
}

/** Témpanos irregulares y planos flotando en el océano alrededor de la isla. */
function createIceFloes(material: THREE.Material, count: number): THREE.Group {
  const group = new THREE.Group();
  for (let variant = 0; variant < 2; variant++) {
    group.add(
      createInstanced(createRockGeometry(variant * 7 + 3, 2, 0.25), material, count / 2, (d) => {
        const p = randomRingPoint(18, 70);
        d.position.set(p.x, SEA_LEVEL + 0.02, p.z);
        d.rotation.y = Math.random() * Math.PI;
        d.scale.set(0.8 + Math.random() * 2.5, 0.12, 0.8 + Math.random() * 2.5);
      }),
    );
  }
  return group;
}

/** Icebergs facetados por la erosión que asoman en el horizonte. */
function createIcebergs(material: THREE.Material, count: number): THREE.InstancedMesh {
  return createInstanced(createRockGeometry(42, 3, 0.45), material, count, (d) => {
    const p = randomRingPoint(35, 120);
    const s = 3 + Math.random() * 7;
    d.position.set(p.x, SEA_LEVEL, p.z);
    d.rotation.set(Math.random() * 0.3, Math.random() * 3, Math.random() * 0.3);
    d.scale.set(s, s * (1 + Math.random() * 1.5), s * (0.7 + Math.random() * 0.6));
  });
}

/** Aurora boreal: cinta curva en el cielo con un shader aditivo que ondula y cambia de color. */
function createAurora(): { mesh: THREE.Mesh; update: (time: number) => void } {
  // Arco cilíndrico abierto alrededor del jugador, solo por delante y a los lados.
  const geometry = new THREE.CylinderGeometry(220, 220, 70, 96, 1, true, Math.PI * 0.55, Math.PI * 0.9);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Ondulación horizontal que hace que la cortina parezca agitarse con el viento solar.
        p.y += sin(uv.x * 18.0 + uTime * 0.4) * 6.0;
        p.xz *= 1.0 + sin(uv.x * 9.0 - uTime * 0.25) * 0.04;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float rays = 0.55 + 0.45 * sin(vUv.x * 120.0 + uTime * 1.5) * sin(vUv.x * 37.0 - uTime * 0.7);
        float vertical = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
        float edges = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        vec3 color = mix(vec3(0.15, 1.0, 0.55), vec3(0.6, 0.3, 1.0), vUv.y);
        gl_FragColor = vec4(color * rays * vertical * edges * 0.55, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 95;
  return { mesh, update: (time) => (material.uniforms.uTime.value = time) };
}
