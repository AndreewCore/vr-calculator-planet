import * as THREE from "three";
import type { World } from "./types";
import {
  createFallingParticles,
  createGround,
  createInstanced,
  createLiquidPlane,
  createSkyBody,
  createStarfield,
  randomRingPoint,
} from "./common";

/** Altura del océano helado; el suelo sobresale como una pequeña isla de hielo. */
const SEA_LEVEL = -0.4;

/** Aquilo: isla de hielo en un océano polar oscuro, con témpanos, icebergs, nieve y auroras. */
export function createAquilo(): World {
  const group = new THREE.Group();
  const sky = new THREE.Color(0x050a1c);

  group.add(createGround({ colors: [0xdfeaf4, 0xa9bfd6], amplitude: 0.3, roughness: 0.6 }));
  group.add(createLiquidPlane(SEA_LEVEL, new THREE.MeshStandardMaterial({ color: 0x0a2140, roughness: 0.1, metalness: 0.4 })));
  group.add(createIceFloes(70));
  group.add(createIcebergs(26));

  const snow = createFallingParticles({ count: 1400, color: 0xffffff, size: 0.04, speed: 0.8, halfSize: 16, height: 12 });
  group.add(snow.points);

  const aurora = createAurora();
  group.add(aurora.mesh);
  group.add(createStarfield(3500, 0xdfe8ff, 1.4));
  group.add(createSkyBody(14, 0x8aa0c0, [-150, 50, -260]));

  group.add(new THREE.HemisphereLight(0x6f8fd0, 0x0c1424, 0.8));
  const sun = new THREE.DirectionalLight(0xbfd8ff, 1.1);
  // Sol muy bajo en el horizonte: luz rasante y sombras largas de invierno polar.
  sun.position.set(-150, 25, -260);
  group.add(sun);

  let time = 0;
  return {
    group,
    background: sky,
    fog: new THREE.Fog(0x0b1530, 15, 150),
    update(dt) {
      time += dt;
      snow.update(dt, time);
      aurora.update(time);
    },
  };
}

/** Témpanos hexagonales flotando en el océano alrededor de la isla. */
function createIceFloes(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.CylinderGeometry(1, 1, 0.3, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.5, flatShading: true }),
    count,
    (d) => {
      const p = randomRingPoint(18, 70);
      d.position.set(p.x, SEA_LEVEL + 0.05, p.z);
      d.rotation.y = Math.random() * Math.PI;
      d.scale.set(0.8 + Math.random() * 2.5, 1, 0.8 + Math.random() * 2.5);
      return new THREE.Color().setHSL(0.58, 0.3, 0.75 + Math.random() * 0.15);
    },
  );
}

/** Icebergs facetados que asoman en el horizonte. */
function createIcebergs(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0xcfe6ff, roughness: 0.35, flatShading: true }),
    count,
    (d) => {
      const p = randomRingPoint(35, 120);
      const s = 3 + Math.random() * 7;
      d.position.set(p.x, SEA_LEVEL, p.z);
      d.rotation.set(Math.random(), Math.random() * 3, Math.random());
      d.scale.set(s, s * (1 + Math.random() * 1.5), s * (0.7 + Math.random() * 0.6));
    },
  );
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
