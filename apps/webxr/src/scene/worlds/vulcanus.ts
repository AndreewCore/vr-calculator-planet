import * as THREE from "three";
import type { World } from "./types";
import { createFallingParticles, createGround, createInstanced, createSkyBody, randomRingPoint, surfaceY } from "./common";

/** Amplitud del relieve; las grietas y lagunas la usan para apoyarse sobre el basalto. */
const RELIEF = 1.1;

/** Vulcanus: basalto negro surcado por grietas de lava, volcanes humeantes y un sol abrasador. */
export function createVulcanus(): World {
  const group = new THREE.Group();
  const sky = new THREE.Color(0x3a1206);

  group.add(createGround({ colors: [0x15110f, 0x2e2420], amplitude: RELIEF }));

  const lava = new THREE.MeshStandardMaterial({ color: 0x401000, emissive: 0xff4a00, emissiveIntensity: 1.6, roughness: 0.6 });
  group.add(createLavaCracks(lava, 45));
  group.add(createLavaPools(lava, 7));
  group.add(createVolcanoes(6));

  const ash = createFallingParticles({ count: 900, color: 0x8a6a5a, size: 0.05, speed: 0.6, halfSize: 18, height: 14, opacity: 0.7 });
  group.add(ash.points);
  const embers = createFallingParticles({ count: 250, color: 0xff8a2a, size: 0.06, speed: -0.9, halfSize: 14, height: 10 });
  group.add(embers.points);

  group.add(createSkyBody(38, 0xffb04a, [-110, 70, -280], true));
  group.add(new THREE.HemisphereLight(0xff8a4a, 0x2a0a04, 0.9));
  const sun = new THREE.DirectionalLight(0xffa060, 2.6);
  sun.position.set(-110, 70, -280);
  group.add(sun);
  // Luz rasante roja desde abajo: imita el resplandor de la lava sobre la calculadora.
  const glow = new THREE.PointLight(0xff4a10, 4, 14);
  glow.position.set(2, 0.3, -3);
  group.add(glow);

  let time = 0;
  return {
    group,
    background: sky,
    fog: new THREE.Fog(0x4a1a0a, 20, 220),
    update(dt) {
      time += dt;
      const pulse = 1.4 + Math.sin(time * 1.7) * 0.35 + Math.sin(time * 4.3) * 0.15;
      lava.emissiveIntensity = pulse;
      glow.intensity = 3 + pulse;
      ash.update(dt, time);
      embers.update(dt, time);
    },
  };
}

/** Grietas de lava: prismas finos y largos semienterrados en el basalto. */
function createLavaCracks(material: THREE.Material, count: number): THREE.InstancedMesh {
  return createInstanced(new THREE.BoxGeometry(1, 0.12, 1), material, count, (d) => {
    const p = randomRingPoint(6, 46, RELIEF);
    d.position.set(p.x, p.y + 0.01, p.z);
    d.rotation.y = Math.random() * Math.PI;
    d.scale.set(0.15 + Math.random() * 0.35, 1, 3 + Math.random() * 9);
  });
}

/** Lagunas de lava abiertas. */
function createLavaPools(material: THREE.Material, count: number): THREE.InstancedMesh {
  return createInstanced(new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), material, count, (d) => {
    const p = randomRingPoint(12, 42, RELIEF);
    d.position.set(p.x, p.y + 0.06, p.z);
    d.scale.set(2 + Math.random() * 3, 1, 1.5 + Math.random() * 3);
  });
}

/** Volcanes lejanos con el cráter incandescente. */
function createVolcanoes(count: number): THREE.Group {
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
  const cones = createInstanced(
    // Cono truncado: la cima abierta deja sitio al cráter.
    new THREE.CylinderGeometry(4, 28, 36, 9, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x1e1714, roughness: 1, flatShading: true }),
    count,
    (d, i) => place(d, i, 16),
  );
  const craters = createInstanced(
    new THREE.CircleGeometry(4, 9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff6a1a, fog: false }),
    count,
    (d, i) => place(d, i, 33.8),
  );
  return new THREE.Group().add(cones, craters);
}
