import * as THREE from "three";

/** Ondas circulares simultáneas que admite cada espejo. */
export const MAX_RIPPLES = 4;
/** Segundos que dura una onda hasta desvanecerse. */
export const RIPPLE_LIFE = 2.2;

/**
 * Shader del cristal como superficie de agua: desplaza ligeramente dónde se lee el reflejo (sin teñirlo),
 * con un oleaje suave constante y ondas circulares que se abren desde los puntos donde algo cruza.
 * Sustituye al `Reflector.ReflectorShader` de three y mantiene sus uniforms (`color`, `tDiffuse`, `textureMatrix`).
 */
export const WaterMirrorShader = {
  name: "WaterMirrorShader",

  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    time: { value: 0 },
    // xy = centro en coordenadas locales del cristal (metros), z = instante de inicio; z muy negativo = libre.
    ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector3(0, 0, -1e3)) },
  },

  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vLocal;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vLocal = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,

  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec3 ripples[${MAX_RIPPLES}];
    varying vec4 vUv;
    varying vec2 vLocal;

    #include <logdepthbuf_pars_fragment>

    // Oleaje: desplazamiento máximo ~0.15 % de la pantalla, lo justo para que parezca agua sin dejar de ver a través
    // (en el espejo anidado se suma al del espejo exterior, así que más se notaría como cristal deformado).
    const float SWELL = 0.001;
    // Ondas: velocidad (m/s), anchura del frente (m), longitud de onda y fuerza del desplazamiento.
    const float RIPPLE_SPEED = 0.9;
    const float RIPPLE_WIDTH = 0.14;
    const float RIPPLE_FREQ = 28.0;
    const float RIPPLE_STRENGTH = 0.014;
    const float RIPPLE_LIFE = ${RIPPLE_LIFE.toFixed(2)};

    float blendOverlay(float base, float blend) {
      return base < 0.5 ? (2.0 * base * blend) : (1.0 - 2.0 * (1.0 - base) * (1.0 - blend));
    }

    vec3 blendOverlay(vec3 base, vec3 blend) {
      return vec3(blendOverlay(base.r, blend.r), blendOverlay(base.g, blend.g), blendOverlay(base.b, blend.b));
    }

    void main() {
      #include <logdepthbuf_fragment>

      // Varias senoides cruzadas a distinta velocidad: un patrón que no se repite a simple vista.
      vec2 p = vLocal;
      vec2 offset = vec2(
        sin(p.y * 3.0 + time * 1.1) + 0.5 * sin((p.x + p.y) * 5.0 - time * 1.4),
        cos(p.x * 3.5 - time * 0.9) + 0.5 * cos((p.x - p.y) * 4.5 + time * 1.2)
      ) * SWELL;

      for (int i = 0; i < ${MAX_RIPPLES}; i++) {
        float age = time - ripples[i].z;
        if (age < 0.0 || age > RIPPLE_LIFE) continue;
        vec2 toPixel = p - ripples[i].xy;
        float dist = length(toPixel);
        float front = dist - age * RIPPLE_SPEED;
        // Anillo que se abre y se apaga: gaussiana alrededor del frente, modulada por una senoide.
        float ring = exp(-front * front / (RIPPLE_WIDTH * RIPPLE_WIDTH)) * sin(front * RIPPLE_FREQ);
        float fade = 1.0 - age / RIPPLE_LIFE;
        offset += (toPixel / max(dist, 1e-3)) * ring * fade * fade * RIPPLE_STRENGTH;
      }

      vec2 uv = vUv.xy / vUv.w + offset;
      vec4 base = texture2D(tDiffuse, clamp(uv, 0.001, 0.999));
      gl_FragColor = vec4(blendOverlay(base.rgb, color), 1.0);

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};
