import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PipePuzzle, type PieceKind } from "@vrcalc/pipes-core";
import { loadPbr } from "./worlds/assets";

const GRID = 6;
const TILE = 0.24;
const STEP = 0.26;
/** Altura del centro de la cuadrícula: queda a la altura del pecho para apuntar cómodo. */
const CENTER_Y = 1.2;
const FRAME = { width: 1.9, height: 1.8, depth: 0.08 };
/** Mitad del paso: los cables llegan justo al borde de la celda y empalman con el vecino. */
const ARM = STEP / 2;
const CABLE_RADIUS = 0.022;
/** Velocidad de la animación de giro, en radianes por segundo. */
const TURN_SPEED = 14;
/** Separación entre la cuadrícula y los terminales A/B. */
const TERMINAL_X = (GRID / 2) * STEP + 0.2;

const COLORS = {
  plate: 0x2a2f38,
  plateHover: 0x1f3555,
  cable: 0x1b1d20,
  powered: 0x2ad4ff,
  lampOff: 0x3a3320,
  lampOn: 0xffd060,
};

interface TileView {
  x: number;
  y: number;
  plate: THREE.Mesh;
  cable: THREE.Mesh;
  /** Giros acumulados (sin módulo) para animar siempre en el mismo sentido. */
  turns: number;
}

/** Tablero 3D del puzzle de cables: cuadrícula de tiles que se giran con el rayo, terminal A y lámpara B. */
export class PipesBoard {
  readonly group = new THREE.Group();
  /** Mallas que reaccionan al rayo: placas de los tiles y el botón «Nuevo». */
  readonly targets: THREE.Mesh[] = [];
  private puzzle = PipePuzzle.generate(GRID, GRID);
  private readonly tiles: TileView[] = [];
  private readonly geometries = new Map<PieceKind, THREE.BufferGeometry>();
  private readonly button: THREE.Mesh;
  private readonly source = new THREE.Group();
  private readonly sink = new THREE.Group();
  private readonly lamp: THREE.MeshStandardMaterial;
  private readonly lampLight = new THREE.PointLight(COLORS.lampOn, 0, 3);
  private readonly displayCanvas = document.createElement("canvas");
  private readonly displayTexture: THREE.CanvasTexture;
  private hovered: THREE.Mesh | null = null;
  private moves = 0;
  private time = 0;

