# vr-calculator-planet

Una calculadora gigante (≈2 m) en realidad virtual que viaja entre cinco planetas inspirados en la estética
de *Factorio: Space Age*: **Nauvis, Vulcanus, Fulgora, Gleba y Aquilo**. Funciona en el navegador del
Meta Quest con WebXR + Three.js, y también en escritorio sin visor.

Todo el arte es procedural y low-poly, generado en código: no usa assets, texturas ni modelos del juego.

![Vulcanus](docs/screenshots/vulcanus.png)

## Planetas

| | Planeta | Ambiente |
| --- | --- | --- |
| ![Nauvis](docs/screenshots/nauvis.png) | **Nauvis** | Praderas verdes, bosque bajo, charcas y nubes que derivan con el viento. |
| ![Vulcanus](docs/screenshots/vulcanus.png) | **Vulcanus** | Basalto negro con grietas y lagunas de lava que palpitan, volcanes, ceniza y brasas. |
| ![Fulgora](docs/screenshots/fulgora.png) | **Fulgora** | Isla violeta en un mar de aceite, chatarra, ruinas, pararrayos y tormentas eléctricas. |
| ![Gleba](docs/screenshots/gleba.png) | **Gleba** | Pantano brumoso con hongos pastel que se mecen, bulbos luminosos y esporas. |
| ![Aquilo](docs/screenshots/aquilo.png) | **Aquilo** | Isla de hielo en un océano polar, témpanos, icebergs, nieve y aurora boreal. |

## Controles

### Meta Quest

| Entrada | Acción |
| --- | --- |
| Gatillo + rayo | Pulsar una tecla de la calculadora |
| A / B / X / Y | Viajar a otro planeta |
| Stick hacia delante → soltar | Teletransportarse (arco verde = destino válido, rojo = fuera del área) |

Los cuatro botones llevan siempre a los **cuatro planetas donde no estás**, así que cambian según el planeta
actual. Para saber a dónde lleva cada uno, gira el mando con los botones hacia ti: aparece sobre cada botón
una etiqueta «Ir a \<planeta\>».

![Etiquetas sobre los botones del mando](docs/screenshots/controller-labels.png)

El movimiento está limitado a un círculo de 3 m alrededor de la calculadora; si caminas físicamente fuera de
él, la escena te devuelve al borde.

### Escritorio

| Entrada | Acción |
| --- | --- |
| Arrastrar | Orbitar la cámara |
| Clic en una tecla / teclado (`0-9 + - * / Enter Esc`) | Usar la calculadora |
| Clic en el suelo | Moverse dentro del área |
| Teclas `a` `b` `x` `y` | Viajar (la barra inferior muestra a dónde lleva cada una) |

## Reglas de la calculadora

- Operaciones `+ - × ÷` con evaluación secuencial (`2 + 3 × 4 = 20`).
- Máximo 6 dígitos: teclear el séptimo da `ERROR`, y un resultado con más de 6 dígitos enteros también.
- División entre 0 → `ERROR`. Los decimales se recortan a 6 dígitos en total (`10 ÷ 3 = 3.33333`).
- `C` limpia la pantalla, también después de un `ERROR`.

## Puesta en marcha

Requisitos: Node.js 20+ y [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev           # servidor HTTPS en https://localhost:5173 y en la IP de tu red local
pnpm test          # tests de la lógica de la calculadora (vitest)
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

```
packages/calculator-core/        Lógica pura de la calculadora (TypeScript) + tests vitest
apps/webxr/
  index.html                     Página, ayuda y barra de destinos de escritorio
  src/main.ts                    Arranque: renderer, rig del jugador, bucle y modo escritorio
  src/scene/calculator.ts        Calculadora 3D enlazada a calculator-core
  src/scene/worlds/
    types.ts                     Planetas, nombres, colores y orden de botones
    common.ts                    Terreno curvo, instancing, partículas, cielo y liberación de memoria
    nauvis.ts … aquilo.ts        Un generador procedural por planeta
    worldManager.ts              Planeta activo, viaje con fundido a negro y mapeo de botones
  src/input/
    controllers.ts               Mandos: rayo para pulsar teclas y botones A/B/X/Y
    teleport.ts                  Arco de teletransporte y área transitable
    buttonLabels.ts              Etiquetas «Ir a <planeta>» sobre los botones del mando
```

### Cómo funciona

- **Mundos.** Cada planeta es una función que construye un `THREE.Group` con su terreno, decorado, luces,
  cielo y niebla, más un `update(dt)` para lo animado. `WorldManager` destruye el mundo anterior (liberando
  geometrías, materiales y texturas) y construye el nuevo durante el fundido a negro. Los objetos repetidos
  (árboles, chatarra, hongos, icebergs) usan `InstancedMesh` para mantener los 72 fps del Quest.
- **Terreno.** Una malla con curvatura de planeta de 500 m de radio: el horizonte queda a unos 40 m y se nota
  la curva sin esconder los elementos lejanos. El centro es plano en `y = 0` para el teletransporte.
- **Rig del jugador.** La cámara y los mandos cuelgan de un grupo `player`; teletransportarse es mover ese
  grupo para que la cabeza (no el centro del espacio real) quede sobre el destino.
- **Etiquetas.** Se anclan al centro real de cada botón del modelo 3D del mando (perfiles de
  [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles)), con posiciones medidas del
  Touch Plus como respaldo. Solo se muestran si el mando está cerca del centro de la mirada y con su cara
  superior hacia los ojos.

## Flujo de ramas

```
feature|fix|hotfix|style|docu/*  ──PR (squash)──▶  dev  ──PR──▶  staging  ──PR──▶  main (tag de release)
```

Nunca se hace commit directo en `dev`, `staging` ni `main`.

## Aviso

Proyecto personal y no oficial. *Factorio* y los nombres de sus planetas pertenecen a Wube Software; este
proyecto no está afiliado ni respaldado por ellos. Solo toma inspiración de su ambientación: todo el
contenido visual se genera por código.

La versión Unity del proyecto vive en el repositorio privado `vr-calculator-planet-unity`.
