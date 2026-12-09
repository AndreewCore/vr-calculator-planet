# Modelos poligonales para Blender

Generados por `apps/webxr/scripts/export-blender.ts` desde la geometría procedural del juego
(no hay assets externos). Unidades en **metros**.

## Contenido

- `personaje/` — una pieza por archivo (`.obj` + `.mtl` con su color).
- `personaje_completo.obj` — el personaje montado, solo de referencia.
- `espejo/` — `marco_espejo`, `soporte_espejo` y `espejo_completo`. El cristal
  (1 × 1.9 m, su borde inferior a 0.12 m) es el
  plano z = 0 y lo pinta el motor: no es una malla.
- `importar_personaje.py` — importa todas las piezas en Blender y las emparenta en su sitio.

## Importar en Blender

- Una pieza: *File > Import > Wavefront (.obj)*, con **Forward: -Z** y **Up: Y** (los valores por defecto).
- Todo el personaje montado: abre `importar_personaje.py` en la pestaña *Scripting* y pulsa *Run Script*.

## Reglas para que las nuevas versiones encajen

1. **No muevas el origen** de cada pieza: es la articulación con su padre (hombro, codo, muñeca,
   cadera, rodilla, tobillo, cuello, cintura). Brazos, manos y piernas cuelgan hacia abajo desde él.
2. El personaje mira hacia **+Z del juego**, que en Blender es **-Y** (hacia la vista *Front*, tecla 1).
3. Mantén la escala aproximada (altura total ≈ 1,77 m) o las articulaciones no coincidirán.
4. Las mallas salen trianguladas: *Edit Mode > Face > Tris to Quads* (Alt+J) las deja más cómodas.
5. Para devolverlas: selecciona la pieza y exporta con *File > Export > Wavefront (.obj)*,
   **Selection Only**, Forward -Z, Up Y, con el **mismo nombre de archivo**. También vale `.glb`.

## Jerarquía y articulaciones (coordenadas del juego: X izquierda del personaje, Y arriba, Z delante)

| Pieza | Padre | Origen respecto al padre (m) |
| --- | --- | --- |
| `torso_inferior` | suelo | 0.000, 0.950, 0.000 |
| `torso_superior` | torso_inferior | 0.000, 0.100, 0.000 |
| `cabeza` | torso_superior | 0.000, 0.420, 0.000 |
| `brazo_izquierdo` | torso_superior | 0.200, 0.360, 0.000 |
| `antebrazo_izquierdo` | brazo_izquierdo | 0.000, -0.300, 0.000 |
| `mano_izquierda` | antebrazo_izquierdo | 0.000, -0.270, 0.000 |
| `muslo_izquierdo` | torso_inferior | 0.090, -0.020, 0.000 |
| `pierna_izquierda` | muslo_izquierdo | 0.000, -0.440, 0.000 |
| `pie_izquierdo` | pierna_izquierda | 0.000, -0.420, 0.000 |
| `brazo_derecho` | torso_superior | -0.200, 0.360, 0.000 |
| `antebrazo_derecho` | brazo_derecho | 0.000, -0.300, 0.000 |
| `mano_derecha` | antebrazo_derecho | 0.000, -0.270, 0.000 |
| `muslo_derecho` | torso_inferior | -0.090, -0.020, 0.000 |
| `pierna_derecha` | muslo_derecho | 0.000, -0.440, 0.000 |
| `pie_derecho` | pierna_derecha | 0.000, -0.420, 0.000 |