  /** Construye el marco, la cuadrícula, los terminales, la pantalla y el botón. */
  constructor() {
    this.buildFrame();
    this.buildTiles();

    this.lamp = new THREE.MeshStandardMaterial({ color: COLORS.lampOff, emissive: COLORS.lampOn, emissiveIntensity: 0, roughness: 0.2 });
    this.buildTerminals();

    this.displayCanvas.width = 1024;
    this.displayCanvas.height = 160;
    this.displayTexture = new THREE.CanvasTexture(this.displayCanvas);
    this.displayTexture.colorSpace = THREE.SRGBColorSpace;
    const display = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.2), new THREE.MeshBasicMaterial({ map: this.displayTexture }));
    display.position.set(-0.25, CENTER_Y + FRAME.height / 2 + 0.14, 0.01);
    this.group.add(display);

    this.button = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.06), createLabelMaterials("NUEVO", "#c2452d"));
    this.button.position.set(0.68, CENTER_Y + FRAME.height / 2 + 0.14, 0.03);
    this.button.castShadow = true;
    this.group.add(this.button);
    this.targets.push(this.button);

    // Luz de relleno frontal propia: en los mundos nocturnos o a contraluz los cables serían ilegibles.
    const fill = new THREE.PointLight(0xffffff, 2, 4, 1);
    fill.position.set(0, CENTER_Y + 0.4, 1.3);
    this.group.add(fill);

    this.applyPuzzle();
  }

  /** Reacciona al gatillo sobre un objetivo: gira el tile o genera un puzzle nuevo. */
  activate(mesh: THREE.Mesh): void {
    if (mesh === this.button) return this.newPuzzle();
    const tile = this.tiles.find((t) => t.plate === mesh);
    // Resuelto, el tablero queda bloqueado hasta pulsar «Nuevo» para que no se deshaga sin querer.
    if (!tile || this.puzzle.isSolved) return;
    this.puzzle.rotate(tile.x, tile.y);
    tile.turns++;
    this.moves++;
    this.refreshPower();
  }

  /** Genera y muestra un puzzle nuevo. */
  newPuzzle(): void {
    this.puzzle = PipePuzzle.generate(GRID, GRID);
    this.moves = 0;
    this.applyPuzzle();
  }

  /** Resalta el objetivo apuntado por un rayo (o ninguno). */
  setHovered(mesh: THREE.Mesh | null): void {
    if (this.hovered === mesh) return;
    if (this.hovered) setEmissive(this.hovered, 0x000000);
    this.hovered = mesh;
    if (mesh) setEmissive(mesh, mesh === this.button ? 0x552010 : COLORS.plateHover);
  }

  /** Anima los giros, el pulso de la corriente y la lámpara. */
  update(dt: number): void {
    this.time += dt;
    for (const tile of this.tiles) {
      const target = -tile.turns * (Math.PI / 2);
      const z = tile.cable.rotation.z;
      tile.cable.rotation.z = z + THREE.MathUtils.clamp(target - z, -TURN_SPEED * dt, TURN_SPEED * dt);
    }
    // La corriente "late" a lo largo del cable: brillo que varía con la posición y el tiempo.
    const lit = this.puzzle.powered();
    for (const tile of this.tiles) {
      const material = tile.cable.material as THREE.MeshStandardMaterial;
      if (!lit.has(tile.y * GRID + tile.x)) continue;
      material.emissiveIntensity = 1.2 + Math.sin(this.time * 6 - (tile.x + tile.y) * 0.8) * 0.4;
    }
    const solved = this.puzzle.isSolved;
    const glow = solved ? 3 + Math.sin(this.time * 3) * 0.5 : 0;
    this.lamp.emissiveIntensity = THREE.MathUtils.lerp(this.lamp.emissiveIntensity, glow, Math.min(1, dt * 6));
    this.lampLight.intensity = this.lamp.emissiveIntensity * 1.5;
  }

  /** Marco metálico con patas; el material PBR llega cuando terminan de cargar sus texturas. */
  private buildFrame(): void {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(FRAME.width, FRAME.height, FRAME.depth),
      new THREE.MeshStandardMaterial({ color: 0x5a606a, metalness: 0.8, roughness: 0.4 }),
    );
    frame.position.set(0, CENTER_Y, -FRAME.depth / 2);
    frame.castShadow = frame.receiveShadow = true;
    this.group.add(frame);

    const legGeometry = new THREE.BoxGeometry(0.08, CENTER_Y - FRAME.height / 2 + 0.1, 0.08);
    const footGeometry = new THREE.BoxGeometry(0.12, 0.04, 0.6);
    const legMaterial = new THREE.MeshStandardMaterial({ color: 0x30343a, metalness: 0.9, roughness: 0.35 });
    for (const x of [-0.75, 0.75]) {
      const leg = new THREE.Mesh(legGeometry, legMaterial);
      leg.position.set(x, (CENTER_Y - FRAME.height / 2 + 0.1) / 2, -FRAME.depth / 2);
      const foot = new THREE.Mesh(footGeometry, legMaterial);
      foot.position.set(x, 0.02, -FRAME.depth / 2);
      leg.castShadow = foot.castShadow = true;
      this.group.add(leg, foot);
    }

    void loadPbr("metal_plate", { repeat: 2, color: 0x9aa0aa }).then((material) => {
      frame.material = material;
    });
  }

  /** Crea las 36 placas con su cable; cada una con material propio para el resaltado y la corriente. */
  private buildTiles(): void {
    const plateGeometry = new THREE.BoxGeometry(TILE, TILE, 0.025);
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const plate = new THREE.Mesh(plateGeometry, new THREE.MeshStandardMaterial({ color: COLORS.plate, metalness: 0.6, roughness: 0.45 }));
        plate.position.copy(cellPosition(x, y));
        plate.receiveShadow = true;
        const cable = new THREE.Mesh(
          new THREE.BufferGeometry(),
          new THREE.MeshStandardMaterial({ color: COLORS.cable, roughness: 0.55, emissive: COLORS.powered, emissiveIntensity: 0 }),
        );
        cable.position.z = 0.03;
        cable.castShadow = true;
        plate.add(cable);
        this.group.add(plate);
        this.targets.push(plate);
        this.tiles.push({ x, y, plate, cable, turns: 0 });
      }
    }
  }

  /** Terminal A (generador) y B (lámpara) con un tramo de cable fijo hasta el borde de la cuadrícula. */
  private buildTerminals(): void {
    const stub = new THREE.CylinderGeometry(CABLE_RADIUS, CABLE_RADIUS, 0.2, 12).rotateZ(Math.PI / 2);
    const lit = new THREE.MeshStandardMaterial({ color: COLORS.cable, emissive: COLORS.powered, emissiveIntensity: 1.4 });

    const generator = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.16), createLabelMaterials("A", "#d8a01c"));
    const sourceStub = new THREE.Mesh(stub, lit);
    sourceStub.position.set(0.1, 0, 0.03);
    this.source.add(generator, sourceStub);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.14), createLabelMaterials("B", "#3a4256"));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 16), this.lamp);
    bulb.position.y = 0.14;
    this.lampLight.position.y = 0.2;
    const sinkStub = new THREE.Mesh(stub, new THREE.MeshStandardMaterial({ color: COLORS.cable, roughness: 0.55 }));
    sinkStub.position.set(-0.1, 0, 0.03);
    this.sink.add(base, bulb, this.lampLight, sinkStub);

    for (const terminal of [this.source, this.sink]) {
      terminal.traverse((obj) => (obj.castShadow = true));
      this.group.add(terminal);
    }
  }

  /** Vuelca el estado del puzzle en las mallas: formas, giros sin animar y posición de A y B. */
  private applyPuzzle(): void {
    for (const tile of this.tiles) {
      const data = this.puzzle.tile(tile.x, tile.y);
      tile.cable.geometry = this.geometryFor(data.kind);
      tile.turns = data.rotation;
      tile.cable.rotation.z = -data.rotation * (Math.PI / 2);
    }
    this.source.position.set(-TERMINAL_X, cellPosition(0, this.puzzle.source.y).y, 0.02);
    this.sink.position.set(TERMINAL_X, cellPosition(0, this.puzzle.sink.y).y, 0.02);
    this.lamp.emissiveIntensity = 0;
    this.refreshPower();
  }

  /** Enciende los cables con corriente, apaga el resto y actualiza la pantalla. */
  private refreshPower(): void {
    const lit = this.puzzle.powered();
    for (const tile of this.tiles) {
      const material = tile.cable.material as THREE.MeshStandardMaterial;
      material.emissiveIntensity = lit.has(tile.y * GRID + tile.x) ? 1.2 : 0;
    }
    this.renderDisplay();
  }

  /** Dibuja el estado (instrucciones o victoria) y el contador de giros. */
  private renderDisplay(): void {
    const ctx = this.displayCanvas.getContext("2d")!;
    const { width, height } = this.displayCanvas;
    const solved = this.puzzle.isSolved;
    ctx.fillStyle = solved ? "#0d2a1f" : "#0d1626";
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = "middle";
    ctx.font = "bold 70px sans-serif";
    ctx.textAlign = "left";
    ctx.fillStyle = solved ? "#7dffb3" : "#9fd4ff";
    ctx.fillText(solved ? "¡Conectado!" : "Conecta A con B", 40, height / 2 + 4);
    ctx.font = "bold 52px monospace";
    ctx.textAlign = "right";
    ctx.fillStyle = "#cfe3ff";
    ctx.fillText(`giros ${this.moves}`, width - 40, height / 2 + 4);
    this.displayTexture.needsUpdate = true;
  }

  /** Geometría de cable de una forma, creada una vez y compartida por todos los tiles de esa forma. */
  private geometryFor(kind: PieceKind): THREE.BufferGeometry {
    let geometry = this.geometries.get(kind);
    if (!geometry) {
      geometry = buildCable(kind);
      this.geometries.set(kind, geometry);
    }
    return geometry;
  }
}

