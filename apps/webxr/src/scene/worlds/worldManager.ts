import * as THREE from "three";
import { BUTTON_ORDER, PLANET_ORDER, type ActionButton, type PlanetId, type World } from "./types";
import { disposeObject } from "./common";
import { createNauvis } from "./nauvis";
import { createVulcanus } from "./vulcanus";
import { createFulgora } from "./fulgora";
import { createGleba } from "./gleba";
import { createAquilo } from "./aquilo";

const BUILDERS: Record<PlanetId, () => Promise<World>> = {
  nauvis: createNauvis,
  vulcanus: createVulcanus,
  fulgora: createFulgora,
  gleba: createGleba,
  aquilo: createAquilo,
};

/** Duración de cada mitad del fundido (a negro y de vuelta), en segundos. */
const FADE_TIME = 0.35;

export type ButtonMapping = Record<ActionButton, PlanetId>;

/**
 * Mantiene el planeta activo, gestiona el viaje con fundido a negro y el mapeo dinámico de botones.
 * Los mundos se cargan de forma asíncrona (HDRI, texturas, modelos) mientras la pantalla está en negro.
 */
export class WorldManager {
  private world: World | null = null;
  private currentId: PlanetId;
  private pending: PlanetId | null;
  /** true mientras se descargan los assets del planeta pendiente. */
  private loading = false;
  /** Opacidad del velo negro: sube hacia 1 al salir y baja a 0 al llegar. Arranca en negro. */
  private fade = 1;
  private readonly veil: THREE.Mesh;
  private readonly veilMaterial: THREE.MeshBasicMaterial;
  private readonly listeners: ((id: PlanetId, mapping: ButtonMapping) => void)[] = [];

  /** Cuelga el velo del fundido de la cámara y empieza a cargar el planeta inicial. */
  constructor(
    private readonly scene: THREE.Scene,
    camera: THREE.Camera,
    initial: PlanetId = "nauvis",
  ) {
    this.currentId = initial;
    this.pending = initial;

    this.veilMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 1,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    // Esfera pequeña alrededor de los ojos: funciona igual en escritorio y en ambos ojos del visor.
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), this.veilMaterial);
    this.veil.renderOrder = 10_000;
    camera.add(this.veil);
  }

  /** Planeta en el que está el jugador. */
  get current(): PlanetId {
    return this.currentId;
  }

  /** Botón → planeta destino: los 4 planetas distintos del actual, en el orden canónico. */
  mapping(): ButtonMapping {
    const destinations = PLANET_ORDER.filter((id) => id !== this.currentId);
    return Object.fromEntries(BUTTON_ORDER.map((button, i) => [button, destinations[i]])) as ButtonMapping;
  }

  /** Viaja al planeta asignado a un botón de acción. */
  travelWith(button: ActionButton): void {
    this.goTo(this.mapping()[button]);
  }

  /** Inicia el viaje a un planeta; se ignora si ya hay uno en curso o si ya estás allí. */
  goTo(id: PlanetId): void {
    if (this.pending || (id === this.currentId && this.world)) return;
    this.pending = id;
    this.veil.visible = true;
  }

  /** Registra un callback que se llama al llegar a un planeta (y una vez al registrarse). */
  onChange(listener: (id: PlanetId, mapping: ButtonMapping) => void): void {
    this.listeners.push(listener);
    listener(this.currentId, this.mapping());
  }

  /** Anima el fundido, carga y cambia de mundo en el punto negro y actualiza el mundo activo. */
  update(dt: number): void {
    const step = dt / FADE_TIME;
    if (this.pending) {
      this.fade = Math.min(1, this.fade + step);
      if (this.fade === 1 && !this.loading) void this.load(this.pending);
    } else if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - step);
      if (this.fade === 0) this.veil.visible = false;
    }
    this.veilMaterial.opacity = this.fade;
    this.world?.update(dt);
  }

  /** Descarga y construye el planeta; si falla, se queda en el actual y se levanta el velo igualmente. */
  private async load(id: PlanetId): Promise<void> {
    this.loading = true;
    try {
      this.swap(id, await BUILDERS[id]());
    } catch (err) {
      console.error(`No se pudo cargar ${id}`, err);
    } finally {
      this.pending = null;
      this.loading = false;
    }
  }

  /** Sustituye el mundo actual por el nuevo, liberando la memoria de GPU del anterior. */
  private swap(id: PlanetId, world: World): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      disposeObject(this.world.group);
      this.world.sky.texture.dispose();
    }
    this.currentId = id;
    this.world = world;
    this.scene.add(world.group);
    this.scene.background = this.scene.environment = world.sky.texture;
    this.scene.backgroundIntensity = world.skyIntensity ?? 1;
    this.scene.environmentIntensity = world.environmentIntensity ?? 1;
    this.scene.fog = world.fog;
    const mapping = this.mapping();
    for (const listener of this.listeners) listener(id, mapping);
  }
}
