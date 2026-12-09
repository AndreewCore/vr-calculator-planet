import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { buildMirrorFrame, type MirrorSize } from "../scene/models/mirrorParts";
import type { Updatable } from "../core/Updatable";
import type { Dimension } from "./Dimension";
import { MAX_RIPPLES, WaterMirrorShader } from "./WaterMirrorShader";

export interface DimensionMirrorOptions {
  /** Dimensión en la que existe el espejo (solo se ve y se toca desde ella). */
  home: Dimension;
  /** Dimensión que se ve al otro lado del cristal. */
  target: Dimension;
  size: MirrorSize;
  /**
   * Fracción de la resolución del ojo (o del espejo padre, si está anidado) con que se renderiza:
   * cada espejo visible vuelve a dibujar la escena, así que bajarla en los espejos interiores ahorra mucho.
   */
  quality?: number;
  /** Capas adicionales que ve su cámara (p. ej. el avatar). */
  extraLayers?: number[];
}

// Temporales reutilizados para no crear objetos en cada frame.
const _point = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _local = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _size = new THREE.Vector2();

/**
 * Espejo que es una ventana a la siguiente dimensión (el equivalente a un componente "portal" en Unity).
 * Su cámara ve la habitación compartida, el avatar y los objetos de `target`, pero no los de `home`:
 * lo que aparece en el cristal pertenece a la otra dimensión. Si `target` tiene a su vez un espejo, este
 * se ve dentro del primero y se renderiza anidado.
 */
export class DimensionMirror implements Updatable {
  readonly group = new THREE.Group();
  /** Cristal: el rayo del mando rebota en él y los objetos lanzados lo atraviesan. */
  readonly surface: Reflector;
  /** Marco: el rayo choca con él y se corta. */
  readonly blockers: THREE.Mesh[];
  readonly home: Dimension;
  readonly target: Dimension;
  readonly size: MirrorSize;
  private readonly quality: number;
  /** Evita que el espejo se renderice dentro de su propio reflejo. */
  private rendering = false;
  /** Reloj del agua, en segundos. */
  private time = 0;
  /** Siguiente hueco de onda a reutilizar: con todos ocupados se pisa la más antigua. */
  private nextRipple = 0;

