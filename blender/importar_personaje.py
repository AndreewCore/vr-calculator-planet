# Importa el personaje por piezas y lo monta con su jerarquía.
# Uso en Blender: pestaña Scripting > Open > este archivo > Run Script (Blender 3.6 o superior).
import os
import bpy

# Desde el editor de texto __file__ no es una ruta real: se usa la del archivo abierto.
texto = getattr(bpy.context.space_data, "text", None)
BASE = os.path.dirname(bpy.path.abspath(texto.filepath)) if texto and texto.filepath else os.path.dirname(os.path.abspath(__file__))
CARPETA = os.path.join(BASE, "personaje")

# (pieza, padre, posición del origen relativa al padre, en ejes de Blender)
PIEZAS = [
    ("torso_inferior", None, (0, 0, 0.95)),
    ("torso_superior", "torso_inferior", (0, 0, 0.1)),
    ("cabeza", "torso_superior", (0, 0, 0.42)),
    ("brazo_izquierdo", "torso_superior", (0.2, 0, 0.36)),
    ("antebrazo_izquierdo", "brazo_izquierdo", (0, 0, -0.3)),
    ("mano_izquierda", "antebrazo_izquierdo", (0, 0, -0.27)),
    ("muslo_izquierdo", "torso_inferior", (0.09, 0, -0.02)),
    ("pierna_izquierda", "muslo_izquierdo", (0, 0, -0.44)),
    ("pie_izquierdo", "pierna_izquierda", (0, 0, -0.42)),
    ("brazo_derecho", "torso_superior", (-0.2, 0, 0.36)),
    ("antebrazo_derecho", "brazo_derecho", (0, 0, -0.3)),
    ("mano_derecha", "antebrazo_derecho", (0, 0, -0.27)),
    ("muslo_derecho", "torso_inferior", (-0.09, 0, -0.02)),
    ("pierna_derecha", "muslo_derecho", (0, 0, -0.44)),
    ("pie_derecho", "pierna_derecha", (0, 0, -0.42)),
]

objetos = {}
for nombre, padre, pos in PIEZAS:
    antes = set(bpy.data.objects)
    bpy.ops.wm.obj_import(filepath=os.path.join(CARPETA, nombre + ".obj"), forward_axis="NEGATIVE_Z", up_axis="Y")
    nuevos = [o for o in bpy.data.objects if o not in antes]
    # El importador aplica el cambio de ejes como rotación del objeto; se hornea en la malla
    # para que los hijos no hereden esa rotación y los orígenes queden en ejes de Blender.
    for o in nuevos:
        o.data.transform(o.matrix_basis)
        o.matrix_basis.identity()
    # Una pieza con varias mallas (cabeza + ojos) se agrupa bajo un Empty con el nombre de la pieza.
    if len(nuevos) == 1:
        raiz = nuevos[0]
        raiz.name = nombre
    else:
        raiz = bpy.data.objects.new(nombre, None)
        bpy.context.collection.objects.link(raiz)
        for o in nuevos:
            o.parent = raiz
    raiz.location = pos
    if padre:
        raiz.parent = objetos[padre]
    objetos[nombre] = raiz
