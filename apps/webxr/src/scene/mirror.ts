import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { buildMirrorFrame, buildMirrorStand, MIRROR_SIZE } from "./models/mirrorParts";
import type { RayMirror } from "../input/reflectiveRay";

/** true mientras algún espejo renderiza su reflejo. */
let reflecting = false;
/** Todos los espejos creados: al renderizar un reflejo, los demás se pintan con SILVER. */
const allMirrors = new Set<Mirror>();
/**
 * Cristal plateado para los espejos vistos dentro de otro: sin reflejo propio, pero metálico y pulido,
 * así que el HDRI del planeta (environment de la escena) le da un brillo de espejo creíble.
 */
const SILVER = new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 1, roughness: 0.08 });

/**
 * Espejo de pie: marco y soporte poligonales más un Reflector, que vuelve a renderizar la escena
 * desde la posición reflejada de cada ojo (en VR funciona por ojo porque three lo invoca por subcámara).
 */
export class Mirror implements RayMirror {
  readonly group = new THREE.Group();
  /** Cristal: el rayo del mando rebota en él. */
  readonly surface: Reflector;
  /** Marco y soporte: el rayo choca con ellos y se corta. */
  readonly blockers: THREE.Mesh[];

  /**
   * @param extraLayers capas que solo se ven en el reflejo (p. ej. el avatar).
   * @param quality fracción de la resolución de la pantalla (o de cada ojo) con que se renderiza el reflejo:
   *   cada espejo visible vuelve a dibujar la escena, así que bajarla en espejos secundarios ahorra mucho.
   */
  constructor(extraLayers: number[] = [], quality = 1) {
    const { width, height, bottom } = MIRROR_SIZE;
    // El tamaño real se ajusta en cada render al del ojo; este es solo el inicial.
    this.surface = new Reflector(new THREE.PlaneGeometry(width, height), {
      textureWidth: 512,
      textureHeight: 512,
      color: 0xa8b0b8,
      clipBias: 0.003,
    });
    this.surface.position.set(0, bottom + height / 2, 0);
    for (const layer of extraLayers) this.surface.camera.layers.enable(layer);

    // Un espejo visto dentro de otro reutiliza su último reflejo en vez de volver a renderizar:
    // anidar renders escribiría en la textura que se está leyendo y multiplicaría el coste por espejo.
    const render = this.surface.onBeforeRender;
    const target = this.surface.getRenderTarget();
    const size = new THREE.Vector2();
    this.surface.onBeforeRender = (...args) => {
      if (reflecting) return;
      // El Reflector proyecta su textura sobre todo el campo de visión del ojo, no solo sobre el cristal:
      // con una textura fija más pequeña que el ojo, el reflejo (y el láser de 1 px) se ve ampliado y pixelado.
      const [renderer, , camera] = args;
      const viewport = (camera as THREE.Camera & { viewport?: THREE.Vector4 }).viewport;
      if (viewport) size.set(viewport.z, viewport.w);
      else renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.round(size.x * quality));
      const h = Math.max(1, Math.round(size.y * quality));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      reflecting = true;
      // Un espejo anidado no puede renderizar su reflejo (escribiría en la textura que se está leyendo),
      // y su textura de otro frame no encaja con esta cámara: se ve negra o desajustada.
      const originals = new Map<Mirror, THREE.Material | THREE.Material[]>();
      for (const other of allMirrors) {
        if (other === this) continue;
        originals.set(other, other.surface.material);
        other.surface.material = SILVER;
      }
      try {
        render.apply(this.surface, args);
      } finally {
        for (const [other, material] of originals) other.surface.material = material;
        reflecting = false;
      }
    };
    allMirrors.add(this);

    this.blockers = [buildMirrorFrame(), buildMirrorStand()];
    this.group.name = "espejo";
    this.group.add(this.surface, ...this.blockers);
  }

  /**
   * Coloca el espejo en el suelo mirando hacia un punto.
   * @returns el propio espejo, para encadenar.
   */
  placeAt(x: number, z: number, lookAtX: number, lookAtZ: number): this {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = Math.atan2(lookAtX - x, lookAtZ - z);
    this.group.updateMatrixWorld(true);
    return this;
  }

  /** Punto del suelo a `distance` metros delante del cristal, en coordenadas del mundo. */
  standingSpot(distance: number): THREE.Vector3 {
    return this.group.localToWorld(new THREE.Vector3(0, 0, distance)).setY(0);
  }

  /** Orientación (yaw) de alguien que mira de frente al espejo. */
  facingYaw(): number {
    return this.group.rotation.y + Math.PI;
  }
}
