import * as THREE from "three";
import type { World } from "./types";
import { loadPbr, loadSky } from "./assets";
import { createDotTexture, createGround, createInstanced, createSun, createWater, randomRingPoint, skyFog } from "./common";

/** Amplitud del relieve; la vegetación la usa para brotar desde el suelo. */
const RELIEF = 0.45;

interface Stalk {
  base: THREE.Vector3;
  height: number;
  lean: number;
  yaw: number;
  phase: number;
}

/** Gleba: pantano húmedo y brumoso de lodo y hojarasca, cubierto de vegetación fúngica pastel que se mece. */
export async function createGleba(): Promise<World> {
  const [sky, ground] = await Promise.all([
    loadSky("kloofendal_misty_morning_puresky"),
    loadPbr("brown_mud_leaves_01", { repeat: 1 / 3 }),
  ]);
  const group = new THREE.Group();

  group.add(createGround({ material: ground, amplitude: RELIEF, tint: [0xffffff, 0x9aa070] }));
  const swamp = createWater({ y: -0.15, color: 0x2e3a1e, roughness: 0.08, opacity: 0.92, flow: 0.006 });
  group.add(swamp.mesh);

  const flora = createFungalFlora(90);
  group.add(flora.group);
  group.add(createBulbs(110));

  const spores = createSpores(500);
  group.add(spores.points);

  group.add(createSun(sky, 0xffe8c0, 1.4));

  let time = 0;
  return {
    group,
    sky,
    // Niebla densa y cercana: es lo que más define la sensación de pantano.
    fog: skyFog(sky, 6, 75, 0xd8e0b0),
    update(dt) {
      time += dt;
      swamp.update(dt);
      flora.update(time);
      spores.update(time);
    },
  };
}

/** Tallos curvos con sombrero en forma de bulbo; se actualizan cada frame para que se mezan. */
function createFungalFlora(count: number): { group: THREE.Group; update: (time: number) => void } {
  const stalks: Stalk[] = Array.from({ length: count }, () => ({
    base: randomRingPoint(6.5, 45, RELIEF),
    height: 2 + Math.random() * 5,
    lean: (Math.random() - 0.5) * 0.5,
    yaw: Math.random() * Math.PI * 2,
    phase: Math.random() * Math.PI * 2,
  }));
  const capPalette = [0xff9cc8, 0xf6d24a, 0xd88aff, 0xffb27a, 0xa8e070];

  // Cilindro con origen en la base para que la rotación lo incline desde el suelo.
  const stalkGeometry = new THREE.CylinderGeometry(0.06, 0.16, 1, 12, 4).translate(0, 0.5, 0);
  const stems = createInstanced(
    stalkGeometry,
    new THREE.MeshStandardMaterial({ color: 0xd8c8a0, roughness: 0.65 }),
    count,
    () => undefined,
  );
  // Sombreros húmedos y algo translúcidos: brillo especular alto y un leve emisivo que simula dispersión.
  const capMaterial = new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6, sheen: 0.5, emissive: 0x2a1420 });
  const caps = createInstanced(new THREE.SphereGeometry(1, 24, 14), capMaterial, count, () =>
    capPalette[Math.floor(Math.random() * capPalette.length)],
  );

  const dummy = new THREE.Object3D();
  const tip = new THREE.Vector3();
  const update = (time: number) => {
    stalks.forEach((s, i) => {
      const sway = Math.sin(time * 0.8 + s.phase) * 0.06;
      dummy.position.copy(s.base);
      dummy.rotation.set(s.lean + sway, s.yaw, sway * 0.5);
      dummy.scale.set(1, s.height, 1);
      dummy.updateMatrix();
      stems.setMatrixAt(i, dummy.matrix);

      // La punta del tallo, para colocar el sombrero justo encima aunque esté inclinado.
      tip.set(0, 1, 0).applyMatrix4(dummy.matrix);
      dummy.position.copy(tip);
      dummy.scale.set(0.45 + s.height * 0.08, 0.3 + s.height * 0.05, 0.45 + s.height * 0.08);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
    });
    stems.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
  };
  update(0);
  // Las matrices cambian cada frame y la bounding sphere calculada al inicio quedaría desfasada.
  stems.frustumCulled = caps.frustumCulled = false;
  return { group: new THREE.Group().add(stems, caps), update };
}

/** Bulbos luminosos a ras de suelo: dan puntos de color cálido entre la bruma. */
function createBulbs(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0x553322 }),
    count,
    (d) => {
      const p = randomRingPoint(5.5, 35, RELIEF);
      const s = 0.12 + Math.random() * 0.35;
      d.position.set(p.x, p.y + s * 0.5, p.z);
      d.scale.set(s, s * (1 + Math.random()), s);
      return new THREE.Color().setHSL(0.9 + Math.random() * 0.2, 0.7, 0.6);
    },
  );
}

/** Esporas que flotan a media altura alrededor del jugador. */
function createSpores(count: number): { points: THREE.Points; update: (time: number) => void } {
  const base = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    base.set([(Math.random() - 0.5) * 30, 0.3 + Math.random() * 4, (Math.random() - 0.5) * 30], i * 3);
  }
  const attr = new THREE.BufferAttribute(base.slice(), 3);
  const geometry = new THREE.BufferGeometry().setAttribute("position", attr);
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: 0xfff0a0, map: createDotTexture(), size: 0.06, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  points.frustumCulled = false;
  const update = (time: number) => {
    for (let i = 0; i < count; i++) {
      // Oscilación alrededor de una posición base: flotan sin alejarse ni requerir reciclado.
      attr.setXYZ(
        i,
        base[i * 3] + Math.sin(time * 0.3 + i) * 0.5,
        base[i * 3 + 1] + Math.sin(time * 0.5 + i * 1.3) * 0.3,
        base[i * 3 + 2] + Math.cos(time * 0.4 + i * 0.7) * 0.5,
      );
    }
    attr.needsUpdate = true;
  };
  return { points, update };
}
