import * as THREE from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Updatable } from "./core/Updatable";
import { DimensionSet } from "./dimensions/DimensionSet";
import { DimensionMirror } from "./dimensions/DimensionMirror";
import { LaserTracer } from "./dimensions/LaserTracer";
import { ControllerInput } from "./input/controllers";
import { PlayArea, Teleport } from "./input/teleport";
import { SnapTurn } from "./input/snapTurn";
import { ItemManager } from "./objects/ItemManager";
import { Avatar, AVATAR_LAYER, type HandPose } from "./scene/avatar";
import { FRAME_DEPTH } from "./scene/models/mirrorParts";
import type { Side } from "./scene/models/characterParts";
import { Room } from "./scene/Room";

/** Longitud total del rayo: llega a la dimensión 2 cruzando la habitación dos veces. */
const RAY_LENGTH = 20;
/** Cristal de los espejos de pared: más ancho que el de pie para que se vea el espejo anidado. */
const WALL_MIRROR = { width: 2.4, height: 2.2, bottom: 0.1 };
/** Desplazamiento lateral del espejo de la dimensión 1, para que el avatar reflejado no lo tape. */
const INNER_MIRROR_X = 1.2;
/** Distancia mínima del jugador a las paredes, para no meter la cabeza en ellas. */
const WALL_MARGIN = 0.3;

/**
 * Arranque de la demo (el equivalente a la escena de Unity con sus objetos raíz): crea el renderer, la
 * habitación, las dimensiones con sus espejos, las figuras, el jugador y la entrada, y lleva el bucle.
 */
