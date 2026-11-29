# vr-calculator-planet

Calculadora VR gigante (≈2 m) que viaja entre 5 planetas inspirados en la estética de Factorio: Space Age
(Nauvis, Vulcanus, Fulgora, Gleba y Aquilo), hecha con WebXR + Three.js. Todo el arte es procedural.
Monorepo pnpm. La versión Unity vive en el repo privado `vr-calculator-planet-unity`.

## Estructura
| Ruta | Contenido |
| --- | --- |
| `packages/calculator-core` | Lógica de la calculadora (TS puro) + tests vitest |
| `apps/webxr` | App WebXR (Vite + Three.js) |

## Uso
```bash
pnpm install
pnpm test          # tests de la lógica
pnpm dev           # https://<IP-LAN>:5173 → abrir en el navegador del Quest → ENTER VR
pnpm build         # build de producción en apps/webxr/dist
```

## Controles
| Entrada | Acción |
| --- | --- |
| Gatillo + rayo | Pulsar tecla |
| A / B / X / Y | Viajar a otro planeta (cada botón lleva a uno de los 4 planetas donde no estás) |
| Stick hacia delante → soltar | Teletransporte dentro de un círculo de 3 m alrededor de la calculadora |

Al mirar un mando con los botones hacia ti aparece sobre cada botón la etiqueta «Ir a <planeta>».

En escritorio: arrastrar para orbitar, clic o teclado para la calculadora, clic en el suelo para moverse,
letras A/B/X/Y para viajar (la barra inferior muestra a dónde lleva cada una).

## Reglas de la calculadora
- Operaciones `+ - × ÷`, evaluación secuencial (`2 + 3 × 4 = 20`).
- Máximo 6 dígitos: teclear el séptimo → `ERROR`; resultado con más de 6 dígitos enteros → `ERROR`.
- División entre 0 → `ERROR`. Los decimales se recortan a 6 dígitos totales (`10 ÷ 3 = 3.33333`).
- `C` limpia (también tras `ERROR`).

## Ramas
`feature|fix|hotfix|style|docu/*` → PR (squash) → `dev` → PR → `staging` → PR → `main` (tag de release).
