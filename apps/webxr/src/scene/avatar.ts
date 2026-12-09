import * as THREE from "three";
import { assembleCharacter, DIMENSIONS, type PartId, type Side } from "./models/characterParts";

/**
 * Capa exclusiva del avatar. En VR la cámara del jugador la desactiva (verse el cuerpo por dentro
 * tapa la vista) y solo la ve la cámara del espejo; en escritorio se ve directamente.
 */
export const AVATAR_LAYER = 5;

/** Pose de un mando en el mundo. */
export interface HandPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

const D = DIMENSIONS;
const ANKLE_HEIGHT = 0.07;
/** El grip de WebXR está en el centro de la palma; la muñeca queda unos cm por detrás. */
const WRIST_FROM_GRIP = new THREE.Vector3(0, 0, 0.06);
/**
 * Lleva los ejes de la mano (dedos a -Y, pulgar a +Z) a los del grip (morro del mando a -Z,
 * pulgar arriba a +Y). Vale para ambas manos porque el +X del grip apunta a la derecha en las dos.
 */
const HAND_IN_GRIP = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)),
);
/** La cámara mira a -Z y el personaje a +Z. */
const FACE_FORWARD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** Rapidez con la que el torso alcanza la orientación de la cabeza (1/s). */
const BODY_FOLLOW = 4;

// Temporales reutilizados para no crear objetos en cada frame.
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Personaje poligonal que hace de cuerpo del jugador: en VR copia cabeza y mandos, en escritorio posa quieto. */
export class Avatar {
  readonly root: THREE.Group;
  private readonly parts: Record<PartId, THREE.Object3D>;
  private bodyYaw = 0;
  private time = 0;

  /** Monta el personaje y lo mueve a la capa del avatar. */
  constructor() {
    const { root, parts } = assembleCharacter();
    this.root = root;
    this.parts = parts;
    root.traverse((o) => o.layers.set(AVATAR_LAYER));
  }

  /**
   * Pose de reposo con respiración, para verlo sin visor.
   * @param position punto del suelo donde se queda de pie.
   * @param yaw hacia dónde mira (0 = +Z).
   */
  idle(dt: number, position: THREE.Vector3, yaw: number): void {
    this.time += dt;
    const p = this.parts;
    const breath = Math.sin(this.time * 1.6);
    this.root.position.copy(position);
    this.root.rotation.set(0, yaw, 0);
    this.bodyYaw = yaw;
    p.lowerTorso.position.y = D.hipHeight;
    p.upperTorso.rotation.set(0.02 * breath, 0, 0);
    p.head.rotation.set(0.05, Math.sin(this.time * 0.4) * 0.25, 0);
    for (const [k, s] of [["L", 1], ["R", -1]] as const) {
      p[`upperArm${k}`].rotation.set(0, 0, s * (0.1 + 0.015 * breath));
      p[`forearm${k}`].rotation.set(-0.2, 0, 0);
      p[`hand${k}`].rotation.set(0, 0, 0);
      p[`thigh${k}`].rotation.set(0, 0, 0);
      p[`shin${k}`].rotation.set(0, 0, 0);
      p[`foot${k}`].rotation.set(0, 0, 0);
    }
  }

