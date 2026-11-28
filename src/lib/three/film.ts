// A film look for every 3D scene: the picture is rendered in high dynamic
// range, then tone-mapped with a filmic curve and graded like a feature film
// (slightly muted colour, cool shadows, warm highlights, gentle contrast),
// with a vignette and fine grain. It hooks the renderer, so scenes keep
// calling renderer.render() as usual. Browser only.

import * as THREE from "three";

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float exposure;
uniform float time;
uniform vec2 res;
varying vec2 vUv;

// ACES filmic (Narkowicz fit) with the usual input scale.
vec3 aces(vec3 x) {
  x *= 0.6;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb * exposure;
  c = aces(c);
  c = toSRGB(c);

  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // muted colour
  c = mix(vec3(l), c, 0.8);
  // split tone: teal-grey shadows, warm highlights
  c *= mix(vec3(0.93, 1.0, 1.05), vec3(1.05, 1.0, 0.93), smoothstep(0.15, 0.85, l));
  // gentle S-curve contrast, blacks lifted a touch like film stock
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.4);
  c = c * 0.965 + 0.012;

  // vignette
  vec2 d = vUv - 0.5;
  d.x *= res.x / res.y;
  c *= mix(0.6, 1.0, smoothstep(0.95, 0.28, length(d)));

  // grain
  c += (hash(vUv * res + fract(time) * 97.0) - 0.5) * 0.03;

  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export function addFilmLook(renderer: THREE.WebGLRenderer) {
  const raw = renderer.render.bind(renderer);
  const size = new THREE.Vector2();
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      tDiffuse: { value: rt.texture },
      exposure: { value: 1 },
      time: { value: 0 },
      res: { value: new THREE.Vector2(1, 1) },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let busy = false;

  renderer.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
    // Only the final picture goes through the film; shadow maps, sky
    // captures and other off-screen renders pass straight through.
    if (busy || renderer.getRenderTarget() !== null) return raw(scene, camera);
    busy = true;
    try {
      renderer.getDrawingBufferSize(size);
      if (rt.width !== size.x || rt.height !== size.y) rt.setSize(size.x, size.y);
      renderer.setRenderTarget(rt);
      raw(scene, camera);
      renderer.setRenderTarget(null);
      const u = mat.uniforms;
      u.exposure.value = renderer.toneMappingExposure;
      u.time.value = performance.now() / 1000;
      u.res.value.copy(size);
      raw(post, cam);
    } finally {
      busy = false;
    }
  };

  const dispose = renderer.dispose.bind(renderer);
  renderer.dispose = () => {
    rt.dispose();
    mat.dispose();
    dispose();
  };
}
