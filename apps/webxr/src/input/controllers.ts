import * as THREE from "three";
import { XRControllerModelFactory, type XRControllerModel } from "three/examples/jsm/webxr/XRControllerModelFactory.js";
import type { PipesBoard } from "../scene/pipesBoard";
import type { ActionButton } from "../scene/worlds/types";
import type { Grabbables } from "./grabbables";

const RAY_LENGTH = 5;

/**
 * Índices de los botones de acción en el layout "xr-standard" de WebXR:
 * 4 = A (derecho) / X (izquierdo), 5 = B (derecho) / Y (izquierdo).
 */
export const ACTION_BUTTONS: Record<XRHandedness, [ActionButton, ActionButton] | null> = {
  right: ["A", "B"],
  left: ["X", "Y"],
  none: null,
};

export interface ControllerState {
  controller: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  model: XRControllerModel;
  ray: THREE.Line;
  source: XRInputSource | null;
  /** Estado previo de los botones 4 y 5, para disparar solo en el flanco de bajada. */
  prev: [boolean, boolean];
}

/**
 * Gestiona ambos controles: el gatillo agarra objetos (de cerca o con el rayo) o gira tiles del puzzle,
 * y los botones A/B/X/Y viajan de planeta.
 */
export class ControllerInput {
  readonly states: ControllerState[] = [];
  private readonly raycaster = new THREE.Raycaster();

  /**
   * Crea los dos controles con su modelo 3D y su rayo.
   * @param parent rig del jugador: los mandos deben moverse con él al teletransportarse.
   * @param onActionButton se llama al pulsar A, B, X o Y.
   */
  constructor(
    renderer: THREE.WebGLRenderer,
    parent: THREE.Object3D,
    private readonly board: PipesBoard,
    private readonly grabbables: Grabbables,
    private readonly onActionButton: (button: ActionButton) => void,
  ) {
    const modelFactory = new XRControllerModelFactory();
    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      const ray = createRay();
      controller.add(ray);
      parent.add(controller);

      const grip = renderer.xr.getControllerGrip(i);
      const model = modelFactory.createControllerModel(grip);
      grip.add(model);
      parent.add(grip);

      const state: ControllerState = { controller, grip, model, ray, source: null, prev: [false, false] };
      controller.addEventListener("connected", (e) => (state.source = e.data));
      controller.addEventListener("disconnected", () => {
        this.grabbables.release(grip);
        state.source = null;
      });
      // selectstart (y no select) para que el gatillo responda al apretar, no al soltar.
      controller.addEventListener("selectstart", () => this.trigger(state));
      controller.addEventListener("selectend", () => this.grabbables.release(grip));
      this.states.push(state);
    }
  }

  /** Actualiza rayos/hover y lee los botones de acción cada frame. */
  update(): void {
    let hovered: THREE.Mesh | null = null;
    for (const state of this.states) {
      // Con el rayo oculto (apuntando el teletransporte) tampoco se resalta nada.
      const hit = state.ray.visible ? this.intersect(state.controller) : null;
      if (hit && !this.grabbables.owns(hit.object)) hovered = hit.object as THREE.Mesh;
      state.ray.scale.z = hit ? hit.distance : RAY_LENGTH;
      this.pollActionButtons(state);
    }
    this.board.setHovered(hovered);
  }

  /** Gatillo: agarrar de cerca tiene prioridad; si no, actúa sobre lo que apunte el rayo. */
  private trigger(state: ControllerState): void {
    if (this.grabbables.grabNear(state.grip)) return;
    const hit = this.intersect(state.controller);
    if (!hit) return;
    if (this.grabbables.owns(hit.object)) this.grabbables.grabMesh(hit.object, state.grip);
    else this.board.activate(hit.object as THREE.Mesh);
  }

  /** Detecta pulsaciones nuevas de los botones de acción y avisa del botón pulsado. */
  private pollActionButtons(state: ControllerState): void {
    const gamepad = state.source?.gamepad;
    const mapping = state.source ? ACTION_BUTTONS[state.source.handedness] : null;
    if (!gamepad || !mapping) return;
    for (let i = 0; i < 2; i++) {
      const pressed = gamepad.buttons[4 + i]?.pressed ?? false;
      if (pressed && !state.prev[i]) this.onActionButton(mapping[i]);
      state.prev[i] = pressed;
    }
  }

  /** Lanza un rayo desde el control y devuelve el primer objetivo (tile, botón u objeto) impactado. */
  private intersect(controller: THREE.XRTargetRaySpace): THREE.Intersection | null {
    this.raycaster.setFromXRController(controller);
    this.raycaster.far = RAY_LENGTH;
    const [hit] = this.raycaster.intersectObjects([...this.board.targets, ...this.grabbables.meshes], false);
    return hit ?? null;
  }
}

/** Línea de 1 m apuntando hacia -z; se escala en z para ajustarla a la distancia del impacto. */
function createRay(): THREE.Line {
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x9fd4ff }));
  line.scale.z = RAY_LENGTH;
  return line;
}