/** Posición local del centro de la celda (x, y); la fila 0 es la de arriba. */
function cellPosition(x: number, y: number): THREE.Vector3 {
  const half = (GRID - 1) / 2;
  return new THREE.Vector3((x - half) * STEP, CENTER_Y + (half - y) * STEP, 0.0125);
}

/**
 * Geometría de cable sin girar, con las mismas salidas que la pieza base de pipes-core
 * (recta N-S, codo N-E, T N-E-S, cruz, extremo N). +Y es el norte y +X el este.
 */
function buildCable(kind: PieceKind): THREE.BufferGeometry {
  const arm = (angle: number) =>
    new THREE.CylinderGeometry(CABLE_RADIUS, CABLE_RADIUS, ARM, 12).translate(0, ARM / 2, 0).rotateZ(angle);
  const straight = (angle: number) => new THREE.CylinderGeometry(CABLE_RADIUS, CABLE_RADIUS, ARM * 2, 12).rotateZ(angle);
  const hub = (r: number) => new THREE.SphereGeometry(r, 16, 12);
  const parts: Record<PieceKind, () => THREE.BufferGeometry[]> = {
    straight: () => [straight(0)],
    // Cuarto de toro centrado en la esquina NE: una curva suave en vez de dos tubos en ángulo.
    elbow: () => [new THREE.TorusGeometry(ARM, CABLE_RADIUS, 12, 20, Math.PI / 2).rotateZ(Math.PI).translate(ARM, ARM, 0)],
    tee: () => [straight(0), arm(-Math.PI / 2), hub(CABLE_RADIUS * 1.8)],
    cross: () => [straight(0), straight(Math.PI / 2), hub(CABLE_RADIUS * 1.8)],
    end: () => [arm(0), new THREE.CylinderGeometry(0.05, 0.05, 0.04, 20).rotateX(Math.PI / 2)],
  };
  return mergeGeometries(parts[kind]().map((g) => g.toNonIndexed()))!;
}

/** Materiales de una caja con una etiqueta de texto en la cara frontal (+z) y color liso en el resto. */
function createLabelMaterials(text: string, base: string): THREE.Material[] {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${text.length > 1 ? 58 : 96}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 70);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const side = new THREE.MeshStandardMaterial({ color: base, roughness: 0.5, metalness: 0.3 });
  const front = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5, metalness: 0.3 });
  // Orden de caras de BoxGeometry: +x, -x, +y, -y, +z, -z.
  return [side, side, side, side, front, side];
}

/** Cambia el brillo emisivo de una placa o de la cara frontal del botón. */
function setEmissive(mesh: THREE.Mesh, color: number): void {
  const material = Array.isArray(mesh.material) ? mesh.material[4] : mesh.material;
  (material as THREE.MeshStandardMaterial).emissive.setHex(color);
}
