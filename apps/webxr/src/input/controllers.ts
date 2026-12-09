import * as THREE from "three";
import { XRControllerModelFactory, type XRControllerModel } from "three/examples/jsm/webxr/XRControllerModelFactory.js";
import type { LaserTracer } from "../dimensions/LaserTracer";
import type { ItemManager } from "../objects/ItemManager";
import { RayLine } from "./RayLine";

/** Índice del botón A (mando derecho) / X (izquierdo) en el layout "xr-standard" de WebXR. */
const RESET_BUTTON = 4;

export interface ControllerState {
  controller: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  model: XRControllerModel;
  /** Rayo dibujado (con sus rebotes); el teletransporte lo oculta con `visible` mientras apunta. */
  ray: THREE.Line;
  rayLine: RayLine;
  source: XRInputSource | null;
  /** Estado previo del botón A/X, para disparar solo en el flanco de bajada. */
  prevReset: boolean;
}

/**
 * Gestiona ambos controles: el gatillo agarra figuras (de cerca, con el rayo o sacándolas de otra
 * dimensión con el rayo rebotado) y A/X reinicia la habitación.
 */
export class ControllerInput {
  readonly states: ControllerState[] = [];
  private readonly raycaster = new THREE.Raycaster();

  /**
   * Crea los dos controles con su modelo 3D y su rayo.
   * @param parent rig del jugador: los mandos deben moverse con él al teletransportarse.
   * @param tracer traza el rayo a través de los espejos y las dimensiones.
   * @param onReset se llama al pulsar A o X.
   */
  constructor(
    renderer: THREE.WebGLRenderer,
    parent: THREE.Object3D,
    private readonly items: ItemManager,
    private readonly tracer: LaserTracer,
    private readonly onReset: () => void,
  ) {
    const modelFactory = new XRControllerModelFactory();
    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      // En el rig y no en el mando: tras rebotar, los tramos ya no siguen la orientación del mando.
      const rayLine = new RayLine();
      const ray = rayLine.line;
      parent.add(controller, ray);

      const grip = renderer.xr.getControllerGrip(i);
      const model = modelFactory.createControllerModel(grip);
      grip.add(model);
      parent.add(grip);

      const state: ControllerState = { controller, grip, model, ray, rayLine, source: null, prevReset: false };
      controller.addEventListener("connected", (e) => (state.source = e.data));
      controller.addEventListener("disconnected", () => {
        this.items.release(grip);
        state.source = null;
      });
      // selectstart (y no select) para que el gatillo responda al apretar, no al soltar.
      controller.addEventListener("selectstart", () => this.trigger(state));
      controller.addEventListener("selectend", () => this.items.release(grip));
      this.states.push(state);
    }
  }

  /** Actualiza los rayos y lee el botón de reinicio cada frame. */
  update(): void {
    for (const state of this.states) {
      // Con el rayo oculto (apuntando el teletransporte) tampoco se resalta nada.
      // Sin tracking el mando está oculto, y su rayo apuntaría desde una pose vieja.
      if (!state.ray.visible || !state.controller.visible) {
        state.rayLine.clear();
      } else {
        state.rayLine.setPoints(this.trace(state.controller).points);
      }
      this.pollResetButton(state);
    }
  }

  /** Gatillo: agarrar de cerca tiene prioridad; si no, actúa sobre lo que apunte el rayo. */
  private trigger(state: ControllerState): void {
    if (this.items.grabNear(state.grip)) return;
    const { hit } = this.trace(state.controller);
    if (hit) this.items.grabHit(hit, state.grip);
  }

  /** Avisa del reinicio en el flanco de bajada de A/X, para no repetirlo mientras se mantiene pulsado. */
  private pollResetButton(state: ControllerState): void {
    const pressed = state.source?.gamepad?.buttons[RESET_BUTTON]?.pressed ?? false;
    if (pressed && !state.prevReset) this.onReset();
    state.prevReset = pressed;
  }

  /** Lanza el rayo desde el mando a través de los espejos hasta la primera figura de la dimensión que alcance. */
  private trace(controller: THREE.XRTargetRaySpace) {
    this.raycaster.setFromXRController(controller);
    return this.tracer.trace(this.raycaster.ray);
  }
}
