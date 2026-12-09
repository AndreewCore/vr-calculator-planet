import * as THREE from "three";

/** Definición de una figura de la demo. */
export interface ShapeSpec {
  name: string;
  geometry: () => THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
  /** Profundidad de la dimensión en la que empieza. */
  dimension: number;
  /** Punto del suelo (x, z) donde aparece. */
  spawn: [x: number, z: number];
  yaw: number;
}

/**
 * Figuras de cada dimensión. Las de la dimensión 0 rodean el punto de partida; las de la 1 están entre el
 * jugador y el espejo del fondo, para que se vean grandes en él; las de la 2, delante del espejo de la
 * dimensión 1 (pared de enfrente), que es por donde se ven, y más grandes porque se ven a unos 14 m.
 */
export const SHAPES: ShapeSpec[] = [
  { name: "cubo", geometry: () => new THREE.BoxGeometry(0.22, 0.22, 0.22), color: 0xe0563b, dimension: 0, spawn: [-0.7, -0.4], yaw: 0.6 },
  { name: "esfera", geometry: () => new THREE.SphereGeometry(0.11, 32, 16), color: 0x3b82e0, dimension: 0, spawn: [0.7, -0.3], yaw: 0 },
  { name: "cilindro", geometry: () => new THREE.CylinderGeometry(0.08, 0.08, 0.26, 32), color: 0x3fb56b, dimension: 0, spawn: [-1.0, 0.5], yaw: 0 },
  { name: "cono", geometry: () => new THREE.ConeGeometry(0.11, 0.26, 32), color: 0xe0b83b, dimension: 0, spawn: [1.0, 0.5], yaw: 0 },
  { name: "toro", geometry: () => new THREE.TorusGeometry(0.1, 0.04, 16, 48).rotateX(Math.PI / 2), color: 0xb05ce0, dimension: 1, spawn: [-1.2, -1.6], yaw: 0.4 },
  { name: "icosaedro", geometry: () => new THREE.IcosahedronGeometry(0.13), color: 0x2fd3c8, dimension: 1, spawn: [1.1, -2.0], yaw: 0.3 },
  { name: "octaedro", geometry: () => new THREE.OctahedronGeometry(0.13), color: 0xff7ac0, dimension: 1, spawn: [-0.3, -2.5], yaw: 0.8 },
  { name: "tetraedro", geometry: () => new THREE.TetrahedronGeometry(0.3), color: 0xf2f25a, dimension: 2, spawn: [0.4, 3.0], yaw: 1.2 },
  { name: "dodecaedro", geometry: () => new THREE.DodecahedronGeometry(0.25), color: 0xff9a3b, dimension: 2, spawn: [2.0, 3.1], yaw: 0.2 },
  { name: "capsula", geometry: () => new THREE.CapsuleGeometry(0.14, 0.28, 8, 24), color: 0xf4f4f4, dimension: 2, spawn: [1.2, 3.4], yaw: 0 },
];
