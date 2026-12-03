# vr-calculator-planet

Un puzzle de cables en realidad virtual que viaja entre cinco planetas inspirados en la estética de
*Factorio: Space Age*: **Nauvis, Vulcanus, Fulgora, Gleba y Aquilo**. Funciona en el navegador del Meta Quest
con WebXR + Three.js, y también en escritorio sin visor.

Los planetas usan cielos HDRI, texturas PBR y modelos reales de [Poly Haven](https://polyhaven.com) (CC0),
colocados de forma procedural. No usa ningún asset del juego.

![Vulcanus](docs/screenshots/vulcanus.png)

## Planetas

| | Planeta | Ambiente |
| --- | --- | --- |
| ![Nauvis](docs/screenshots/nauvis.png) | **Nauvis** | Pradera con césped que se mece, pinares, rocas con musgo, helechos y lagunas. |
| ![Vulcanus](docs/screenshots/vulcanus.png) | **Vulcanus** | Roca volcánica con grietas y lagunas de lava viva, volcanes, ceniza y brasas bajo un cielo rojizo. |
| ![Fulgora](docs/screenshots/fulgora.png) | **Fulgora** | Arena violácea en un mar de aceite, montones de chatarra oxidada, ruinas, pararrayos y relámpagos. |
| ![Gleba](docs/screenshots/gleba.png) | **Gleba** | Pantano brumoso de lodo y hojarasca con hongos pastel que se mecen, bulbos luminosos y esporas. |
| ![Aquilo](docs/screenshots/aquilo.png) | **Aquilo** | Isla nevada en un océano polar nocturno, témpanos e icebergs de hielo, nieve y aurora boreal. |

Los cielos de Vulcanus, Fulgora y Aquilo son HDRI terrestres teñidos al cargarlos: conservan las nubes y la
iluminación reales con un color alienígena.

## El puzzle

Un tablero de 6×6 tiles con trozos de cable: **recta, codo, T, cruz** y extremos sin salida. Gira los tiles
hasta que la corriente del generador **A** llegue a la lámpara **B**. Los tramos conectados a A se
iluminan mientras juegas; al cerrar el circuito la lámpara se enciende y el tablero se bloquea hasta
pulsar **NUEVO**. Cada puzzle se genera al azar y siempre tiene solución.

## Objetos

En el suelo, alrededor del punto de partida, hay cinco objetos que se pueden agarrar y lanzar: una llave
inglesa, un pato de goma, una manzana, una pelota de béisbol y un multímetro. Se conservan al viajar de
planeta; si uno sale de la zona de juego, reaparece en su sitio.

## Espejos y avatar

Junto al tablero hay un espejo de pie donde te ves como un personaje poligonal (cabeza, torsos, brazos,
antebrazos, manos-manopla con pulgar, muslos, piernas y pies) que copia tu cabeza y tus mandos; en VR el
cuerpo solo se ve en el reflejo. Hay cuatro espejos más de prueba: el rayo del mando **rebota** en el cristal
de cualquiera de ellos, así que puedes girar tiles o atraer objetos apuntando a su reflejo.

Las piezas del personaje y del espejo se exportan a Blender (`blender/`, ver `blender/LEEME.md`) con
`pnpm --filter @vrcalc/webxr export:blender`.

## Controles

### Meta Quest

| Entrada | Acción |
| --- | --- |
| Gatillo con la mano junto a un objeto | Agarrarlo (soltar el gatillo lo suelta o lo lanza) |
| Gatillo apuntando a un objeto | Agarrarlo a distancia: vuela hasta la mano |
| Gatillo apuntando a un tile | Girarlo 90° |
| Gatillo apuntando a **NUEVO** | Generar otro puzzle |
| Stick derecho a izquierda / derecha | Girar 30° |
| Stick hacia delante → soltar | Teletransportarse (arco verde = destino válido, rojo = fuera del área) |
| A / B / X / Y | Viajar a otro planeta |

Los cuatro botones llevan siempre a los **cuatro planetas donde no estás**, así que cambian según el planeta
actual. Para saber a dónde lleva cada uno, gira el mando con los botones hacia ti: aparece sobre cada botón
una etiqueta «Ir a \<planeta\>».

![Etiquetas sobre los botones del mando](docs/screenshots/controller-labels.png)

El movimiento está limitado a un círculo de 3 m alrededor del tablero; si caminas físicamente fuera de
él, la escena te devuelve al borde.

### Escritorio

| Entrada | Acción |
| --- | --- |
| Arrastrar | Orbitar la cámara |
| Clic en un tile / en NUEVO | Girar el tile / nuevo puzzle (tecla `n` también) |
| Clic en el suelo | Moverse dentro del área |
| Teclas `a` `b` `x` `y` | Viajar (la barra inferior muestra a dónde lleva cada una) |

Agarrar objetos y el giro de 30° solo existen en VR.

## Puesta en marcha

Requisitos: Node.js 20+ y [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev           # servidor HTTPS en https://localhost:5173 y en la IP de tu red local
pnpm test          # tests de la lógica del puzzle (vitest)
pnpm typecheck     # comprobación de tipos de todo el monorepo
pnpm build         # build de producción en apps/webxr/dist
pnpm assets        # vuelve a descargar los assets de Poly Haven (ya incluidos en el repo)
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

```
packages/pipes-core/             Lógica pura del puzzle: piezas, generador resoluble y corriente + tests vitest
scripts/fetch-assets.mjs         Descarga (y recomprime) los assets CC0 de Poly Haven
blender/                         Piezas del personaje y del espejo en OBJ para editarlas en Blender
apps/webxr/
  index.html                     Página, ayuda y barra de destinos de escritorio
  src/main.ts                    Arranque: renderer, rig del jugador, bucle y modo escritorio
  public/assets/                 HDRI, texturas PBR y modelos glTF (ver CREDITS.md)
  scripts/export-blender.ts      Genera blender/ a partir de la geometría procedural
  src/scene/pipesBoard.ts        Tablero 3D del puzzle enlazado a pipes-core
  src/scene/models/              Geometría procedural del personaje y del espejo (solo depende de three)
  src/scene/avatar.ts            Avatar: sigue cabeza y mandos con IK de dos huesos
  src/scene/mirror.ts            Espejo (Reflector) con marco, soporte y resolución ajustada al ojo
  src/scene/worlds/
    types.ts                     Planetas, nombres, colores y orden de botones
    assets.ts                    Carga de HDRI (con tinte), materiales PBR y modelos instanciados
    common.ts                    Terreno curvo, rocas, agua, sol con sombras, partículas y liberación de memoria
    nauvis.ts … aquilo.ts        Un generador por planeta
    worldManager.ts              Planeta activo, viaje con fundido a negro y mapeo de botones
  src/input/
    controllers.ts               Mandos: gatillo (agarrar / girar tiles), rayo y botones A/B/X/Y
    reflectiveRay.ts             Trazado del rayo con rebotes en los espejos
    grabbables.ts                Objetos agarrables: agarre cercano y a distancia, lanzamiento y caída
    snapTurn.ts                  Giro de 30° con el stick derecho
    teleport.ts                  Arco de teletransporte y área transitable
    buttonLabels.ts              Etiquetas «Ir a <planeta>» sobre los botones del mando
```

### Cómo funciona

- **Mundos.** Cada planeta es una función asíncrona que descarga sus assets y construye un `THREE.Group` con
  su terreno, decorado y luces, más un `update(dt)` para lo animado. `WorldManager` carga el nuevo durante el
  fundido a negro y destruye el anterior (liberando geometrías, materiales y texturas). Los objetos repetidos
  (árboles, rocas, chatarra, hongos, icebergs) usan `InstancedMesh` para mantener los 72 fps del Quest.
- **Cielo e iluminación.** El HDRI hace de fondo y de luz ambiental con reflejos. Al cargarlo se busca su
  píxel más brillante para orientar el sol (que proyecta sombras solo en ~18 m alrededor del jugador) y se
  promedia el horizonte para dar a la niebla el mismo color que el cielo. El agua no usa el `Water` de
  three.js (renderiza la escena dos veces): es un material que refleja el HDRI con un mapa de normales que
  se desplaza.
- **Assets.** Los árboles de Poly Haven tienen millones de polígonos, así que los pinos se generan en código
  con la corteza real; las rocas son icosaedros deformados con ruido y textura PBR. Los JPG se recomprimen a
  calidad 80 (`pnpm assets` lo hace si hay ImageMagick): ~35 MB en total.
- **Puzzle.** `pipes-core` traza un camino aleatorio de A a B (DFS sesgado hacia B para que no serpentee por
  todo el tablero), elige recta o codo según entrada y salida, convierte algunos tramos en T, rellena el resto
  con piezas señuelo y gira todo al azar. La corriente es un BFS desde A que solo cruza conexiones mutuas.
- **Terreno.** Una malla con curvatura de planeta de 500 m de radio: el horizonte queda a unos 40 m y se nota
  la curva sin esconder los elementos lejanos. El centro es plano en `y = 0` para el teletransporte.
- **Rig del jugador.** La cámara y los mandos cuelgan de un grupo `player`; teletransportarse es mover ese
  grupo para que la cabeza (no el centro del espacio real) quede sobre el destino, y el giro de 30° lo rota
  alrededor de la cabeza para no desplazar al jugador.
- **Objetos.** Al agarrar, el objeto pasa a ser hijo del grip conservando su pose; al soltarlo hereda la
  velocidad media de la mano de los últimos frames y cae con una física mínima (gravedad, botes, fricción)
  contra el suelo plano, enderezándose al posarse.
- **Etiquetas.** Se anclan al centro real de cada botón del modelo 3D del mando (perfiles de
  [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles)), con posiciones medidas del
  Touch Plus como respaldo. Solo se muestran si el mando está cerca del centro de la mirada y con su cara
  superior hacia los ojos.

- **Espejos.** Cada espejo es un `Reflector` que vuelve a renderizar la escena desde el ojo reflejado, con una
  textura del tamaño del ojo (el reflejo se proyecta sobre todo el campo de visión). Un espejo visto dentro de
  otro no renderiza su propio reflejo: se pinta como cristal plateado. El avatar vive en una capa que la cámara
  del jugador desactiva en VR y la del espejo sí ve.

## Flujo de ramas

```
feature|fix|hotfix|style|docu/*  ──PR (squash)──▶  dev  ──PR──▶  staging  ──PR──▶  main (tag de release)
```

Nunca se hace commit directo en `dev`, `staging` ni `main`.

## Aviso

Proyecto personal y no oficial. *Factorio* y los nombres de sus planetas pertenecen a Wube Software; este
proyecto no está afiliado ni respaldado por ellos. Solo toma inspiración de su ambientación: el contenido
visual se genera por código o procede de Poly Haven (CC0), ver
[`apps/webxr/public/assets/CREDITS.md`](apps/webxr/public/assets/CREDITS.md).

La versión Unity del proyecto vive en el repositorio privado `vr-calculator-planet-unity`.