export class App {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 100);
  /** Rig del jugador: teletransportarse es mover este grupo, y la cámara y los mandos lo siguen. */
  private readonly player = new THREE.Group();
  private readonly dimensions = new DimensionSet();
  private readonly room: Room;
  private readonly mirrors: DimensionMirror[];
  private readonly avatar = new Avatar();
  private readonly items: ItemManager;
  private readonly tracer: LaserTracer;
  private readonly controllers: ControllerInput;
  private readonly area: PlayArea;
  private readonly teleport: Teleport;
  private readonly snapTurn: SnapTurn;
  /** Lo que avanza cada frame tanto en VR como en escritorio. */
  private readonly updatables: Updatable[];
  private readonly avatarIdleSpot: THREE.Vector3;
  private readonly clock = new THREE.Clock();

  /** Construye la escena completa; no empieza a renderizar hasta `start()`. */
  constructor() {
    this.setupRenderer();
    this.player.add(this.camera);
    this.scene.add(this.player);
    // El jugador vive en la dimensión 0: su cámara ve la habitación y lo que hay en ella.
    this.camera.layers.enable(this.dimensions.origin.layer);
    this.camera.layers.enable(AVATAR_LAYER);
    // En escritorio se mira el espejo en diagonal, para que el avatar no tape el reflejo.
    this.camera.position.set(-0.5, 1.6, 1.6);

    this.room = new Room(this.renderer, this.scene);
    this.scene.add(this.room.group);
    this.mirrors = this.createMirrors();
    for (const mirror of this.mirrors) this.scene.add(mirror.group);

    this.scene.add(this.avatar.root);
    this.avatarIdleSpot = this.mirrors[0].standingSpot(1.4).add(new THREE.Vector3(0.9, 0, 0));

    this.items = new ItemManager(this.scene, this.dimensions, this.room.bounds);
    this.items.setMirrors(this.mirrors);
    this.tracer = new LaserTracer(this.dimensions, this.mirrors, this.items, RAY_LENGTH);
    this.controllers = new ControllerInput(this.renderer, this.player, this.items, this.tracer, () => this.items.reset());
    this.items.setHands(this.controllers.states.map((s) => s.grip));

    const { minX, maxX, minZ, maxZ } = this.room.bounds;
    this.area = new PlayArea({ minX: minX + WALL_MARGIN, maxX: maxX - WALL_MARGIN, minZ: minZ + WALL_MARGIN, maxZ: maxZ - WALL_MARGIN });
    this.teleport = new Teleport(this.scene, this.player, this.camera, this.controllers.states, this.area);
    this.snapTurn = new SnapTurn(this.player, this.camera, this.controllers.states, this.teleport);
    this.updatables = [this.controllers, this.items, ...this.mirrors];

    this.setupSessionEvents();
    this.setupDesktopFallback();
    window.addEventListener("resize", () => this.resize());
  }

  /** Arranca el bucle de render (también el del visor cuando entra en VR). */
  start(): void {
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Un frame: entrada y avatar según el modo, objetos y render. */
  private frame(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.renderer.xr.isPresenting) {
      this.teleport.update();
      this.snapTurn.update();
      this.avatar.track(dt, this.camera, this.handPoses(), this.player.position.y);
    } else {
      this.avatar.idle(dt, this.avatarIdleSpot, this.mirrors[0].facingYaw());
    }
    for (const updatable of this.updatables) updatable.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Un espejo por dimensión salvo la última, cada uno en la dimensión anterior a la que muestra. Van pegados
   * a paredes enfrentadas para que cada uno se vea dentro del anterior.
   */
  private createMirrors(): DimensionMirror[] {
    const { minZ, maxZ } = this.room.bounds;
    const mirrors: DimensionMirror[] = [];
    for (const home of this.dimensions.all) {
      const target = this.dimensions.next(home);
      if (!target) break;
      const onBackWall = home.index % 2 === 0;
      const x = home.index === 0 ? 0 : INNER_MIRROR_X;
      const z = onBackWall ? minZ + FRAME_DEPTH : maxZ - FRAME_DEPTH;
      // Los interiores se ven pequeños y lejos: media resolución basta y ahorra un render completo por ojo.
      const mirror = new DimensionMirror({ home, target, size: WALL_MIRROR, quality: home.isOrigin ? 1 : 0.5, extraLayers: [AVATAR_LAYER] });
      mirrors.push(mirror.placeAt(x, z, x, 0));
    }
    return mirrors;
  }

  /** Renderer con sombras suaves, tone mapping y WebXR con el suelo en y = 0. */
  private setupRenderer(): void {
    const renderer = this.renderer;
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.xr.enabled = true;
    // local-floor coloca y = 0 en el suelo real, así las figuras quedan apoyadas en el suelo de la habitación.
    renderer.xr.setReferenceSpaceType("local-floor");
    document.body.appendChild(renderer.domElement);
    document.body.appendChild(VRButton.createButton(renderer));
  }

  /** En VR el cuerpo propio solo se ve en el espejo; al salir, el rig vuelve al origen para OrbitControls. */
  private setupSessionEvents(): void {
    this.renderer.xr.addEventListener("sessionstart", () => this.camera.layers.disable(AVATAR_LAYER));
    this.renderer.xr.addEventListener("sessionend", () => {
      this.camera.layers.enable(AVATAR_LAYER);
      this.player.position.set(0, 0, 0);
      this.player.rotation.set(0, 0, 0);
    });
  }

  /** Pose en el mundo de cada mando con tracking, indexada por la mano que lo sujeta. */
  private handPoses(): Partial<Record<Side, HandPose>> {
    const poses: Partial<Record<Side, HandPose>> = {};
    for (const { grip, source } of this.controllers.states) {
      const side = source?.handedness;
      if (!grip.visible || (side !== "left" && side !== "right")) continue;
      poses[side] = { position: grip.getWorldPosition(new THREE.Vector3()), quaternion: grip.getWorldQuaternion(new THREE.Quaternion()) };
    }
    return poses;
  }

  /** Ajusta cámara y renderer al tamaño de la ventana. */
  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /**
   * Permite probar sin visor: órbita con el ratón; clic en una figura vista en un espejo para sacarla, clic
   * en una figura de la habitación para lanzarla contra el espejo, clic en el suelo para moverse y R para
   * reiniciar.
   */
  private setupDesktopFallback(): void {
    const { camera, renderer } = this;
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.target.copy(this.mirrors[0].surface.getWorldPosition(new THREE.Vector3()));
    orbit.update();
    // En VR la cámara la controla el visor; OrbitControls la pelearía.
    renderer.xr.addEventListener("sessionstart", () => (orbit.enabled = false));
    renderer.xr.addEventListener("sessionend", () => (orbit.enabled = true));

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let downAt = { x: 0, y: 0 };
    renderer.domElement.addEventListener("pointerdown", (e) => (downAt = { x: e.clientX, y: e.clientY }));
    renderer.domElement.addEventListener("pointerup", (e) => {
      // Ignorar si el usuario arrastró para orbitar en vez de hacer clic.
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
      pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      // Mismo trazado que en VR.
      const { hit, touchedMirror } = this.tracer.trace(raycaster.ray);
      if (hit) {
        if (hit.path.length > 0) this.items.dropHit(hit, camera.getWorldPosition(new THREE.Vector3()));
        else this.items.launchAt(hit.object, this.mirrors[0]);
        return;
      }
      // Un clic sobre un espejo o su marco no debe teletransportar a través de él.
      if (touchedMirror) return;

      const point = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
      if (!point || !this.area.contains(point)) return;
      // Desplazar cámara y objetivo juntos conserva el ángulo de visión tras el salto.
      const delta = new THREE.Vector3(point.x - camera.position.x, 0, point.z - camera.position.z);
      camera.position.add(delta);
      orbit.target.add(delta);
      orbit.update();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() === "r") this.items.reset();
    });
  }
}
