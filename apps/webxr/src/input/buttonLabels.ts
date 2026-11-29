import * as THREE from "three";
import { ACTION_BUTTONS, type ControllerState } from "./controllers";
import { PLANETS, type ActionButton } from "../scene/worlds/types";
import type { ButtonMapping } from "../scene/worlds/worldManager";

/** Tamaño de la etiqueta en metros (ancho × alto); misma proporción que el canvas. */
const LABEL_SIZE = { width: 0.072, height: 0.018 };
const CANVAS_SIZE = { width: 512, height: 128 };
/**
 * Normal de la cara superior del mando en el espacio del grip: en los Touch de Quest la placa de
 * botones está inclinada ~37° hacia delante, así que "encima del botón" no es +Y puro.
 */
const FACE_NORMAL = new THREE.Vector3(0, 0.8, -0.6).normalize();
/** Altura de la etiqueta sobre su botón, a lo largo de FACE_NORMAL. */
const LIFT = 0.016;
/** cos(30°): el mando debe estar a menos de 30° del centro de la mirada. */
const GAZE_COS = Math.cos(THREE.MathUtils.degToRad(30));
/** La cara superior del mando debe mirar hacia la cabeza al menos esto (producto escalar). */
const FACING_MIN = 0.3;

/**
 * Centro de cada botón en el espacio del grip, medido en los modelos Meta Quest Touch Plus/Pro.
 * Solo se usa si el modelo 3D no expone los nodos (perfil genérico o carga fallida).
 * Índice 0 = A/X, 1 = B/Y; el izquierdo es el espejo en X del derecho.
 */
const FALLBACK_CENTERS: Record<"left" | "right", [THREE.Vector3Tuple, THREE.Vector3Tuple]> = {
  right: [[-0.0021, 0.0085, -0.0184], [-0.0127, 0.0009, -0.0285]],
  left: [[0.0021, 0.0085, -0.0184], [0.0127, 0.0009, -0.0286]],
};

/** Nombres de componente en los perfiles de WebXR Input Profiles. */
const COMPONENT_IDS: Record<ActionButton, string> = { A: "a-button", B: "b-button", X: "x-button", Y: "y-button" };

/** Subconjunto de MotionController que usamos; @types/three lo declara como `unknown`. */
interface MotionControllerLike {
  components: Record<string, { rootNodeName?: string }>;
}

interface Label {
  button: ActionButton;
  sprite: THREE.Sprite;
  leader: THREE.Line;
  canvas: HTMLCanvasElement;
  /** true si la etiqueta crece hacia la derecha de su botón (la insignia queda en el lado del botón). */
  extendsRight: boolean;
}

interface LabelSet {
  handedness: "left" | "right";
  labels: [Label, Label];
  anchored: boolean;
  opacity: number;
}

/** Etiquetas "Ir a <planeta>" sobre los botones A/B/X/Y, visibles solo cuando el usuario mira el mando. */
export class ButtonLabels {
  private readonly sets = new Map<ControllerState, LabelSet>();
  private mapping: ButtonMapping | null = null;
  private readonly head = new THREE.Vector3();
  private readonly gaze = new THREE.Vector3();
  private readonly gripPos = new THREE.Vector3();
  private readonly gripQuat = new THREE.Quaternion();
  private readonly normal = new THREE.Vector3();
  private readonly toHead = new THREE.Vector3();

  /** @param camera cámara del jugador, para saber hacia dónde mira. */
  constructor(
    private readonly camera: THREE.Camera,
    private readonly states: ControllerState[],
  ) {}

  /** Redibuja el texto de todas las etiquetas con los destinos del nuevo planeta. */
  refresh(mapping: ButtonMapping): void {
    this.mapping = mapping;
    for (const set of this.sets.values()) set.labels.forEach((label) => this.paint(label));
  }

  /** Crea las etiquetas cuando se conoce la mano de cada mando, las ancla al modelo y anima su opacidad. */
  update(dt: number): void {
    this.camera.getWorldPosition(this.head);
    this.camera.getWorldDirection(this.gaze);
    const t = 1 - Math.exp(-dt * 12);

    for (const state of this.states) {
      const handedness = state.source?.handedness;
      let set = this.sets.get(state);
      if (handedness !== "left" && handedness !== "right") {
        if (set) setVisible(set, false);
        continue;
      }
      // El índice de mando puede cambiar de mano al reconectar: se reconstruye si no coincide.
      if (!set || set.handedness !== handedness) {
        if (set) this.remove(state, set);
        set = this.create(state, handedness);
      }
      if (!set.anchored) this.tryAnchor(state, set);

      const target = this.isLookedAt(state) ? 1 : 0;
      set.opacity += (target - set.opacity) * t;
      for (const { sprite, leader } of set.labels) {
        (sprite.material as THREE.SpriteMaterial).opacity = set.opacity;
        (leader.material as THREE.LineBasicMaterial).opacity = set.opacity * 0.9;
      }
      setVisible(set, set.opacity > 0.01);
    }
  }

  /** El usuario "mira los botones" si el mando está cerca del centro de la vista y con su cara superior hacia él. */
  private isLookedAt(state: ControllerState): boolean {
    state.grip.getWorldPosition(this.gripPos);
    this.toHead.subVectors(this.head, this.gripPos).normalize();
    const inView = -this.toHead.dot(this.gaze) > GAZE_COS;
    this.normal.copy(FACE_NORMAL).applyQuaternion(state.grip.getWorldQuaternion(this.gripQuat));
    return inView && this.normal.dot(this.toHead) > FACING_MIN;
  }

