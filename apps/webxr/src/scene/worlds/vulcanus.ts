import * as THREE from "three";
import { ImprovedNoise } from "three/examples/jsm/math/ImprovedNoise.js";
import type { World } from "./types";
import { instanceModel, loadModel, loadPbr, loadSky } from "./assets";
import { createFallingParticles, createGround, createInstanced, createSun, randomRingPoint, skyFog, surfaceY } from "./common";

/** Amplitud del relieve; las grietas y lagunas la usan para apoyarse sobre el basalto. */
const RELIEF = 1.1;

/** Vulcanus: roca volcánica oscura surcada por lava viva, volcanes humeantes y un atardecer abrasador. */
export async function createVulcanus(): Promise<World> {
  const [sky, ground, cliff, boulder] = await Promise.all([
    // Atardecer terrestre teñido de rojo y oscurecido: nubes reales bajo un cielo de ceniza.
    loadSky("industrial_sunset_02_puresky", [0.9, 0.32, 0.16]),
    loadPbr("dark_rock", { repeat: 1 / 3 }),
    loadPbr("rock_boulder_cracked", { repeat: 4, color: 0x5a4a42 }),
    loadModel("moon_rock_03"),
  ]);
  const group = new THREE.Group();

  group.add(createGround({ material: ground, amplitude: RELIEF, tint: [0x8a7a72, 0x4a3e3a] }));

  const lavaTexture = createLavaTexture();
  const lava = new THREE.MeshStandardMaterial({
    color: 0x1a0a05,
    roughness: 0.85,
    emissive: 0xff5a14,
    emissiveMap: lavaTexture,
    emissiveIntensity: 2,
  });
  group.add(createLavaCracks(lava, 45));
  group.add(createLavaPools(lava, 8));
  group.add(createVolcanoes(cliff, 6));
  group.add(
    instanceModel(boulder, 30, (d) => {
      const p = randomRingPoint(4, 35, RELIEF);
      d.position.set(p.x, p.y - 0.05, p.z);
      d.rotation.set(Math.random() * 0.3, Math.random() * Math.PI * 2, Math.random() * 0.3);
      d.scale.setScalar(0.4 + Math.random() * 2.2);
    }, 0.6, 0x3a302c),
  );

  const ash = createFallingParticles({ count: 900, color: 0x8a6a5a, size: 0.05, speed: 0.6, halfSize: 18, height: 14, opacity: 0.7 });
  group.add(ash.points);
  const embers = createFallingParticles({ count: 250, color: 0xff8a2a, size: 0.06, speed: -0.9, halfSize: 14, height: 10 });
  group.add(embers.points);

  group.add(createSun(sky, 0xffa060, 2.2));
  // Luz rasante roja desde abajo: imita el resplandor de la lava sobre el tablero.
  const glow = new THREE.PointLight(0xff4a10, 4, 14);
  glow.position.set(2, 0.3, -3);
  group.add(glow);

  let time = 0;
  return {
    group,
    sky,
    fog: skyFog(sky, 25, 230, 0xff9070),
    update(dt) {
      time += dt;
      const pulse = 1.8 + Math.sin(time * 1.7) * 0.4 + Math.sin(time * 4.3) * 0.15;
      lava.emissiveIntensity = pulse;
      // La costra se desplaza despacio, como la lava que fluye bajo ella.
      lavaTexture.offset.set(time * 0.01, time * 0.006);
      glow.intensity = 3 + pulse;
      ash.update(dt, time);
      embers.update(dt, time);
    },
  };
}

/**
 * Textura emisiva de lava: vetas brillantes (ruido "ridged") entre placas de costra oscura.
 * Se muestrea el ruido en un toro 4D aproximado (dos círculos) para que la textura se repita sin costuras.
 */
function createLavaTexture(): THREE.CanvasTexture {
  const size = 256;
  const noise = new ImprovedNoise();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const R = 1.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = (x / size) * Math.PI * 2;
      const b = (y / size) * Math.PI * 2;
      // Circulo en (cos a, sin a) para x y otro en (cos b) para y: periodicidad exacta en ambos ejes.
      const nx = Math.cos(a) * R;
      const ny = Math.sin(a) * R + Math.cos(b) * R;
      const nz = Math.sin(b) * R;
      let ridge = 0;
      let amp = 1;
      let freq = 1;
      for (let o = 0; o < 3; o++) {
        ridge += (1 - Math.abs(noise.noise(nx * freq, ny * freq, nz * freq)) * 2) * amp;
        amp *= 0.5;
        freq *= 2.1;
      }
      const v = Math.pow(THREE.MathUtils.clamp(ridge / 1.75, 0, 1), 4);
      const i = (y * size + x) * 4;
      img.data.set([255 * Math.min(1, v * 1.2), 255 * v * 0.55, 255 * v * 0.15, 255], i);
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Grietas de lava: prismas finos y largos semienterrados en el basalto. */
function createLavaCracks(material: THREE.Material, count: number): THREE.InstancedMesh {
  const cracks = createInstanced(new THREE.BoxGeometry(1, 0.12, 1), material, count, (d) => {
    const p = randomRingPoint(6, 46, RELIEF);
    d.position.set(p.x, p.y + 0.01, p.z);
    d.rotation.y = Math.random() * Math.PI;
    d.scale.set(0.15 + Math.random() * 0.35, 1, 3 + Math.random() * 9);
  });
  cracks.castShadow = false;
  return cracks;
}

/** Lagunas de lava abiertas. */
function createLavaPools(material: THREE.Material, count: number): THREE.InstancedMesh {
  const pools = createInstanced(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), material, count, (d) => {
    const p = randomRingPoint(12, 42, RELIEF);
    d.position.set(p.x, p.y + 0.06, p.z);
    d.scale.set(2 + Math.random() * 3, 1, 1.5 + Math.random() * 3);
  });
  pools.castShadow = false;
  return pools;
}

/** Volcanes lejanos de roca agrietada con el cráter incandescente. */
function createVolcanoes(rock: THREE.Material, count: number): THREE.Group {
  const spots = Array.from({ length: count }, (_, i) => ({
    angle: (i / count) * Math.PI * 2 + Math.random() * 0.5,
    dist: 80 + Math.random() * 40,
    s: 0.7 + Math.random() * 0.7,
  }));
  const place = (d: THREE.Object3D, i: number, y: number) => {
    const { angle, dist, s } = spots[i];
    d.position.set(Math.cos(angle) * dist, surfaceY(dist) + y * s, Math.sin(angle) * dist);
    d.scale.setScalar(s);
  };
  // Cono truncado con laderas irregulares: la cima abierta deja sitio al cráter.
  const cone = new THREE.CylinderGeometry(4, 28, 36, 40, 10, true);
  const noise = new ImprovedNoise();
  const pos = cone.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + noise.noise(x * 0.15, y * 0.15, z * 0.15) * 0.25;
    pos.setXYZ(i, x * k, y, z * k);
  }
  cone.computeVertexNormals();
  const cones = createInstanced(cone, rock, count, (d, i) => place(d, i, 16));
  const craters = createInstanced(
    new THREE.CircleGeometry(4, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff6a1a, fog: false }),
    count,
    (d, i) => place(d, i, 33.8),
  );
  return new THREE.Group().add(cones, craters);
}
