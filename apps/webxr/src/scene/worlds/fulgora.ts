import * as THREE from "three";
import type { World } from "./types";
import { instanceModel, loadModel, loadPbr, loadSky } from "./assets";
import { createGround, createInstanced, createSun, createWater, randomRingPoint, skyFog, terrainHeight } from "./common";

/** Amplitud del relieve; la chatarra y los pararrayos la usan para apoyarse en el suelo. */
const RELIEF = 0.5;
/** Tiempo que un relámpago permanece visible, en segundos. */
const BOLT_DURATION = 0.18;
/** Modelos de chatarra (Poly Haven) y su altura en metros dentro de los montones. */
const SCRAP_MODELS: [id: string, height: number, count: number][] = [
  ["old_tyre", 0.22, 30],
  ["barrel_03", 0.9, 24],
  ["can_rusted", 0.15, 40],
  ["propane_tank", 0.55, 16],
  ["old_military_crate", 0.3, 20],
];

/** Fulgora: isla de arena violácea en un mar de aceite, sembrada de chatarra y ruinas bajo tormentas eléctricas. */
export async function createFulgora(): Promise<World> {
  const [sky, ground, rust, ...scrapModels] = await Promise.all([
    // Crepúsculo teñido de violeta: el cielo eléctrico de Fulgora.
    loadSky("qwantani_moonrise_puresky", [0.45, 0.3, 0.75]),
    loadPbr("dense_sand", { repeat: 1 / 3 }),
    loadPbr("rusty_metal_02", { repeat: 2 }),
    ...SCRAP_MODELS.map(([id]) => loadModel(id)),
  ]);
  const group = new THREE.Group();

  group.add(createGround({ material: ground, amplitude: RELIEF, tint: [0xb7a0c8, 0x8a6f92] }));
  const oil = createWater({ y: -0.35, color: 0x07040c, roughness: 0.03, metalness: 0.5, flow: 0.008 });
  group.add(oil.mesh);

  const piles = Array.from({ length: 16 }, () => randomRingPoint(6, 24, RELIEF));
  const inPile = (d: THREE.Object3D, spread: number) => {
    const pile = piles[Math.floor(Math.random() * piles.length)];
    const x = pile.x + (Math.random() - 0.5) * spread;
    const z = pile.z + (Math.random() - 0.5) * spread;
    d.position.set(x, terrainHeight(x, z, RELIEF) - 0.03, z);
  };
  scrapModels.forEach((model, m) => {
    const [, height, count] = SCRAP_MODELS[m];
    group.add(
      instanceModel(model, count, (d) => {
        inPile(d, 3);
        // Algunos tumbados o volcados: así parece un vertedero y no un almacén ordenado.
        d.rotation.set(Math.random() < 0.4 ? Math.PI / 2 : 0, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.4);
        d.scale.setScalar(0.8 + Math.random() * 0.6);
      }, height),
    );
  });
  group.add(createScrapPlates(rust, inPile, 70));
  group.add(createRuins(rust, 22));
  const rodTips = createLightningRods(group, 4);

  const moonLight = createSun(sky, 0xc8b0ff, 1.3);
  group.add(moonLight);
  const ambient = new THREE.HemisphereLight(0x8a6aba, 0x201430, 0.4);
  group.add(ambient);

  const bolt = createBolt();
  group.add(bolt.line);
  const flash = new THREE.PointLight(0xd8c8ff, 0, 400, 0);
  group.add(flash);

  let nextStrike = 1.5;
  let boltLeft = 0;
  return {
    group,
    sky,
    fog: skyFog(sky, 20, 180, 0xc8a8ff),
    update(dt) {
      oil.update(dt);
      nextStrike -= dt;
      if (nextStrike <= 0) {
        // Un tercio de los rayos cae en los pararrayos cercanos, como si los atrajeran.
        const target = Math.random() < 0.33 ? rodTips[Math.floor(Math.random() * rodTips.length)] : randomRingPoint(25, 110);
        bolt.strike(target);
        flash.position.set(target.x, 30, target.z);
        boltLeft = BOLT_DURATION;
        nextStrike = 1.5 + Math.random() * 4;
      }
      boltLeft = Math.max(0, boltLeft - dt);
      // Parpadeo doble típico de un relámpago real.
      const k = boltLeft > 0 ? (Math.sin((boltLeft / BOLT_DURATION) * Math.PI * 3) > 0 ? 1 : 0.3) : 0;
      bolt.line.visible = boltLeft > 0;
      flash.intensity = k * 6;
      ambient.intensity = 0.4 + k * 1.6;
    },
  };
}

