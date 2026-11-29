import * as THREE from "three";
import type { ControllerState } from "./controllers";
import type { Teleport } from "./teleport";

/** Ángulo de cada giro. */
const SNAP_ANGLE = THREE.MathUtils.degToRad(30);
/** Inclinación lateral del stick que dispara el giro, y por debajo de la que se rearma. */
const TRIGGER = 0.7;
const REARM = 0.3;

/**
 * Giro por pasos con el stick derecho: cada empuje lateral gira 30° al jugador alrededor de su cabeza.
 * Por pasos y no continuo porque el giro suave es la causa más común de mareo en VR.
 */
export class SnapTurn {
  private armed = true;
  private readonly head = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();

  /**
   * @param player rig del jugador (hijo directo de la escena).
   * @param teleport para no girar mientras se apunta un salto con el mismo stick.
   */
  constructor(
    private readonly player: THREE.Object3D,
    private readonly camera: THREE.Camera,
    private readonly states: ControllerState[],
    private readonly teleport: Teleport,
  ) {}

  /** Lee el stick derecho y aplica un giro en el flanco de subida. */
  update(): void {
    const state = this.states.find((s) => s.source?.handedness === "right");
    const axes = state?.source?.gamepad?.axes;
    if (!state || !axes) return;
    // xr-standard: ejes 2/3 = stick (x, y).
    const x = axes[2] ?? 0;
    const y = axes[3] ?? 0;
    if (Math.abs(x) < REARM) this.armed = true;
    // Un empuje en diagonal hacia delante es un teletransporte, no un giro.
    if (!this.armed || Math.abs(x) < TRIGGER || Math.abs(y) > Math.abs(x) || this.teleport.isAiming(state)) return;
    this.armed = false;
    // Stick a la derecha = girar a la derecha = ángulo negativo alrededor de +Y.
    this.turn(x > 0 ? -SNAP_ANGLE : SNAP_ANGLE);
  }

  /** Gira el rig alrededor de la cabeza para que el jugador no se desplace al girar. */
  turn(angle: number): void {
    this.camera.getWorldPosition(this.head);
    this.offset.subVectors(this.player.position, this.head).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
    this.player.position.copy(this.head).add(this.offset);
    this.player.rotateY(angle);
  }
}