  /**
   * Coloca el cuerpo bajo la cabeza del visor, con las manos en los mandos y los pies en el suelo.
   * @param head cámara del jugador (ya actualizada por WebXR).
   * @param hands pose de cada mando visible; una mano sin mando cuelga en reposo.
   * @param floorY altura del suelo del rig del jugador.
   */
  track(dt: number, head: THREE.Object3D, hands: Partial<Record<Side, HandPose>>, floorY = 0): void {
    const p = this.parts;
    const headPos = head.getWorldPosition(new THREE.Vector3());
    const headQ = head.getWorldQuaternion(new THREE.Quaternion()).multiply(FACE_FORWARD);

    // El torso sigue el giro de la cabeza con retraso, como cuando miras a un lado sin girar el cuerpo.
    const forward = _v1.set(0, 0, 1).applyQuaternion(headQ);
    const headYaw = Math.atan2(forward.x, forward.z);
    const diff = Math.atan2(Math.sin(headYaw - this.bodyYaw), Math.cos(headYaw - this.bodyYaw));
    this.bodyYaw += diff * (1 - Math.exp(-dt * BODY_FOLLOW));
    const bodyQ = _q1.setFromAxisAngle(_v2.set(0, 1, 0), this.bodyYaw);

    // De los ojos hacia abajo: cuello → cintura → pelvis, con el torso erguido.
    const neck = _v2.copy(D.eye).applyQuaternion(headQ).negate().add(headPos);
    const pelvisY = neck.y - D.upperTorsoHeight - D.lowerTorsoTop;
    this.root.position.set(neck.x, floorY, neck.z);
    this.root.quaternion.copy(bodyQ);
    p.lowerTorso.position.set(0, pelvisY - floorY, 0);
    p.upperTorso.quaternion.identity();
    p.head.quaternion.copy(bodyQ).invert().multiply(headQ);
    this.root.updateMatrixWorld(true);

    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    for (const [k, side, s] of [["L", "left", 1], ["R", "right", -1]] as const) {
      const out = new THREE.Vector3(s, 0, 0).applyQuaternion(bodyQ);

      // Piernas: el tobillo cae en vertical bajo la cadera; al agacharse, las rodillas salen hacia delante.
      const hip = p[`thigh${k}`].getWorldPosition(new THREE.Vector3());
      const ankle = new THREE.Vector3(hip.x, floorY + ANKLE_HEIGHT, hip.z);
      solveTwoBone(p[`thigh${k}`], p[`shin${k}`], hip, ankle, fwd, D.thigh, D.shin, false);
      setWorldQuaternion(p[`foot${k}`], bodyQ);

      // Brazos: el codo tiende hacia abajo, afuera y atrás.
      const shoulder = p[`upperArm${k}`].getWorldPosition(new THREE.Vector3());
      const pose = hands[side];
      const pole = new THREE.Vector3(0, -1, 0).addScaledVector(out, 0.7).addScaledVector(fwd, -0.4);
      if (pose) {
        const wrist = _v3.copy(WRIST_FROM_GRIP).applyQuaternion(pose.quaternion).add(pose.position);
        solveTwoBone(p[`upperArm${k}`], p[`forearm${k}`], shoulder, wrist, pole, D.upperArm, D.forearm, true);
        setWorldQuaternion(p[`hand${k}`], _q2.copy(pose.quaternion).multiply(HAND_IN_GRIP));
      } else {
        const rest = _v3.copy(shoulder).addScaledVector(out, 0.08).addScaledVector(fwd, 0.08);
        rest.y -= D.upperArm + D.forearm - 0.03;
        solveTwoBone(p[`upperArm${k}`], p[`forearm${k}`], shoulder, rest, pole, D.upperArm, D.forearm, true);
        setWorldQuaternion(p[`hand${k}`], bodyQ);
      }
    }
  }
}

/** Fija la orientación en mundo de un hueso convirtiéndola al espacio de su padre. */
function setWorldQuaternion(bone: THREE.Object3D, world: THREE.Quaternion): void {
  const parentQ = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

/**
 * Orienta un hueso que cuelga hacia -Y para que vaya de `from` a `to`.
 * @param front dirección hacia la que debe mirar el +Z local del hueso.
 */
function aimBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, front: THREE.Vector3): void {
  const y = _v4.subVectors(from, to).normalize();
  const z = front.clone().addScaledVector(y, -front.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  _m.makeBasis(x, y, z);
  setWorldQuaternion(bone, new THREE.Quaternion().setFromRotationMatrix(_m));
}

/**
 * IK analítica de dos huesos (ley del coseno): coloca la articulación media en el plano
 * que forman raíz, objetivo y el vector polo. Si el objetivo no se alcanza, estira el miembro hacia él.
 * @param pole hacia dónde se dobla la articulación media (rodilla o codo).
 * @param frontIsBack el frente del hueso mira al lado contrario del polo (codos: se doblan hacia atrás).
 */
function solveTwoBone(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  root: THREE.Vector3,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  a: number,
  b: number,
  frontIsBack: boolean,
): void {
  const dir = new THREE.Vector3().subVectors(target, root);
  const dist = THREE.MathUtils.clamp(dir.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  dir.normalize();
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir));
  // Polo paralelo al miembro: cualquier perpendicular sirve para no dividir entre cero.
  if (bend.lengthSq() < 1e-6) bend.set(0, 0, 1).addScaledVector(dir, -dir.z);
  bend.normalize();
  const along = (a * a - b * b + dist * dist) / (2 * dist);
  const elbow = root.clone().addScaledVector(dir, along).addScaledVector(bend, Math.sqrt(Math.max(a * a - along * along, 0)));
  const end = root.clone().addScaledVector(dir, dist);
  const front = frontIsBack ? bend.clone().negate() : bend;
  aimBone(upper, root, elbow, front);
  aimBone(lower, elbow, end, front);
}
