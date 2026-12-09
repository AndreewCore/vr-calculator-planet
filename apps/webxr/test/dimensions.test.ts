import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DimensionSet } from "../src/dimensions/DimensionSet";
import { DimensionMirror } from "../src/dimensions/DimensionMirror";
import { LaserTracer, type TargetProvider } from "../src/dimensions/LaserTracer";
import type { Dimension } from "../src/dimensions/Dimension";
import { ItemManager } from "../src/objects/ItemManager";
import { Room } from "../src/scene/Room";
import { FRAME_DEPTH } from "../src/scene/models/mirrorParts";

const SIZE = { width: 2.4, height: 2.2, bottom: 0.1 };
const { minZ, maxZ } = Room.DEFAULT_BOUNDS;
const BACK_GLASS_Z = minZ + FRAME_DEPTH;
const FRONT_GLASS_Z = maxZ - FRAME_DEPTH;

/** Misma disposición que la demo, pero con el espejo interior centrado para que las cuentas sean simples. */
function setup() {
  const dimensions = new DimensionSet();
  const [d0, d1, d2] = dimensions.all;
  const back = new DimensionMirror({ home: d0, target: d1, size: SIZE }).placeAt(0, BACK_GLASS_Z, 0, 0);
  const front = new DimensionMirror({ home: d1, target: d2, size: SIZE }).placeAt(0, FRONT_GLASS_Z, 0, 0);
  const boxes = new Map<Dimension, THREE.Mesh[]>();
  const targets: TargetProvider = { targetsIn: (dimension) => boxes.get(dimension) ?? [] };
  /** Caja de 20 cm en una dimensión. */
  const box = (dimension: Dimension, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2));
    mesh.position.set(x, y, z);
    mesh.updateMatrixWorld(true);
    boxes.set(dimension, [...(boxes.get(dimension) ?? []), mesh]);
    return mesh;
  };
  const tracer = new LaserTracer(dimensions, [back, front], targets, 30);
  return { dimensions, d0, d1, d2, back, front, box, tracer };
}

/** Rayo desde el centro de la habitación hacia el espejo del fondo. */
const towardBack = () => new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));

describe("LaserTracer", () => {
  it("el tramo directo atraviesa los objetos de la dimensión espejo", () => {
    const { d1, back, box, tracer } = setup();
    const ghost = box(d1, 0, 1, -2);
    const { hit, points } = tracer.trace(towardBack());
    // Lo alcanza, pero a la vuelta: tras rebotar en el espejo (origen, rebote, impacto).
    expect(hit?.object).toBe(ghost);
    expect(hit?.dimension).toBe(d1);
    expect(hit?.path).toEqual([back]);
    expect(points).toHaveLength(3);
  });

  it("tras un rebote ignora los objetos de la dimensión del jugador", () => {
    const { d0, d1, box, tracer } = setup();
    box(d0, 0, 1, 1.5);
    const ghost = box(d1, 0, 1, 2.5);
    expect(tracer.trace(towardBack()).hit?.object).toBe(ghost);
  });

  it("dos rebotes llegan a la dimensión 2 a través del espejo de la dimensión 1", () => {
    const { d2, back, front, box, tracer } = setup();
    const deep = box(d2, 0, 1, -1);
    const { hit } = tracer.trace(towardBack());
    expect(hit?.object).toBe(deep);
    expect(hit?.dimension).toBe(d2);
    expect(hit?.path).toEqual([back, front]);
  });

  it("la pose aparente cae sobre el rayo desplegado, detrás del cristal", () => {
    const { d2, box, tracer } = setup();
    box(d2, 0, 1, -1);
    const ray = towardBack();
    const { hit, points } = tracer.trace(ray);
    const length = points.slice(1).reduce((sum, p, i) => sum + p.distanceTo(points[i]), 0);
    const marker = new THREE.Object3D();
    marker.position.copy(hit!.point);
    LaserTracer.applyApparentPose(marker, hit!.path);
    expect(marker.position.distanceTo(ray.at(length, new THREE.Vector3()))).toBeLessThan(1e-6);
    expect(marker.position.z).toBeLessThan(BACK_GLASS_Z);
  });
});

describe("ItemManager", () => {
  it("una figura lanzada contra el cristal pasa a la siguiente dimensión y sigue volando dentro", () => {
    const { dimensions, d1, back, front } = setup();
    const spec = { name: "cubo", geometry: () => new THREE.BoxGeometry(0.2, 0.2, 0.2), color: 0xffffff, dimension: 0, spawn: [0, -3] as [number, number], yaw: 0 };
    const items = new ItemManager(new THREE.Scene(), dimensions, Room.DEFAULT_BOUNDS, [spec]);
    items.setMirrors([back, front]);
    const [item] = items.items;
    item.launch(new THREE.Vector3(0, 3, -5));
    for (let i = 0; i < 60 && item.dimension !== d1; i++) items.update(1 / 72);

    expect(item.dimension).toBe(d1);
    // Ahora se aleja del cristal hacia la habitación, delante de él.
    expect(item.velocity.z).toBeGreaterThan(0);
    expect(back.plane().distanceToPoint(item.position)).toBeGreaterThanOrEqual(item.radius - 1e-6);
  });

  it("reiniciar devuelve la figura a su dimensión de origen", () => {
    const { dimensions, d0, d1 } = setup();
    const items = new ItemManager(new THREE.Scene(), dimensions, Room.DEFAULT_BOUNDS);
    const [item] = items.items;
    item.moveTo(d1);
    items.reset();
    expect(item.dimension).toBe(d0);
    expect(item.mesh.layers.isEnabled(d0.layer)).toBe(true);
  });
});
