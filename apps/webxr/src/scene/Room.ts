import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** Límites interiores de la habitación, en metros (suelo en y = 0). */
export interface RoomBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

/**
 * Damero generado en un canvas: sin texturas descargadas, y con un patrón que deja leer bien
 * la profundidad y la inversión del reflejo.
 */
function createCheckerTexture(tiles: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cell = size / 2;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#d9d4c7" : "#8f8a80";
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(tiles, tiles);
  texture.anisotropy = 8;
  return texture;
}

/**
 * Habitación compartida por todas las dimensiones: suelo, paredes, techo y luces viven en la capa 0,
 * que ven todas las cámaras (la del jugador y las de los espejos).
 */
export class Room {
  /** Habitación de 8 × 8 × 3 m centrada en el origen. */
  static readonly DEFAULT_BOUNDS: RoomBounds = { minX: -4, maxX: 4, minZ: -4, maxZ: 4, height: 3 };
  readonly group = new THREE.Group();

  /**
   * Construye la geometría y las luces, y da a la escena un entorno procedural para que los materiales
   * metálicos tengan algo que reflejar.
   */
  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    readonly bounds: RoomBounds = Room.DEFAULT_BOUNDS,
  ) {
    const { minX, maxX, minZ, maxZ, height } = bounds;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const room = this.group;
    room.name = "habitacion";

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: createCheckerTexture(width / 2), roughness: 0.8 }),
    );
    floor.receiveShadow = true;

    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2).translate(0, height, 0),
      new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.95 }),
    );

    // Cada pared con un tono distinto: en el reflejo se distingue de un vistazo hacia dónde se mira.
    const walls: { color: number; size: number; position: THREE.Vector3Tuple; yaw: number }[] = [
      { color: 0xc9d6e3, size: width, position: [0, height / 2, minZ], yaw: 0 },
      { color: 0xe3d3c4, size: width, position: [0, height / 2, maxZ], yaw: Math.PI },
      { color: 0xd2e0cf, size: depth, position: [minX, height / 2, 0], yaw: Math.PI / 2 },
      { color: 0xded0e2, size: depth, position: [maxX, height / 2, 0], yaw: -Math.PI / 2 },
    ];
    for (const wall of walls) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wall.size, height), new THREE.MeshStandardMaterial({ color: wall.color, roughness: 0.9 }));
      mesh.position.set(...wall.position);
      mesh.rotation.y = wall.yaw;
      mesh.receiveShadow = true;
      room.add(mesh);
    }
    room.add(floor, ceiling);

    room.add(new THREE.HemisphereLight(0xffffff, 0x8a8174, 1.2));
    // Luz de techo con sombras: las figuras apoyadas en el suelo se leen mejor con su sombra debajo.
    const lamp = new THREE.DirectionalLight(0xfff4e0, 1.6);
    lamp.position.set(1.5, height - 0.1, 1);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    const shadowCam = lamp.shadow.camera;
    shadowCam.left = minX;
    shadowCam.right = maxX;
    shadowCam.top = maxZ;
    shadowCam.bottom = minZ;
    shadowCam.near = 0.1;
    shadowCam.far = height + 2;
    lamp.shadow.bias = -0.0005;
    room.add(lamp);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.5;
    scene.background = new THREE.Color(0x101014);
    pmrem.dispose();
  }
}