  /** Crea las dos etiquetas de un mando, colocadas de momento en las posiciones de respaldo. */
  private create(state: ControllerState, handedness: "left" | "right"): LabelSet {
    const buttons = ACTION_BUTTONS[handedness]!;
    const labels = buttons.map((button, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = CANVAS_SIZE.width;
      canvas.height = CANVAS_SIZE.height;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(
        // Sin depthTest: el modelo del mando no debe tapar la etiqueta que está justo encima.
        new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, opacity: 0, fog: false }),
      );
      sprite.scale.set(LABEL_SIZE.width, LABEL_SIZE.height, 1);
      // A/X (exterior) se abre hacia fuera del mando y B/Y (interior) hacia dentro: los botones están
      // a ~1.6 cm y dos etiquetas centradas encima se taparían entre sí.
      const extendsRight = (handedness === "right") === (i === 0);
      // Anclaje en la esquina inferior del lado del botón, justo donde termina la línea guía.
      sprite.center.set(extendsRight ? 0 : 1, 0);
      sprite.renderOrder = 1001;

      const leader = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false }),
      );
      leader.renderOrder = 1000;
      state.grip.add(sprite, leader);

      const label: Label = { button, sprite, leader, canvas, extendsRight };
      placeLabel(label, new THREE.Vector3(...FALLBACK_CENTERS[handedness][i]));
      this.paint(label);
      return label;
    }) as [Label, Label];

    const set: LabelSet = { handedness, labels, anchored: false, opacity: 0 };
    setVisible(set, false);
    this.sets.set(state, set);
    return set;
  }

  /** Retira y libera las etiquetas de un mando. */
  private remove(state: ControllerState, set: LabelSet): void {
    for (const { sprite, leader } of set.labels) {
      state.grip.remove(sprite, leader);
      sprite.material.map?.dispose();
      sprite.material.dispose();
      leader.geometry.dispose();
      (leader.material as THREE.Material).dispose();
    }
    this.sets.delete(state);
  }

  /** Recoloca cada etiqueta sobre el centro real de su botón cuando el modelo 3D termina de cargar. */
  private tryAnchor(state: ControllerState, set: LabelSet): void {
    const controller = state.model.motionController as MotionControllerLike | null;
    // motionController existe antes de que llegue el glTF; sin hijos aún no hay nodos que buscar.
    if (!controller || state.model.children.length === 0) return;
    const box = new THREE.Box3();
    for (const label of set.labels) {
      const nodeName = controller.components[COMPONENT_IDS[label.button]]?.rootNodeName;
      const node = nodeName ? state.model.getObjectByName(nodeName) : undefined;
      if (!node) continue;
      // setFromObject no actualiza los ancestros: el glTF puede haber llegado después del último render.
      node.updateWorldMatrix(true, true);
      // Centro de la geometría, no el origen del nodo: en estos modelos el origen está desplazado ~1 cm.
      box.setFromObject(node);
      if (box.isEmpty()) continue;
      placeLabel(label, state.grip.worldToLocal(box.getCenter(new THREE.Vector3())));
    }
    // Se intenta solo una vez con el modelo cargado: si faltan nodos, se quedan las posiciones de respaldo.
    set.anchored = true;
  }

  /** Dibuja "Ir a <planeta>" con la letra del botón (en el lado del botón) y el color del planeta destino. */
  private paint(label: Label): void {
    if (!this.mapping) return;
    const planet = PLANETS[this.mapping[label.button]];
    const ctx = label.canvas.getContext("2d")!;
    const { width: w, height: h } = CANVAS_SIZE;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(10, 12, 20, 0.85)";
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 28);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = planet.accent;
    ctx.stroke();

    // Insignia con la letra del botón, como la serigrafía del mando, en el extremo unido a la línea guía.
    const badgeX = label.extendsRight ? 64 : w - 64;
    ctx.fillStyle = planet.accent;
    ctx.beginPath();
    ctx.arc(badgeX, h / 2, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0a0c14";
    ctx.font = "bold 52px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label.button, badgeX, h / 2 + 3);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 54px sans-serif";
    ctx.textAlign = label.extendsRight ? "left" : "right";
    ctx.fillText(`Ir a ${planet.name}`, label.extendsRight ? 120 : w - 120, h / 2 + 3);
    (label.sprite.material as THREE.SpriteMaterial).map!.needsUpdate = true;
  }
}

/** Sitúa la etiqueta sobre el centro de su botón (en espacio del grip) y tiende la línea guía entre ambos. */
function placeLabel(label: Label, buttonCenter: THREE.Vector3): void {
  const top = buttonCenter.clone().addScaledVector(FACE_NORMAL, LIFT);
  label.sprite.position.copy(top);
  const attr = label.leader.geometry.attributes.position as THREE.BufferAttribute;
  // La línea parte un poco por encima del botón para no hundirse en el plástico del modelo.
  const start = buttonCenter.clone().addScaledVector(FACE_NORMAL, 0.003);
  attr.setXYZ(0, start.x, start.y, start.z);
  attr.setXYZ(1, top.x, top.y, top.z);
  attr.needsUpdate = true;
  label.leader.geometry.computeBoundingSphere();
}

/** Muestra u oculta los sprites y líneas guía de un mando. */
function setVisible(set: LabelSet, visible: boolean): void {
  for (const { sprite, leader } of set.labels) sprite.visible = leader.visible = visible;
}
