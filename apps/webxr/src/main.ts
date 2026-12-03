import * as THREE from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PipesBoard } from "./scene/pipesBoard";
import { configureAssets } from "./scene/worlds/assets";
import { WorldManager, type ButtonMapping } from "./scene/worlds/worldManager";
import { BUTTON_ORDER, PLANETS, type ActionButton, type PlanetId } from "./scene/worlds/types";
import { ControllerInput } from "./input/controllers";
import { PlayArea, Teleport } from "./input/teleport";
import { ButtonLabels } from "./input/buttonLabels";
import { Grabbables } from "./input/grabbables";
import { SnapTurn } from "./input/snapTurn";
import { Avatar, AVATAR_LAYER, type HandPose } from "./scene/avatar";
import { Mirror } from "./scene/mirror";
import { traceReflectiveRay } from "./input/reflectiveRay";
import type { Side } from "./scene/models/characterParts";

/** Distancia entre el jugador y el tablero del puzzle, en metros. */
const BOARD_DISTANCE = 1.8;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
// ACES comprime el rango de los HDRI (sol, lava) de forma parecida a una cámara real.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
// local-floor coloca y = 0 en el suelo real, así el tablero y los objetos quedan apoyados en el terreno.
renderer.xr.setReferenceSpaceType("local-floor");
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));
configureAssets(renderer);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1000);
camera.position.set(0, 1.6, 0.6);

// Rig del jugador: teletransportarse es mover este grupo, y la cámara y los mandos lo siguen.
const player = new THREE.Group();
player.add(camera);
scene.add(player);

const board = new PipesBoard();
board.group.position.set(0, 0, -BOARD_DISTANCE);
scene.add(board.group);

// Espejo principal a la derecha del tablero, girado hacia la zona donde arranca el jugador.
const mirror = new Mirror([AVATAR_LAYER]).placeAt(2.3, -1.5, 0.8, 0);
// Espejos de prueba para el rayo rebotado: los de atrás devuelven el rayo hacia el tablero.
// A menor resolución que el principal, porque cada espejo visible vuelve a renderizar la escena por ojo.
const testMirrors = [
  new Mirror([AVATAR_LAYER], 0.6).placeAt(-2.3, -1.5, -0.8, 0),
  new Mirror([AVATAR_LAYER], 0.6).placeAt(-1.9, 1.0, 0, -1.2),
  new Mirror([AVATAR_LAYER], 0.6).placeAt(1.9, 1.0, 0, -1.2),
  new Mirror([AVATAR_LAYER], 0.6).placeAt(0, 2.4, 0, 0),
];
const mirrors = [mirror, ...testMirrors];
for (const m of mirrors) scene.add(m.group);

const avatar = new Avatar();
scene.add(avatar.root);
/** Sin visor el avatar posa delante del espejo, para poder verlo de espaldas y en el reflejo. */
const AVATAR_IDLE_SPOT = mirror.standingSpot(1.1);
camera.layers.enable(AVATAR_LAYER);

const grabbables = new Grabbables(scene);
grabbables.load().catch((err) => console.error("No se pudieron cargar los objetos agarrables", err));

const worlds = new WorldManager(scene, camera);
// Radio interior pequeño: el tablero es una placa fina, basta con no atravesarla.
const area = new PlayArea(board.group.position.clone(), 3, 0.5);
const controllers = new ControllerInput(renderer, player, board, grabbables, (button) => worlds.travelWith(button), mirrors);
const teleport = new Teleport(scene, player, camera, controllers.states, area);
const snapTurn = new SnapTurn(player, camera, controllers.states, teleport);
const labels = new ButtonLabels(camera, controllers.states);
const hands = controllers.states.map((s) => s.grip);
worlds.onChange((id, mapping) => {
  labels.refresh(mapping);
  renderPlanetHud(id, mapping);
});

// Al salir de VR el visor ya no posiciona la cámara: se vuelve al origen para que OrbitControls cuadre.
renderer.xr.addEventListener("sessionstart", () => camera.layers.disable(AVATAR_LAYER));
renderer.xr.addEventListener("sessionend", () => {
  camera.layers.enable(AVATAR_LAYER);
  player.position.set(0, 0, 0);
  player.rotation.set(0, 0, 0);
});
setupDesktopFallback();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderer.xr.isPresenting) {
    teleport.update();
    snapTurn.update();
    labels.update(dt);
    avatar.track(dt, camera, handPoses(), player.position.y);
  } else {
    avatar.idle(dt, AVATAR_IDLE_SPOT, mirror.facingYaw());
  }
  controllers.update();
  grabbables.update(dt, hands);
  board.update(dt);
  worlds.update(dt);
  renderer.render(scene, camera);
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/** Pose en el mundo de cada mando con tracking, indexada por la mano que lo sujeta. */
function handPoses(): Partial<Record<Side, HandPose>> {
  const poses: Partial<Record<Side, HandPose>> = {};
  for (const { grip, source } of controllers.states) {
    const side = source?.handedness;
    if (!grip.visible || (side !== "left" && side !== "right")) continue;
    poses[side] = { position: grip.getWorldPosition(new THREE.Vector3()), quaternion: grip.getWorldQuaternion(new THREE.Quaternion()) };
  }
  return poses;
}

/** Muestra en el overlay de escritorio el planeta actual y a dónde lleva cada tecla. */
function renderPlanetHud(id: PlanetId, mapping: ButtonMapping): void {
  const hud = document.getElementById("planets");
  if (!hud) return;
  const items = BUTTON_ORDER.map((button) => {
    const planet = PLANETS[mapping[button]];
    return `<span style="border-color:${planet.accent}"><b>${button}</b> Ir a ${planet.name}</span>`;
  });
  hud.innerHTML = `<strong>${PLANETS[id].name}</strong>${items.join("")}`;
}

/**
 * Permite probar sin visor: órbita con el ratón, clic en los tiles, en «Nuevo» o en el suelo
 * (teletransporte), y las letras A/B/X/Y para simular los botones de los controles.
 */
function setupDesktopFallback(): void {
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(0, 1.3, -BOARD_DISTANCE);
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
    // Mismo rayo rebotado que en VR: un clic en un espejo puede girar un tile reflejado.
    const { hit, touchedMirror } = traceReflectiveRay(raycaster, board.targets, mirrors, 20);
    if (hit) return board.activate(hit.object as THREE.Mesh);
    // Un clic sobre un espejo o su marco no debe teletransportar a través de él.
    if (touchedMirror) return;
    raycaster.setFromCamera(pointer, camera);

    const point = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
    if (!point || !area.contains(point)) return;
    // Desplazar cámara y objetivo juntos conserva el ángulo de visión tras el salto.
    const delta = new THREE.Vector3(point.x - camera.position.x, 0, point.z - camera.position.z);
    camera.position.add(delta);
    orbit.target.add(delta);
    orbit.update();
  });

  const buttonKeys: Record<string, ActionButton> = { a: "A", b: "B", x: "X", y: "Y" };
  window.addEventListener("keydown", (e) => {
    const letter = e.key.toLowerCase();
    if (letter in buttonKeys) worlds.travelWith(buttonKeys[letter]);
    else if (letter === "n") board.newPuzzle();
  });
}
