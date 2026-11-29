import * as THREE from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Key } from "@vrcalc/calculator-core";
import { CalculatorView } from "./scene/calculator";
import { WorldManager, type ButtonMapping } from "./scene/worlds/worldManager";
import { BUTTON_ORDER, PLANETS, type ActionButton, type PlanetId } from "./scene/worlds/types";
import { ControllerInput } from "./input/controllers";
import { PlayArea, Teleport } from "./input/teleport";
import { ButtonLabels } from "./input/buttonLabels";

/** Distancia entre el jugador y la calculadora, en metros. */
const CALCULATOR_DISTANCE = 1.8;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
// local-floor coloca y = 0 en el suelo real, así la calculadora queda apoyada en el terreno.
renderer.xr.setReferenceSpaceType("local-floor");
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1000);
camera.position.set(0, 1.6, 0.6);

// Rig del jugador: teletransportarse es mover este grupo, y la cámara y los mandos lo siguen.
const player = new THREE.Group();
player.add(camera);
scene.add(player);

const calculator = new CalculatorView();
calculator.group.position.set(0, 0, -CALCULATOR_DISTANCE);
scene.add(calculator.group);

const worlds = new WorldManager(scene, camera);
const area = new PlayArea(calculator.group.position.clone());
const controllers = new ControllerInput(renderer, player, calculator, (button) => worlds.travelWith(button));
const teleport = new Teleport(scene, player, camera, controllers.states, area);
const labels = new ButtonLabels(camera, controllers.states);
worlds.onChange((id, mapping) => {
  labels.refresh(mapping);
  renderPlanetHud(id, mapping);
});

// Al salir de VR el visor ya no posiciona la cámara: se vuelve al origen para que OrbitControls cuadre.
renderer.xr.addEventListener("sessionend", () => player.position.set(0, 0, 0));
setupDesktopFallback();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderer.xr.isPresenting) {
    teleport.update();
    labels.update(dt);
  }
  controllers.update();
  calculator.update(dt);
  worlds.update(dt);
  renderer.render(scene, camera);
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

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
 * Permite probar sin visor: órbita con el ratón, clic en las teclas o en el suelo (teletransporte),
 * teclado para la calculadora y las letras A/B/X/Y para simular los botones de los controles.
 */
function setupDesktopFallback(): void {
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(0, 1.4, -CALCULATOR_DISTANCE);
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
    const [hit] = raycaster.intersectObjects(calculator.keyMeshes, false);
    if (hit) return calculator.press(hit.object as THREE.Mesh);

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
    if (letter in buttonKeys) return worlds.travelWith(buttonKeys[letter]);
    const key = e.key === "Enter" ? "=" : e.key === "Escape" || letter === "c" ? "C" : e.key;
    if (/^[0-9+\-*/=C]$/.test(key)) calculator.pressKey(key as Key);
  });
}