/** Planchas y vigas oxidadas entre los montones de chatarra. */
function createScrapPlates(
  rust: THREE.MeshStandardMaterial,
  inPile: (d: THREE.Object3D, spread: number) => void,
  count: number,
): THREE.InstancedMesh {
  return createInstanced(new THREE.BoxGeometry(1, 1, 1), rust, count, (d) => {
    inPile(d, 3.5);
    d.position.y += Math.random() * 0.3;
    d.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const beam = Math.random() < 0.4;
    d.scale.set(beam ? 0.12 : 0.6 + Math.random(), 0.03 + Math.random() * 0.05, beam ? 1.5 + Math.random() * 2 : 0.5 + Math.random());
  });
}

/** Ruinas de torres metálicas de una civilización desaparecida, algunas inclinadas, en el horizonte. */
function createRuins(rust: THREE.MeshStandardMaterial, count: number): THREE.InstancedMesh {
  const material = rust.clone();
  material.color.setHex(0x6a5a70);
  return createInstanced(new THREE.BoxGeometry(1, 1, 1), material, count, (d) => {
    const p = randomRingPoint(45, 120);
    const h = 12 + Math.random() * 35;
    const w = 3 + Math.random() * 6;
    d.position.set(p.x, p.y + h / 2 - 2, p.z);
    d.scale.set(w, h, w * (0.6 + Math.random() * 0.8));
    d.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI, (Math.random() - 0.5) * 0.25);
  });
}

/** Pararrayos con punta luminosa; devuelve la posición de cada punta para dirigir rayos hacia ellas. */
function createLightningRods(group: THREE.Group, count: number): THREE.Vector3[] {
  const tips: THREE.Vector3[] = [];
  const pole = new THREE.MeshStandardMaterial({ color: 0x8a8a9a, metalness: 0.9, roughness: 0.35 });
  const tip = new THREE.MeshStandardMaterial({ color: 0x9080c0, emissive: 0xcab8ff, emissiveIntensity: 2 });
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.4;
    const dist = 9 + Math.random() * 5;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const p = new THREE.Vector3(x, terrainHeight(x, z, RELIEF), z);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 5, 12), pole);
    rod.position.set(p.x, p.y + 2.5, p.z);
    rod.castShadow = true;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 12), tip);
    ball.position.set(p.x, p.y + 5.1, p.z);
    group.add(rod, ball);
    tips.push(ball.position.clone());
  }
  return tips;
}

/** Línea en zigzag reutilizable para dibujar relámpagos; `strike` la regenera hacia un punto. */
function createBolt(): { line: THREE.Line; strike: (target: THREE.Vector3) => void } {
  const segments = 14;
  const positions = new Float32Array((segments + 1) * 3);
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute("position", attr);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xf0e8ff, fog: false }));
  line.visible = false;
  // Los vértices cambian en cada rayo; la bounding sphere inicial (en el origen) lo ocultaría.
  line.frustumCulled = false;
  const strike = (target: THREE.Vector3) => {
    const top = new THREE.Vector3(target.x + (Math.random() - 0.5) * 20, 90, target.z + (Math.random() - 0.5) * 20);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = top.clone().lerp(target, t);
      // Sin desviación en los extremos para que el rayo nazca en la nube y acabe justo en el objetivo.
      const jitter = i === 0 || i === segments ? 0 : 6 * (1 - t * 0.6);
      attr.setXYZ(i, p.x + (Math.random() - 0.5) * jitter, p.y, p.z + (Math.random() - 0.5) * jitter);
    }
    attr.needsUpdate = true;
  };
  return { line, strike };
}
