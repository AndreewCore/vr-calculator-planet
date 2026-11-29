import * as THREE from "three";
import type { World } from "./types";
import { createGround, createInstanced, createLiquidPlane, createSkyBody, createStarfield, randomRingPoint, terrainHeight } from "./common";

/** Amplitud del relieve; la chatarra y los pararrayos la usan para apoyarse en el suelo. */
const RELIEF = 0.5;
/** Tiempo que un relámpago permanece visible, en segundos. */
const BOLT_DURATION = 0.18;

/** Fulgora: isla desértica violeta en un mar de aceite, sembrada de chatarra y ruinas bajo tormentas eléctricas. */
export function createFulgora(): World {
  const group = new THREE.Group();
  const sky = new THREE.Color(0x1a0d2c);

  group.add(createGround({ colors: [0x3e3048, 0x6a5560], amplitude: RELIEF }));
  group.add(
    createLiquidPlane(-0.35, new THREE.MeshStandardMaterial({ color: 0x0b0712, roughness: 0.15, metalness: 0.85 })),
  );
  group.add(createScrap(160));
  group.add(createRuins(22));
  const rodTips = createLightningRods(group, 4);

  group.add(createStarfield(2500, 0xd8c8ff));
  group.add(createSkyBody(9, 0x9a8aa8, [120, 110, -240]));
  group.add(createSkyBody(5, 0xc0a0a0, [-180, 80, -150]));

  const ambient = new THREE.HemisphereLight(0x8a6aba, 0x201430, 1.1);
  group.add(ambient);
  const moonLight = new THREE.DirectionalLight(0xc8b0ff, 1.4);
  moonLight.position.set(120, 110, -240);
  group.add(moonLight);

  const bolt = createBolt();
  group.add(bolt.line);
  const flash = new THREE.PointLight(0xd8c8ff, 0, 400, 0);
  group.add(flash);

  let time = 0;
  let nextStrike = 1.5;
  let boltLeft = 0;
  return {
    group,
    background: sky,
    fog: new THREE.Fog(0x24143a, 15, 160),
    update(dt) {
      time += dt;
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
      ambient.intensity = 1.1 + k * 1.4;
    },
  };
}

/** Montones de chatarra: cajas y bidones metálicos amontonados en grupos, con tonos óxido y acero. */
function createScrap(count: number): THREE.Group {
  const piles = Array.from({ length: 18 }, () => randomRingPoint(7, 22, RELIEF));
  const palette = [0x6a4a3a, 0x8a6a4a, 0x5a5a66, 0x7a7a88, 0x4a3a44];
  const place = (d: THREE.Object3D) => {
    const pile = piles[Math.floor(Math.random() * piles.length)];
    const s = 0.2 + Math.random() * 0.6;
    d.position.set(pile.x + (Math.random() - 0.5) * 3, pile.y + Math.random() * 0.6, pile.z + (Math.random() - 0.5) * 3);
    d.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    d.scale.set(s * (0.5 + Math.random()), s, s * (0.5 + Math.random() * 2));
    return palette[Math.floor(Math.random() * palette.length)];
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.7, flatShading: true });
  const boxes = createInstanced(new THREE.BoxGeometry(1, 1, 1), material, count, place);
  const drums = createInstanced(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), material, Math.floor(count / 3), place);
  return new THREE.Group().add(boxes, drums);
}

/** Ruinas de torres de una civilización desaparecida, algunas inclinadas, en el horizonte. */
function createRuins(count: number): THREE.InstancedMesh {
  return createInstanced(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x2a2232, roughness: 0.9, flatShading: true }),
    count,
    (d) => {
      const p = randomRingPoint(45, 120);
      const h = 12 + Math.random() * 35;
      const w = 3 + Math.random() * 6;
      d.position.set(p.x, p.y + h / 2 - 2, p.z);
      d.scale.set(w, h, w * (0.6 + Math.random() * 0.8));
      d.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI, (Math.random() - 0.5) * 0.25);
    },
  );
}

/** Pararrayos con punta luminosa; devuelve la posición de cada punta para dirigir rayos hacia ellas. */
function createLightningRods(group: THREE.Group, count: number): THREE.Vector3[] {
  const tips: THREE.Vector3[] = [];
  const pole = new THREE.MeshStandardMaterial({ color: 0x8a8a9a, metalness: 0.8, roughness: 0.3 });
  const tip = new THREE.MeshBasicMaterial({ color: 0xcab8ff });
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.4;
    const dist = 9 + Math.random() * 5;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const p = new THREE.Vector3(x, terrainHeight(x, z, RELIEF), z);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 5, 6), pole);
    rod.position.set(p.x, p.y + 2.5, p.z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), tip);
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