  /** Construye cristal y marco, y deja todo en la capa de su dimensión. */
  constructor(options: DimensionMirrorOptions) {
    const { home, target, size, quality = 1, extraLayers = [] } = options;
    this.home = home;
    this.target = target;
    this.size = size;
    this.quality = quality;

    // El tamaño real de la textura se ajusta en cada render; este es solo el inicial.
    this.surface = new Reflector(new THREE.PlaneGeometry(size.width, size.height), {
      textureWidth: 512,
      textureHeight: 512,
      // Gris neutro: el overlay aclara un poco el reflejo sin cambiar su tono (el agua no añade color).
      color: 0xb4b4b4,
      clipBias: 0.003,
      shader: WaterMirrorShader,
    });
    this.surface.position.set(0, size.bottom + size.height / 2, 0);
    this.surface.camera.layers.enable(target.layer);
    for (const layer of extraLayers) this.surface.camera.layers.enable(layer);
    this.wrapRender();

    const frame = buildMirrorFrame(size);
    // El marco lleva el color de la dimensión a la que da: así se sabe a dónde lleva cada espejo.
    (frame.material as THREE.MeshStandardMaterial).color.copy(target.accent).multiplyScalar(0.55);
    this.blockers = [frame];
    this.group.name = `espejo_${home.index}_${target.index}`;
    this.group.add(this.surface, frame);
    home.assign(this.group);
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

  /** Avanza el oleaje y las ondas del agua. */
  update(dt: number): void {
    this.time += dt;
    this.uniforms.time.value = this.time;
  }

  /**
   * Abre una onda circular en el cristal.
   * @param point punto del mundo sobre (o cerca de) el cristal; se proyecta sobre él.
   * @param delay segundos hasta que empieza, para sincronizarla con el objeto que cruza.
   */
  ripple(point: THREE.Vector3, delay = 0): void {
    this.surface.worldToLocal(_local.copy(point));
    this.uniforms.ripples.value[this.nextRipple].set(_local.x, _local.y, this.time + delay);
    this.nextRipple = (this.nextRipple + 1) % MAX_RIPPLES;
  }

  /** Plano del cristal en coordenadas del mundo, con la normal hacia el lado que refleja. */
  plane(out = new THREE.Plane()): THREE.Plane {
    const normal = _normal.set(0, 0, 1).transformDirection(this.surface.matrixWorld);
    return out.setFromNormalAndCoplanarPoint(normal, this.surface.getWorldPosition(_point));
  }

  /** Refleja un punto del mundo respecto al plano del cristal. */
  reflectPoint(point: THREE.Vector3): THREE.Vector3 {
    const plane = this.plane();
    return point.addScaledVector(plane.normal, -2 * plane.distanceToPoint(point));
  }

  /** Refleja una dirección (o velocidad) respecto al plano del cristal. */
  reflectVector(vector: THREE.Vector3): THREE.Vector3 {
    const normal = this.plane().normal;
    return vector.addScaledVector(normal, -2 * vector.dot(normal));
  }

  /**
   * Lleva un objeto (hijo directo de la escena) a su pose reflejada al otro lado del cristal. No conserva
   * la quiralidad (haría falta escala negativa), algo invisible en figuras simétricas.
   */
  reflectPose(object: THREE.Object3D): void {
    this.reflectPoint(object.position);
    // Reflejar los ejes locales y negar uno devuelve una rotación propia (det = +1).
    _basis.makeRotationFromQuaternion(object.quaternion);
    _x.setFromMatrixColumn(_basis, 0);
    _y.setFromMatrixColumn(_basis, 1);
    _z.setFromMatrixColumn(_basis, 2);
    for (const axis of [_x, _y, _z]) this.reflectVector(axis);
    object.quaternion.setFromRotationMatrix(_basis.makeBasis(_x.negate(), _y, _z));
  }

  /** true si la proyección del punto sobre el plano del espejo cae dentro del cristal. */
  coversPoint(point: THREE.Vector3): boolean {
    this.surface.worldToLocal(_local.copy(point));
    return Math.abs(_local.x) <= this.size.width / 2 && Math.abs(_local.y) <= this.size.height / 2;
  }

  /**
   * true si una esfera que se mueve con esa velocidad está tocando el cristal desde delante: el momento
   * en que un objeto lanzado debe pasar a la otra dimensión.
   */
  absorbs(center: THREE.Vector3, radius: number, velocity: THREE.Vector3): boolean {
    const plane = this.plane();
    const distance = plane.distanceToPoint(center);
    return velocity.dot(plane.normal) < 0 && distance < radius && distance > -radius && this.coversPoint(center);
  }

  /** Uniforms del shader de agua. */
  private get uniforms(): { time: THREE.IUniform<number>; ripples: THREE.IUniform<THREE.Vector3[]> } {
    return (this.surface.material as THREE.ShaderMaterial).uniforms as never;
  }

  /** Punto del suelo a `distance` metros delante del cristal, en coordenadas del mundo. */
  standingSpot(distance: number): THREE.Vector3 {
    return this.group.localToWorld(new THREE.Vector3(0, 0, distance)).setY(0);
  }

  /** Orientación (yaw) de alguien que mira de frente al espejo. */
  facingYaw(): number {
    return this.group.rotation.y + Math.PI;
  }

  /**
   * Ajusta la resolución del reflejo antes de cada render. Con el ojo como referencia (o la textura del
   * espejo padre si está anidado): el Reflector proyecta su textura sobre todo el campo de visión, así
   * que una textura fija más pequeña se vería ampliada y pixelada.
   */
  private wrapRender(): void {
    const render = this.surface.onBeforeRender;
    const target = this.surface.getRenderTarget();
    this.surface.onBeforeRender = (...args) => {
      if (this.rendering) return;
      const [renderer, , camera] = args;
      const parent = renderer.getRenderTarget();
      const viewport = (camera as THREE.Camera & { viewport?: THREE.Vector4 }).viewport;
      if (parent) _size.set(parent.width, parent.height);
      else if (viewport) _size.set(viewport.z, viewport.w);
      else renderer.getDrawingBufferSize(_size);
      const w = Math.max(1, Math.round(_size.x * this.quality));
      const h = Math.max(1, Math.round(_size.y * this.quality));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      this.rendering = true;
      try {
        render.apply(this.surface, args);
      } finally {
        this.rendering = false;
      }
    };
  }
}
