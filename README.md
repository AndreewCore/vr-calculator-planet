# vr-calculator-planet

Demo en realidad virtual de **dimensiones espejo**: una habitación con un espejo que no refleja tu mundo,
sino que es una ventana a otra dimensión, que a su vez tiene su propio espejo hacia una tercera. Funciona en el
navegador del Meta Quest con WebXR + Three.js, y también en escritorio sin visor. Todo se genera por código: la
habitación y los objetos son figuras geométricas, sin texturas ni modelos importados.

Es el prototipo de la mecánica; el juego completo se hará en Unity (repositorio aparte), por eso el código está
organizado en clases que se corresponden con componentes de Unity (ver [Estructura](#estructura)).

![Habitación con el espejo](docs/screenshots/mirror-room.png)

## Dimensiones

Hay tres dimensiones que comparten la misma habitación, cada una con sus propias figuras:

| Dimensión | Color | Dónde se ve | Figuras |
| --- | --- | --- | --- |
| 0 · Real | — | A tu alrededor | Cubo, esfera, cilindro, cono |
| 1 · Espejo I | Cian | En el espejo de la pared del fondo (marco cian) | Toro, icosaedro, octaedro |
| 2 · Espejo II | Magenta | En el espejo que hay *dentro* de la dimensión 1 (marco magenta, pared de enfrente) | Tetraedro, dodecaedro, cápsula |

- **El espejo no refleja tus figuras**: en el cristal ves la habitación y a tu avatar, pero solo las figuras de
  la dimensión siguiente. Todo lo que aparece en él pertenece a otra dimensión. Las figuras de otra dimensión
  brillan un poco con su color.
- **El rayo rebota** en el cristal (ángulo de incidencia = ángulo de reflexión) y cada rebote lo lleva una
  dimensión más adentro: directo toca la dimensión 0, tras un rebote la 1, tras dos la 2.
- **Sacar**: apunta a una figura vista en un espejo (o en el espejo dentro del espejo) y aprieta el gatillo.
  Cruza el cristal desde donde se veía y vuela hasta tu mano; desaparece de su dimensión y pasa a la tuya.
- **Meter**: lanza una figura contra el cristal. Pasa a la dimensión del otro lado y sigue volando dentro del
  reflejo; si allí choca con el espejo de esa dimensión, pasa a la siguiente.
- **A** o **X** devuelven todas las figuras a su sitio y a su dimensión original.
- **El cristal es como agua**: ondula muy poco (sin color, se sigue viendo a través) y, cuando una figura lo
  cruza en cualquier sentido, se abre una onda circular desde el punto por donde pasa.

Las piezas del personaje y del espejo se exportan a Blender (`blender/`, ver `blender/LEEME.md`) con
`pnpm --filter @vrcalc/webxr export:blender`.

## Controles

### Meta Quest

| Entrada | Acción |
| --- | --- |
| Gatillo con la mano junto a una figura | Agarrarla (soltar el gatillo la suelta o la lanza) |
| Gatillo apuntando a una figura de la habitación | Agarrarla a distancia: vuela hasta la mano |
| Gatillo apuntando a una figura vista en un espejo | Sacarla de su dimensión hasta la mano |
| Lanzar una figura contra el cristal | Mandarla a la dimensión del otro lado |
| A / X | Reiniciar las figuras |
| Stick derecho a izquierda / derecha | Girar 30° |
| Stick hacia delante → soltar | Teletransportarse (arco verde = destino válido, rojo = fuera del área) |

El movimiento está limitado a la habitación; si caminas físicamente fuera de ella, la escena te devuelve al
borde.

### Escritorio

| Entrada | Acción |
| --- | --- |
| Arrastrar | Orbitar la cámara |
| Clic en una figura vista en un espejo | Sacarla: cruza el cristal y cae delante del espejo |
| Clic en una figura de la habitación | Lanzarla contra el espejo (pasa a la dimensión 1) |
| Clic en el suelo | Moverse dentro de la habitación |
| Tecla `r` | Reiniciar las figuras |

Agarrar y lanzar figuras y el giro de 30° solo existen en VR.

## Puesta en marcha

Requisitos: Node.js 20+ y [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev           # servidor HTTPS en https://localhost:5173 y en la IP de tu red local
pnpm test          # tests de la geometría de dimensiones y espejos (vitest)
pnpm typecheck     # comprobación de tipos de todo el monorepo
pnpm build         # build de producción en apps/webxr/dist
```

### Abrirlo en el Meta Quest

1. Conecta el Quest a la **misma red Wi-Fi** que el ordenador.
2. Ejecuta `pnpm dev` y copia la dirección `Network: https://<IP-LAN>:5173/` que muestra la consola.
3. En el **Navegador** del Quest abre esa dirección (con `https://` y el puerto `:5173`).
4. El certificado es autofirmado: acepta el aviso con **Avanzado → Continuar**.
5. Pulsa **ENTER VR**.

WebXR solo funciona en contextos seguros, por eso el servidor de desarrollo usa HTTPS
([`@vitejs/plugin-basic-ssl`](https://github.com/vitejs/vite-plugin-basic-ssl)).

### Problemas frecuentes

| Síntoma | Solución |
| --- | --- |
| La página no carga en el Quest (tiempo de espera) | El cortafuegos bloquea el puerto. Con firewalld: `sudo firewall-cmd --add-port=5173/tcp` (temporal); con ufw: `sudo ufw allow 5173/tcp`. |
| No aparece el botón ENTER VR / «VR NOT SUPPORTED» | Abriste la URL con `http://`; usa `https://`. En escritorio sin visor es normal. |
| El Quest y el PC no se ven | Comprueba que estén en la misma red y que el router no aísle clientes Wi-Fi. |

## Estructura

Cada clase se corresponde con una pieza de Unity, para que el port sea directo:

```
packages/pipes-core/                Lógica del antiguo puzzle de cables (sin usar en la escena actual) + tests
blender/                            Piezas del personaje y del espejo en OBJ para editarlas en Blender
apps/webxr/
  index.html                        Página y ayuda de escritorio
  src/main.ts                       Punto de entrada: new App().start()
  src/App.ts                        App: renderer, habitación, dimensiones, espejos, jugador, bucle, escritorio  [escena]
  src/core/Updatable.ts             update(dt) por frame                                                       [MonoBehaviour.Update]
  src/dimensions/
    Dimension.ts                    Dimensión: índice, nombre, color y capa de render                         [ScriptableObject + Layer]
    DimensionSet.ts                 Las tres dimensiones, ordenadas por profundidad
    DimensionMirror.ts              Espejo-portal: Reflector, marco, reflexión de poses, entrada y ondas      [componente Portal]
    WaterMirrorShader.ts            Shader del cristal: oleaje suave y ondas circulares                       [shader del material]
    LaserTracer.ts                  Rayo por dimensiones: rebotes, objetivos y pose aparente                  [Physics.Raycast]
  src/objects/
    DimensionalObject.ts            Base abstracta: algo que vive en una dimensión y puede cambiar de ella    [componente base]
    ShapeItem.ts                    Figura agarrable con física mínima y vuelos                               [Rigidbody]
    shapeCatalog.ts                 Qué figuras hay y en qué dimensión empiezan
    ItemManager.ts                  Agarrar, soltar, sacar de espejos, meter en ellos, reiniciar              [manager]
  src/scene/Room.ts                 Habitación compartida: suelo de damero, paredes, techo, luces, entorno
  src/scene/avatar.ts               Avatar: sigue cabeza y mandos con IK de dos huesos
  src/scene/models/                 Geometría procedural del personaje y del espejo (solo depende de three)
  src/input/
    controllers.ts                  Mandos: gatillo, rayo y reinicio con A/X
    RayLine.ts                      Línea del rayo con sus rebotes                                            [LineRenderer]
    snapTurn.ts                     Giro de 30° con el stick derecho
    teleport.ts                     Arco de teletransporte y área transitable
  scripts/export-blender.ts         Genera blender/ a partir de la geometría procedural
  test/dimensions.test.ts           Especificación de la mecánica: rayo, pose aparente, entrada en espejos
```

### Cómo funciona

- **Una dimensión = una capa de render.** La habitación (capa 0) es común a todas. Las figuras y el espejo de
  la dimensión k viven en la capa `10 + k`, en las mismas coordenadas de la habitación. La cámara del jugador ve
  la capa de la dimensión 0; la cámara de cada espejo ve la habitación, el avatar y la capa de la dimensión
  siguiente. Así el espejo del fondo muestra la dimensión 1, incluido su espejo, que a su vez muestra la 2.
- **Espejos anidados.** El espejo de la dimensión 1 se renderiza mientras se renderiza el del fondo, desde su
  cámara virtual: es ópticamente correcto y cada espejo solo se dibuja a una profundidad, así que no hay
  conflictos de texturas. Cuesta un render de la escena más por espejo y ojo; el interior va a media
  resolución.
- **Rayo.** Cada tramo pertenece a una dimensión y solo puede tocar sus figuras y su espejo. Como todas
  comparten las coordenadas de la habitación, el tramo rebotado viaja por el espacio real y chocar allí con una
  figura de la dimensión 1 equivale a tocar lo que se ve en el cristal.
- **Sacar.** La figura se lleva a su pose aparente: su pose reflejada en cada espejo del camino, del más
  interior al primero, es decir, donde se veía (detrás del cristal). Pasa a la dimensión 0 y vuela hacia la
  mano siguiendo el rayo desplegado, así que cruza el cristal justo por el punto de rebote. Mientras está
  detrás, la pared y el cristal la tapan.
- **Meter.** Una figura suelta que toca el cristal de un espejo de su dimensión pasa a la siguiente: su
  posición, orientación y velocidad se reflejan en el plano del cristal, así que sigue volando dentro del
  reflejo.
- **Agua.** El shader del cristal desplaza un poco las coordenadas con que lee el reflejo: unas senoides
  cruzadas para el oleaje y, por cada onda activa (hasta 4 por espejo), un anillo que se abre desde su centro.
  La onda de una figura que sale empieza con retraso, justo cuando la figura llega al cristal.
- **Rig del jugador.** La cámara y los mandos cuelgan de un grupo `player`; teletransportarse es mover ese
  grupo para que la cabeza (no el centro del espacio real) quede sobre el destino, y el giro de 30° lo rota
  alrededor de la cabeza para no desplazar al jugador.

## Flujo de ramas

```
feature|fix|hotfix|style|docu/*  ──PR (squash)──▶  dev  ──PR──▶  staging  ──PR──▶  main (tag de release)
```

Nunca se hace commit directo en `dev`, `staging` ni `main`.

La versión Unity del proyecto vive en el repositorio privado `vr-calculator-planet-unity`.
