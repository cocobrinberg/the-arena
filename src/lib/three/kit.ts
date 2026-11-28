// Shared 3D pieces for the map and the fights: the animated human model,
// trees, rocks, grass, mountains, sky and lighting. Browser only.

import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import type { WeaponId } from "@/lib/game";
import { RealBody, loadPeopleModels, peopleModels } from "./people";
import { addFilmLook } from "./film";

// ------------------------------------------------------------ noise

function hash3(x: number, y: number, z: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
}
const smooth = (t: number) => t * t * (3 - 2 * t);
// Smooth value noise in 0..1.
export function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf),
    l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf,
  );
}
export function fbm(x: number, y: number, z: number, octaves = 4) {
  let s = 0, a = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    s += a * noise3(x * f, y * f, z * f);
    norm += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}
// Tileable 2D noise (period p cells) for textures.
function tileNoise(x: number, y: number, p: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const c = (dx: number, dy: number) => hash3(((xi + dx) % p + p) % p, ((yi + dy) % p + p) % p, seed);
  const a = c(0, 0) + (c(1, 0) - c(0, 0)) * xf;
  const b = c(0, 1) + (c(1, 1) - c(0, 1)) * xf;
  return a + (b - a) * yf;
}
function tileFbm(u: number, v: number, base: number, seed: number) {
  let s = 0, a = 0.5, p = base, norm = 0;
  for (let i = 0; i < 5; i++) {
    s += a * tileNoise(u * p, v * p, p, seed + i);
    norm += a;
    a *= 0.5;
    p *= 2;
  }
  return s / norm;
}

// ------------------------------------------------------------ textures

// The grass photo, toned down from bright lawn to wild, uneven ground with
// dry and bare patches. Drawn into a canvas so every copy updates on load.
let grassCanvas: HTMLCanvasElement | null = null;
const grassCopies: THREE.Texture[] = [];
function buildGrassCanvas() {
  const S = 1024;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#4d5a34";
  c.fillRect(0, 0, S, S);
  const img = new Image();
  img.onload = () => {
    c.filter = "saturate(0.62) brightness(0.86) contrast(1.06) hue-rotate(-10deg)";
    c.drawImage(img, 0, 0, S, S);
    c.filter = "none";
    // Large soft patches of dry grass and bare earth, tiled so the texture still wraps.
    const data = c.getImageData(0, 0, S, S);
    const d = data.data;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const u = x / S, v = y / S;
        const dry = Math.max(0, tileFbm(u, v, 3, 11) - 0.52) * 2.6;
        const bare = Math.max(0, tileFbm(u, v, 5, 29) - 0.64) * 3.2;
        const shade = 0.88 + tileFbm(u, v, 8, 47) * 0.24;
        const i = (y * S + x) * 4;
        let r = d[i], g = d[i + 1], b = d[i + 2];
        r += (150 - r) * Math.min(0.55, dry);
        g += (138 - g) * Math.min(0.55, dry);
        b += (82 - b) * Math.min(0.55, dry);
        r += (98 - r) * Math.min(0.75, bare);
        g += (80 - g) * Math.min(0.75, bare);
        b += (58 - b) * Math.min(0.75, bare);
        d[i] = r * shade;
        d[i + 1] = g * shade;
        d[i + 2] = b * shade;
      }
    c.putImageData(data, 0, 0);
    for (const t of grassCopies) t.needsUpdate = true;
  };
  img.src = "/textures/grass.jpg";
  return cv;
}
export function grassTexture(repeat: number) {
  grassCanvas ??= buildGrassCanvas();
  const t = new THREE.CanvasTexture(grassCanvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  grassCopies.push(t);
  return t;
}

// Packed earth with grit and small stones, made from noise.
let dirtCanvas: HTMLCanvasElement | null = null;
export function dirtTexture(repeat: number) {
  if (!dirtCanvas) {
    const S = 512;
    dirtCanvas = document.createElement("canvas");
    dirtCanvas.width = dirtCanvas.height = S;
    const c = dirtCanvas.getContext("2d")!;
    const img = c.createImageData(S, S);
    const d = img.data;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const u = x / S, v = y / S;
        const n = tileFbm(u, v, 6, 3);
        const fine = tileNoise(u * 128, v * 128, 128, 9);
        const k = 0.72 + n * 0.45 + (fine - 0.5) * 0.18;
        const i = (y * S + x) * 4;
        d[i] = 122 * k;
        d[i + 1] = 101 * k;
        d[i + 2] = 76 * k;
        d[i + 3] = 255;
      }
    c.putImageData(img, 0, 0);
    let s = 5;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * S, y = rnd() * S, r = 0.6 + rnd() * 2.2;
      const l = 70 + rnd() * 90;
      c.fillStyle = `rgba(${l},${l * 0.93},${l * 0.85},${0.5 + rnd() * 0.4})`;
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        c.beginPath();
        c.ellipse(x + ox, y + oy, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(dirtCanvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  return t;
}

// ------------------------------------------------------------ renderer + sky

export function makeRenderer(canvas: HTMLCanvasElement, alpha = false) {
  // No canvas antialiasing: the film pass renders into its own multisampled buffer.
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha, powerPreference: "high-performance" });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.9;
  r.outputColorSpace = THREE.SRGBColorSpace;
  addFilmLook(r);
  return r;
}

type SkyMode = "day" | "night" | "dusk" | "overcast";
const SKIES: Record<SkyMode, {
  elev: number; az: number; turb: number; ray: number; fog: string; sun: number; sunI: number;
  hemiSky: number; hemiGround: number; hemiI: number; bg: number; env: number;
}> = {
  day: { elev: 38, az: 0.4, turb: 2.4, ray: 1.4, fog: "#a3b6c6", sun: 0xfff0dc, sunI: 2.4, hemiSky: 0xcfdff0, hemiGround: 0x4f4636, hemiI: 0.3, bg: 0.5, env: 0.4 },
  dusk: { elev: 5, az: -0.6, turb: 7, ray: 2.6, fog: "#caa184", sun: 0xffb36b, sunI: 2.2, hemiSky: 0xf2c9a8, hemiGround: 0x4a3a2c, hemiI: 0.35, bg: 0.6, env: 0.6 },
  overcast: { elev: 48, az: 0.2, turb: 16, ray: 0.5, fog: "#a9adad", sun: 0xeef0f0, sunI: 1.2, hemiSky: 0xdfe4e8, hemiGround: 0x55524a, hemiI: 0.6, bg: 0.42, env: 0.75 },
  night: { elev: 0, az: 0, turb: 0, ray: 0, fog: "#0e1424", sun: 0xa9bcff, sunI: 1.3, hemiSky: 0x4a5c8c, hemiGround: 0x0c0e14, hemiI: 0.9, bg: 1, env: 1.4 },
};

// A physically based sky (scattering, haze, a hazy horizon) used as the
// background and as soft image-based light, plus a sun that casts shadows.
// Night gets a dark gradient instead. Pass the renderer for the sky; without
// one, a plain gradient is used.
export function addLighting(scene: THREE.Scene, mode: SkyMode, shadowSize: number, renderer?: THREE.WebGLRenderer) {
  const cfg = SKIES[mode];
  if (mode !== "night" && renderer) {
    const skyScene = new THREE.Scene();
    const sky = new Sky();
    sky.scale.setScalar(1000);
    // Drop the sun's disc: it is thousands of times brighter than the sky,
    // and baked into the ambient light it washes every colour out. The
    // directional light below stands in for it.
    sky.material.fragmentShader = sky.material.fragmentShader.replace("19000.0", "0.0");
    const u = sky.material.uniforms;
    u.turbidity.value = cfg.turb;
    u.rayleigh.value = cfg.ray;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    // Put the sun behind the cameras (they look toward -Z) so its disc stays off screen.
    u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - cfg.elev), cfg.az);
    skyScene.add(sky);
    const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    new THREE.CubeCamera(1, 2000, rt).update(renderer, skyScene);
    scene.background = rt.texture;
    scene.backgroundIntensity = cfg.bg;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromCubemap(rt.texture).texture;
    scene.environmentIntensity = cfg.env;
    pm.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  } else {
    const grad = mode === "night" ? ["#02040b", "#0b1224", "#1b2540"] : ["#6f93b8", "#a9c0d4", "#d2dbe0"];
    const cv = document.createElement("canvas");
    cv.width = 4;
    cv.height = 256;
    const c = cv.getContext("2d")!;
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, grad[0]);
    g.addColorStop(0.42, grad[1]);
    g.addColorStop(0.5, grad[2]);
    g.addColorStop(1, mode === "night" ? "#06080e" : "#5d6458");
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = tex;
    if (renderer) {
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromEquirectangular(tex).texture;
      scene.environmentIntensity = cfg.env;
      pm.dispose();
    }
  }
  scene.fog = new THREE.Fog(cfg.fog, shadowSize * 2.2, shadowSize * 7);

  const hemi = new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, renderer ? cfg.hemiI : cfg.hemiI * 2.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(cfg.sun, cfg.sunI);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = sun.shadow.camera;
  s.left = s.bottom = -shadowSize;
  s.right = s.top = shadowSize;
  s.near = 1;
  s.far = shadowSize * 8;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  return { sun, hemi };
}

// ------------------------------------------------------------ people
//
// Ordinary-looking people: a shaped torso and tapered limbs (lathed like a
// tailor's dummy), a face with eyes, brows, nose and ears, hair, a shirt,
// belt, trousers and shoes, varied per person. The figure faces +Z, so a
// facing angle of atan2(dx, dz) points it where it's going. Walking, running
// and the combat poses are animated by hand, so no model file needs to load.

export type Look = {
  skin: string;
  hair: string;
  hairStyle: number; // 0 short, 1 long, 2 ponytail, 3 buzz, 4 bun, 5 curly
  shirt: string;
  pants: string;
  shoes: string;
  sleeves: boolean; // long sleeves
  build: number; // shoulder/torso width, ~0.9..1.12
  tall: number; // height multiplier, ~0.94..1.06
};

const SKINS = ["#f1d0b4", "#e8bf9e", "#dcab86", "#c99068", "#ad744d", "#8e5a3a", "#6e4229", "#523120"];
const HAIRS = ["#15100c", "#24180f", "#3a2717", "#553620", "#6f4a2a", "#9a7046", "#c2a274", "#7d7b78", "#4e1f14"];
const PANTS = ["#2d3546", "#3a4558", "#24262b", "#47402f", "#585040", "#3a3e35", "#54473a", "#5d5f5a"];
const SHOES = ["#2a211b", "#3a2c21", "#181818", "#54402f", "#5c5a57"];
const FABRIC = ["#7d7768", "#686258", "#958c7b", "#4e4a43", "#7a6f5f", "#5b6064"];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// A look for a person, from any string (a tribute id, say), with their shirt
// in a muted, worn version of their colour.
export function lookFor(seed: string, color: string): Look {
  let h = hash(seed) || 1;
  const r = () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0;
    h = (h + 0x6d2b79f5) >>> 0;
    return h / 4294967296;
  };
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const shirt = new THREE.Color(color).lerp(new THREE.Color(pick(FABRIC)), 0.45 + r() * 0.2);
  return {
    skin: pick(SKINS),
    hair: pick(HAIRS),
    hairStyle: Math.floor(r() * 6),
    shirt: "#" + shirt.getHexString(),
    pants: pick(PANTS),
    shoes: pick(SHOES),
    sleeves: r() < 0.55,
    build: 0.92 + r() * 0.18,
    tall: 0.95 + r() * 0.1,
  };
}

// A solid of revolution around Y from [radius, y] pairs (top to bottom).
function lathe(profile: [number, number][], segs = 14) {
  // three.js wants the profile bottom to top, or the faces turn inside out.
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), segs);
}

type Geos = Record<
  "ball" | "lowball" | "cap" | "box" | "neck" | "curls" | "torso" | "pelvis" | "belt" | "thigh" | "shin" | "upper" | "fore" | "sleeve" | "collar" | "shoe",
  THREE.BufferGeometry
>;
let geo: Geos | null = null;
function geos(): Geos {
  geo ??= {
    ball: new THREE.SphereGeometry(1, 20, 14),
    lowball: new THREE.SphereGeometry(1, 10, 8),
    cap: new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    box: new THREE.BoxGeometry(1, 1, 1),
    neck: new THREE.CylinderGeometry(1, 1.1, 1, 12),
    curls: new THREE.IcosahedronGeometry(1, 2),
    // radius, height (metres, for a 1.75 m person)
    torso: lathe([[0, 0.54], [0.055, 0.535], [0.12, 0.505], [0.158, 0.47], [0.168, 0.43], [0.166, 0.37], [0.152, 0.28], [0.136, 0.18], [0.138, 0.08], [0.146, 0.0], [0.14, -0.03], [0, -0.04]], 18),
    pelvis: lathe([[0, 0.07], [0.14, 0.07], [0.152, 0.02], [0.146, -0.05], [0.12, -0.1], [0.06, -0.12], [0, -0.12]], 18),
    belt: lathe([[0.143, 0.022], [0.149, 0.012], [0.149, -0.012], [0.143, -0.022]], 18),
    thigh: lathe([[0, 0.03], [0.07, 0.02], [0.086, -0.04], [0.082, -0.14], [0.072, -0.28], [0.06, -0.4], [0.054, -0.44], [0, -0.46]]),
    shin: lathe([[0, 0.03], [0.054, 0.015], [0.058, -0.06], [0.055, -0.16], [0.046, -0.3], [0.042, -0.4], [0, -0.43]]),
    upper: lathe([[0, 0.02], [0.045, 0.005], [0.05, -0.06], [0.044, -0.18], [0.038, -0.27], [0, -0.3]]),
    fore: lathe([[0, 0.02], [0.039, 0.0], [0.041, -0.06], [0.034, -0.17], [0.027, -0.25], [0, -0.27]]),
    sleeve: lathe([[0, 0.035], [0.04, 0.03], [0.051, 0.015], [0.053, -0.06], [0.049, -0.14], [0.046, -0.15], [0, -0.16]]),
    collar: new THREE.TorusGeometry(1, 0.22, 6, 18),
    shoe: lathe([[0, 0.5], [0.6, 0.42], [0.95, 0.1], [1, -0.2], [0.9, -0.45], [0, -0.5]], 12),
  };
  return geo;
}

// A soft round shadow under each person, so they sit on the ground.
let blobTex: THREE.Texture | null = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const c = cv.getContext("2d")!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(0.5, "rgba(0,0,0,0.25)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(cv);
  return blobTex;
}

export type PoseOpts = {
  swing?: number;
  windup?: boolean;
  block?: boolean;
  hurt?: boolean;
  dead?: number;
  crouch?: number;
  wave?: number; // 0..1 right hand raised and waving
  reach?: number; // 0..1 right hand reaching forward and down (into a bowl)
  raise?: number; // 0..1 right hand straight up (volunteering)
  salute?: number; // 0..1 the silent salute: left hand raised high, three fingers up
};

export class Human {
  root = new THREE.Group();
  private body = new THREE.Group();
  private hips = new THREE.Group();
  private spine = new THREE.Group();
  private head = new THREE.Group();
  private legs: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private elbows: THREE.Group[] = [];
  private weaponHolder = new THREE.Group();
  private weapon: string | null = null;
  private scaleM: number;
  private speed = 0;
  private want = 0;
  private phase = Math.random() * 6;
  private clock = Math.random() * 10;
  ring: THREE.Mesh;
  private blob: THREE.Mesh;
  private mats: THREE.MeshStandardMaterial[] = [];
  private real: RealBody | null = null;
  private disposed = false;
  private height: number;
  private seedN: number;
  readonly look: Look;

  // real: use a rigged, realistic character (once the models have loaded;
  // until then, and for big crowds or costumes, the simple figure is used).
  constructor(color: string, height: number, seed: string = color + Math.random(), look: Partial<Look> = {}, real = true) {
    this.height = height;
    this.seedN = hash(seed);
    this.look = { ...lookFor(seed, color), ...look };
    const L = this.look;
    const g = geos();
    const cloth = (c: string, rough = 0.92) => {
      const base = new THREE.Color(c);
      const m = new THREE.MeshStandardMaterial({ color: base, roughness: rough });
      this.mats.push(m);
      return m;
    };
    const plain = (c: string, rough = 0.8, metal = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
      this.mats.push(m);
      return m;
    };
    const skinC = new THREE.Color(L.skin);
    const skin = new THREE.MeshStandardMaterial({ color: skinC, roughness: 0.6 });
    this.mats.push(skin);
    const lips = plain("#" + skinC.clone().lerp(new THREE.Color("#8e4a48"), 0.35).getHexString(), 0.5);
    const hair = plain(L.hair, 0.75);
    const shirt = cloth(L.shirt);
    const pants = cloth(L.pants, 0.95);
    const shoes = plain(L.shoes, 0.55);
    const sole = plain("#1d1b19", 0.9);
    const leather = plain("#2e241c", 0.5);
    const buckle = plain("#a39883", 0.35, 0.8);
    const white = plain("#d9d1c8", 0.35);
    const iris = plain(["#3b2a1d", "#2c3b4a", "#3e4a2c", "#1b1512"][hash(seed) % 4], 0.2);
    const part = (
      parent: THREE.Object3D, geom: THREE.BufferGeometry, m: THREE.Material,
      pos: [number, number, number], scl: [number, number, number], rot?: [number, number, number], shadow = true,
    ) => {
      const mesh = new THREE.Mesh(geom, m);
      mesh.position.set(...pos);
      mesh.scale.set(...scl);
      if (rot) mesh.rotation.set(...rot);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const b = L.build;
    this.root.add(this.body);
    this.body.add(this.hips);
    this.hips.position.y = 0.92;
    part(this.hips, g.pelvis, pants, [0, 0, 0], [b, 1, 0.68]);
    part(this.hips, g.belt, leather, [0, 0.055, 0], [b, 1, 0.7]);
    part(this.hips, g.box, buckle, [0, 0.055, 0.103], [0.045, 0.03, 0.01], undefined, false);
    for (const side of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(0.088 * side * b, -0.03, 0);
      this.hips.add(leg);
      part(leg, g.thigh, pants, [0, 0, 0], [1, 1, 1.05]);
      const knee = new THREE.Group();
      knee.position.y = -0.42;
      leg.add(knee);
      part(knee, g.shin, pants, [0, 0, 0], [1, 1, 1.05]);
      part(knee, g.shoe, shoes, [0, -0.43, 0.04], [0.052, 0.06, 0.13]);
      part(knee, g.box, sole, [0, -0.472, 0.04], [0.1, 0.018, 0.255]);
      this.legs.push(leg);
      this.knees.push(knee);
    }
    this.hips.add(this.spine);
    this.spine.position.y = 0.04;
    part(this.spine, g.torso, shirt, [0, 0, 0], [b, 1, 0.64]);
    part(this.spine, g.collar, shirt, [0, 0.525, 0.005], [0.062, 0.062, 0.05], [Math.PI / 2 - 0.25, 0, 0], false);
    part(this.spine, g.neck, skin, [0, 0.57, 0.005], [0.045, 0.11, 0.045]);
    this.spine.add(this.head);
    this.head.position.y = 0.675;
    const H = this.head;
    // skull, jaw and chin
    part(H, g.ball, skin, [0, 0.012, -0.006], [0.088, 0.106, 0.1]);
    part(H, g.ball, skin, [0, -0.042, 0.022], [0.071, 0.066, 0.078]);
    part(H, g.lowball, skin, [0, -0.083, 0.06], [0.026, 0.02, 0.022], undefined, false);
    // ears
    for (const sd of [1, -1]) part(H, g.lowball, skin, [0.086 * sd, -0.002, -0.005], [0.014, 0.027, 0.02], [0, 0.3 * sd, 0], false);
    // eyes, brows, nose, mouth
    for (const sd of [1, -1]) {
      part(H, g.lowball, white, [0.031 * sd, 0.012, 0.083], [0.0115, 0.0075, 0.009], undefined, false);
      part(H, g.lowball, iris, [0.031 * sd, 0.0115, 0.0905], [0.0062, 0.0068, 0.004], undefined, false);
      part(H, g.box, hair, [0.032 * sd, 0.031, 0.091], [0.03, 0.0055, 0.008], [0.15, 0, -0.1 * sd], false);
      part(H, g.lowball, skin, [0.033 * sd, 0.022, 0.087], [0.018, 0.006, 0.01], undefined, false); // upper lid
    }
    part(H, g.lowball, skin, [0, -0.012, 0.099], [0.012, 0.028, 0.018], [-0.25, 0, 0], false);
    part(H, g.lowball, skin, [0, -0.034, 0.101], [0.017, 0.009, 0.011], undefined, false);
    part(H, g.lowball, lips, [0, -0.058, 0.093], [0.022, 0.0055, 0.008], undefined, false);
    // hair
    if (L.hairStyle !== 3) part(H, g.ball, hair, [0, 0.0, -0.022], [0.093, 0.092, 0.093]);
    const capR = L.hairStyle === 3 ? 0.098 : 0.104;
    part(H, g.cap, hair, [0, 0.014, -0.01], [capR * 0.92, capR * 1.06, capR * 1.02], [-0.48, 0, 0]);
    if (L.hairStyle === 1) {
      part(H, g.ball, hair, [0, -0.07, -0.055], [0.094, 0.15, 0.06]);
      for (const sd of [1, -1]) part(H, g.ball, hair, [0.07 * sd, -0.06, -0.01], [0.03, 0.1, 0.05], [0, 0, 0.12 * sd]);
    }
    if (L.hairStyle === 2) {
      part(H, g.ball, hair, [0, -0.01, -0.105], [0.024, 0.024, 0.02]);
      part(H, g.ball, hair, [0, -0.09, -0.12], [0.026, 0.085, 0.026], [0.25, 0, 0]);
    }
    if (L.hairStyle === 4) part(H, g.ball, hair, [0, 0.07, -0.085], [0.045, 0.042, 0.042]);
    if (L.hairStyle === 5) part(H, g.curls, hair, [0, 0.035, -0.015], [0.108, 0.104, 0.112]);

    for (const side of [1, -1]) {
      const arm = new THREE.Group();
      arm.position.set(0.178 * side * b, 0.44, -0.005);
      this.spine.add(arm);
      part(arm, g.ball, shirt, [-0.006 * side, -0.012, 0], [0.057, 0.056, 0.056]); // shoulder
      part(arm, g.upper, L.sleeves ? shirt : skin, [0, 0, 0], [1, 1, 1]);
      if (!L.sleeves) part(arm, g.sleeve, shirt, [0, 0, 0], [1, 1, 1]);
      const elbow = new THREE.Group();
      elbow.position.y = -0.28;
      arm.add(elbow);
      part(elbow, g.fore, L.sleeves ? shirt : skin, [0, 0, 0], [1, 1, 1]);
      if (L.sleeves) part(elbow, g.neck, shirt, [0, -0.235, 0], [0.033, 0.03, 0.033], undefined, false); // cuff
      const hand = new THREE.Group();
      hand.position.y = -0.265;
      elbow.add(hand);
      part(hand, g.ball, skin, [0, -0.045, 0.004], [0.02, 0.05, 0.04]);
      part(hand, g.ball, skin, [-0.006 * side, -0.035, 0.035], [0.012, 0.028, 0.012], [0.4, 0, 0], false); // thumb
      if (side === -1) {
        // right hand (the figure faces +Z, so its right is -X); weapons point forward
        this.weaponHolder.rotation.x = Math.PI / 2;
        this.weaponHolder.position.y = -0.05;
        hand.add(this.weaponHolder);
      }
      this.arms.push(arm);
      this.elbows.push(elbow);
    }

    this.scaleM = (height / 1.75) * L.tall;
    this.body.scale.setScalar(this.scaleM);

    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(height * 0.6, height * 0.6),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = height * 0.004;
    this.root.add(this.blob);

    // A thin marker ring on the ground, so you can tell people apart.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(height * 0.34, height * 0.37, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = height * 0.006;
    this.root.add(this.ring);

    if (real) {
      if (peopleModels()) this.becomeReal();
      else void loadPeopleModels().then(() => this.becomeReal());
    }
  }

  private becomeReal() {
    const models = peopleModels();
    if (!models || this.real || this.disposed) return;
    const t = models[this.seedN % models.length];
    // The body group is already scaled to this person's height, so build in metres.
    const body = new RealBody(t, 1.75, 1, this.seedN);
    this.real = body;
    this.hips.visible = false;
    this.body.add(body.group);
    this.mats.push(...body.mats);
    const w = this.weapon;
    this.weapon = null;
    this.hold(w);
  }

  // speed: 0 idle, ~0.5 walk, 1 run
  setMotion(speed: number) {
    this.want = Math.max(0, Math.min(1.2, speed));
  }

  setFacing(dx: number, dz: number) {
    if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
    const target = Math.atan2(dx, dz);
    let d = target - this.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.root.rotation.y += d * 0.35;
  }

  // Hang something on the body (a crown, a cape, a helmet), in metres
  // relative to that part: "head" sits at the centre of the head, "spine"
  // at the base of the back, "hand" in the right hand. Works for both kinds
  // of figure.
  attach(where: "head" | "spine" | "hand", obj: THREE.Object3D) {
    if (this.real) {
      const bone = this.real.bone(where === "head" ? "Head" : where === "spine" ? "Spine" : "RightHand");
      if (bone) {
        // Bones are in the model's own units: scale metres to them.
        const s = bone.getWorldScale(new THREE.Vector3()).x / this.body.getWorldScale(new THREE.Vector3()).x;
        obj.scale.multiplyScalar(1 / s);
        obj.position.multiplyScalar(1 / s);
        bone.add(obj);
        return;
      }
    }
    (where === "head" ? this.head : where === "spine" ? this.spine : this.weaponHolder).add(obj);
  }

  setFlash(on: boolean) {
    for (const m of this.mats) m.emissive.setRGB(on ? 0.6 : 0, on ? 0.08 : 0, on ? 0.05 : 0);
  }
  setOpacity(a: number) {
    for (const m of this.mats) {
      m.transparent = a < 1;
      m.opacity = a;
    }
  }

  hold(weapon: WeaponId | string | null) {
    if (weapon === this.weapon) return;
    this.weapon = weapon;
    const holder = this.real ? this.real.holder : this.weaponHolder;
    holder.clear();
    if (!weapon || weapon === "fists") return;
    // Weapons are built in metres, and so is the body.
    holder.add(weaponMesh(weapon));
  }

  update(dt: number, opts: PoseOpts = {}) {
    this.clock += dt;
    this.speed += (this.want - this.speed) * Math.min(1, dt * 8);
    if (this.real) {
      const armed = !!this.weapon && this.weapon !== "fists";
      this.real.update(dt, this.speed, opts, armed);
      this.body.position.y = -(opts.crouch ?? 0);
      const dd = opts.dead ?? 0;
      this.body.rotation.x = -dd * Math.PI * 0.5;
      this.body.position.y += dd * 0.12 * this.scaleM;
      this.blob.visible = dd < 0.5;
      return;
    }
    const m = Math.min(1, this.speed / 0.4); // how much walking
    const run = Math.max(0, Math.min(1, (this.speed - 0.5) / 0.4));
    if (m > 0.01) this.phase += dt * Math.PI * 2 * (0.9 + 0.5 * run);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const amp = (0.42 + 0.45 * run) * m;
    const [legL, legR] = this.legs;
    const [kneeL, kneeR] = this.knees;
    const [armL, armR] = this.arms;
    const [elL, elR] = this.elbows;

    legL.rotation.set(s * amp, 0, 0);
    legR.rotation.set(-s * amp, 0, 0);
    const bend = (0.25 + 0.9 * run) * m;
    kneeL.rotation.set(Math.max(0, Math.sin(this.phase - 1.3)) * bend + 0.03, 0, 0);
    kneeR.rotation.set(Math.max(0, Math.sin(this.phase - 1.3 + Math.PI)) * bend + 0.03, 0, 0);
    // Standing still: weight shifts and slow breathing, so nobody looks frozen.
    const breathe = Math.sin(this.clock * 1.6) * 0.012 * (1 - m);
    const sway = Math.sin(this.clock * 0.55) * 0.02 * (1 - m);
    armL.rotation.set(-s * amp * 0.85 + 0.03, 0, 0.06 + breathe);
    armR.rotation.set(s * amp * 0.85 + 0.03, 0, -0.06 - breathe);
    elL.rotation.set(-0.18 - 1.0 * run * m - 0.15 * m, 0, 0);
    elR.rotation.set(-0.18 - 1.0 * run * m - 0.15 * m, 0, 0);
    this.hips.position.y = 0.92 - (1 - Math.abs(c)) * 0.025 * m - 0.04 * run;
    this.hips.rotation.set(0, s * 0.08 * m, sway);
    this.spine.rotation.set(0.03 + 0.16 * run + breathe, -s * 0.12 * m, -sway * 0.8);
    this.head.rotation.set(-0.08 * run, s * 0.06 * m + Math.sin(this.clock * 0.3) * 0.08 * (1 - m), 0);

    if (opts.wave) {
      const w = opts.wave;
      armR.rotation.set(-0.3 * w, 0, -0.07 - 2.5 * w);
      elR.rotation.set(0, 0, -0.5 * w + Math.sin(this.clock * 9) * 0.45 * w);
    }
    if (opts.raise) {
      armR.rotation.set(-2.9 * opts.raise, 0, -0.07);
      elR.rotation.set(-0.1, 0, 0);
    }
    if (opts.salute) {
      const k = opts.salute;
      armL.rotation.set(-2.7 * k, 0, 0.07 - 0.25 * k);
      elL.rotation.set(-0.05, 0, 0);
      this.head.rotation.x -= 0.1 * k;
    }
    if (opts.reach) {
      armR.rotation.set(-1.1 * opts.reach, 0, -0.07 + 0.2 * opts.reach);
      elR.rotation.set(-0.6 * opts.reach, 0, 0);
      this.spine.rotation.x += 0.25 * opts.reach;
    }
    if (opts.windup) {
      armR.rotation.set(-2.6, 0, -0.2);
      elR.rotation.set(-0.7, 0, 0);
      this.spine.rotation.y += 0.35;
    }
    if (opts.swing !== undefined && opts.swing >= 0) {
      const k = opts.swing;
      armR.rotation.set(-2.7 + 2.2 * k, 0, -0.2 + 0.1 * k);
      elR.rotation.set(-0.5 * (1 - k), 0, 0);
      this.spine.rotation.y += 0.35 - 0.9 * Math.sin(k * Math.PI);
    }
    if (opts.block) {
      armR.rotation.set(-1.3, 0, 0.35);
      armL.rotation.set(-1.3, 0, -0.35);
      elR.rotation.set(-1.3, 0, 0);
      elL.rotation.set(-1.3, 0, 0);
    }
    if (opts.hurt) this.spine.rotation.x -= 0.35;
    this.body.position.y = -(opts.crouch ?? 0);
    const d = opts.dead ?? 0;
    this.body.rotation.x = -d * Math.PI * 0.5;
    this.body.position.y += d * 0.12 * this.scaleM;
    this.blob.visible = d < 0.5;
  }

  dispose() {
    this.disposed = true;
    this.root.removeFromParent();
  }
}

const wood = new THREE.MeshStandardMaterial({ color: 0x5e4029, roughness: 0.75 });
const darkWood = new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.7 });
const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 1, roughness: 0.28 });
const wrap = new THREE.MeshStandardMaterial({ color: 0x2b211a, roughness: 0.95 });
const string = new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.8 });

// Weapons in metres, pointing along the hand's +Y (fingers).
export function weaponMesh(kind: string) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, x = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, 0);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const blade = (len: number, w: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w * 0.35, len * 0.75);
    s.lineTo(0, len);
    s.lineTo(-w / 2, len * 0.7);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
    geo.translate(0, 0, -0.003);
    return geo;
  };
  switch (kind) {
    case "knives":
    case "knife":
      add(new THREE.CylinderGeometry(0.016, 0.018, 0.11, 8), wrap, 0.02);
      add(new THREE.BoxGeometry(0.07, 0.014, 0.022), steel, 0.08);
      add(blade(0.24, 0.042), steel, 0.087).rotation.y = Math.PI / 2;
      break;
    case "spear":
      add(new THREE.CylinderGeometry(0.018, 0.02, 2.0, 8), wood, 0.3);
      add(new THREE.CylinderGeometry(0.024, 0.024, 0.18, 8), wrap, 0.0);
      add(new THREE.CylinderGeometry(0.022, 0.028, 0.06, 8), steel, 1.31);
      add(blade(0.26, 0.07), steel, 1.33).rotation.y = Math.PI / 2;
      break;
    case "axe": {
      add(new THREE.CylinderGeometry(0.019, 0.024, 0.75, 8), wood, 0.25);
      add(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 8), wrap, -0.05);
      const s = new THREE.Shape();
      s.moveTo(0, -0.04);
      s.lineTo(0.08, -0.05);
      s.quadraticCurveTo(0.19, -0.11, 0.2, -0.13);
      s.quadraticCurveTo(0.23, 0, 0.2, 0.12);
      s.quadraticCurveTo(0.16, 0.08, 0.08, 0.05);
      s.lineTo(0, 0.04);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
      geo.translate(-0.02, 0, -0.009);
      add(geo, steel, 0.55).rotation.y = Math.PI / 2;
      break;
    }
    case "bow": {
      // Drawn upright through the grip: the limbs curve back from the hand
      // and the string joins their tips. Built with up = Y and forward = X,
      // then turned so up runs along the holder's Z (which the hand points
      // straight up or down) and forward along its Y.
      const R = 0.9;
      const half = 0.8;
      const bow = new THREE.Group();
      const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.017, 8, 36, half * 2), darkWood);
      arc.rotation.z = -half;
      arc.position.x = -R;
      arc.castShadow = true;
      bow.add(arc);
      const tipX = -R * (1 - Math.cos(half));
      const tipY = R * Math.sin(half);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, tipY * 2, 4), string);
      str.position.x = tipX;
      bow.add(str);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 8), wrap);
      bow.add(grip);
      bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0),
      ));
      g.add(bow);
      break;
    }
    case "arrow":
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.75, 6), wood, 0);
      add(new THREE.ConeGeometry(0.016, 0.07, 4), steel, 0.4);
      break;
  }
  return g;
}

// ------------------------------------------------------------ scenery

// Push vertices in and out with noise of their position (so shared corners
// move together and nothing cracks).
function lumpy(geo: THREE.BufferGeometry, amt: number, freq: number, seed: number) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * freq + seed, v.y * freq, v.z * freq - seed, 3) - 0.5;
    v.multiplyScalar(1 + n * amt);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// One layer of conifer branches: a low cone whose rim is ragged and droops
// into branch tips.
function branchTier(seed: number) {
  const geo = new THREE.ConeGeometry(1, 1, 14, 2);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const r = Math.hypot(v.x, v.z);
    if (r < 1e-4) continue;
    const a = Math.atan2(v.z, v.x);
    const tips = 0.74 + 0.26 * Math.pow(Math.abs(Math.cos(a * 3.5 + seed)), 0.6);
    const n = 0.85 + fbm(Math.cos(a) * 2 + seed, Math.sin(a) * 2, v.y * 2, 3) * 0.3;
    const k = tips * n;
    v.x *= k;
    v.z *= k;
    v.y -= r * r * 0.22; // branch tips sag
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

const TREE_H = 4.2; // tree height as a multiple of its footprint radius

// Many trees in a few draw calls. Each item: x, z, radius (footprint).
export function forest(items: { x: number; z: number; r: number }[], kind: "pine" | "dead", shadows = true) {
  const g = new THREE.Group();
  if (!items.length) return g;
  const trunkMat = new THREE.MeshStandardMaterial({ color: kind === "dead" ? 0x5a5148 : 0x3e3027, roughness: 0.95 });
  const trunkGeo = lumpy(new THREE.CylinderGeometry(0.05, 0.13, 1, 7, 3), 0.12, 6, 1);
  trunkGeo.translate(0, 0.5, 0);
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, items.length);
  trunk.castShadow = shadows;
  trunk.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const up = new THREE.Vector3(0, 1, 0);
  const vary = (t: { x: number; z: number }, k: number) => {
    const n = Math.sin(t.x * 12.9898 + t.z * 78.233 + k * 37.7) * 43758.5453;
    return n - Math.floor(n);
  };
  items.forEach((t, i) => {
    const h = t.r * (kind === "dead" ? 4 : TREE_H) * (0.85 + vary(t, 1) * 0.35);
    e.set((vary(t, 2) - 0.5) * 0.06, t.x * 7.1, (vary(t, 3) - 0.5) * 0.06);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(t.x, -t.r * 0.05, t.z), q, new THREE.Vector3(t.r * 2.4, kind === "dead" ? h : h * 0.72, t.r * 2.4));
    trunk.setMatrixAt(i, m);
  });
  g.add(trunk);
  if (kind === "dead") {
    // a few bare, broken limbs
    const limb = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.06, 1, 5).translate(0, 0.5, 0), trunkMat, items.length * 3);
    limb.castShadow = true;
    items.forEach((t, i) => {
      const h = t.r * 4 * (0.85 + vary(t, 1) * 0.35);
      for (let j = 0; j < 3; j++) {
        e.set(0.9 + vary(t, 10 + j) * 0.5, vary(t, 20 + j) * 6.3, 0, "YXZ");
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(t.x, h * (0.45 + j * 0.15), t.z), q, new THREE.Vector3(t.r * 1.4, h * (0.3 - j * 0.06), t.r * 1.4));
        limb.setMatrixAt(i * 3 + j, m);
      }
    });
    g.add(limb);
    return g;
  }
  const TIERS = 6;
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
  const col = new THREE.Color();
  for (let k = 0; k < TIERS; k++) {
    const t01 = k / (TIERS - 1);
    const cone = new THREE.InstancedMesh(branchTier(k * 1.7), leafMat, items.length);
    cone.castShadow = shadows;
    cone.receiveShadow = true;
    items.forEach((t, i) => {
      const h = t.r * TREE_H * (0.85 + vary(t, 1) * 0.35);
      const width = t.r * (1.75 - 1.45 * t01) * (0.9 + vary(t, 4) * 0.25);
      const th = h * (0.24 - 0.08 * t01);
      const y = h * (0.2 + t01 * 0.66) + th * 0.5;
      q.setFromAxisAngle(up, t.z * 3.3 + k * 1.1);
      m.compose(new THREE.Vector3(t.x, y, t.z), q, new THREE.Vector3(width, th, width));
      cone.setMatrixAt(i, m);
      const hue = 0.27 + vary(t, 5) * 0.09;
      const sat = 0.3 + vary(t, 6) * 0.18;
      const lit = 0.022 + vary(t, 7) * 0.022 + t01 * 0.012;
      // setHSL works in linear light, so these look darker than they read
      cone.setColorAt(i, col.setHSL(hue, sat, lit));
    });
    g.add(cone);
  }
  return g;
}

export function rocks(items: { x: number; z: number; r: number }[]) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, flatShading: true });
  const g = new THREE.Group();
  for (let v = 0; v < 3; v++) {
    const set = items.filter((_, i) => i % 3 === v);
    if (!set.length) continue;
    const geo = lumpy(new THREE.IcosahedronGeometry(1, 3), 0.75, 1.4, v * 5.3 + 2);
    // flatten the bottom a little so they sit in the ground
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.2) p.setY(i, -0.2 + (p.getY(i) + 0.2) * 0.3);
    geo.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(geo, mat, set.length);
    mesh.castShadow = mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    set.forEach((t, i) => {
      q.setFromEuler(new THREE.Euler(t.x * 0.1, t.z * 0.7, 0));
      m.compose(new THREE.Vector3(t.x, t.r * 0.12, t.z), q, new THREE.Vector3(t.r * 1.2, t.r * 0.75, t.r));
      mesh.setMatrixAt(i, m);
      const k = (Math.sin(t.x * 1.7 + t.z) + 1) * 0.5;
      mesh.setColorAt(i, col.setHSL(0.07 + k * 0.04, 0.05 + k * 0.06, 0.055 + k * 0.06));
    });
    g.add(mesh);
  }
  return g;
}

// A clump of grass blades, 1 unit tall, darker at the root.
let tuftGeo: THREE.BufferGeometry | null = null;
function tuftGeometry() {
  if (tuftGeo) return tuftGeo;
  const pos: number[] = [];
  const colr: number[] = [];
  const BLADES = 9;
  for (let i = 0; i < BLADES; i++) {
    const a = (i / BLADES) * Math.PI * 2 + Math.sin(i * 7.3) * 0.5;
    const lean = 0.25 + ((i * 37) % 10) / 22;
    const h = 0.6 + ((i * 53) % 10) / 25;
    const bx = Math.cos(a) * 0.12, bz = Math.sin(a) * 0.12;
    const tx = bx + Math.cos(a) * lean * 0.6, tz = bz + Math.sin(a) * lean * 0.6;
    const w = 0.045;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const mx = (bx + tx) / 2 + Math.cos(a) * 0.05, mz = (bz + tz) / 2 + Math.sin(a) * 0.05;
    // two triangles: base quad to mid, then mid to tip
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, mx + px * 0.6, h * 0.55, mz + pz * 0.6);
    pos.push(bx - px, 0, bz - pz, mx + px * 0.6, h * 0.55, mz + pz * 0.6, mx - px * 0.6, h * 0.55, mz - pz * 0.6);
    pos.push(mx - px * 0.6, h * 0.55, mz - pz * 0.6, mx + px * 0.6, h * 0.55, mz + pz * 0.6, tx, h, tz);
    const lo = 0.45, mid = 0.8, hi = 1.05;
    colr.push(lo, lo, lo, lo, lo, lo, mid, mid, mid, lo, lo, lo, mid, mid, mid, mid, mid, mid, mid, mid, mid, mid, mid, mid, hi, hi, hi);
  }
  tuftGeo = new THREE.BufferGeometry();
  tuftGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  tuftGeo.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
  tuftGeo.computeVertexNormals();
  // Point the normals up so blades light like a lawn, not like paper.
  const n = tuftGeo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3);
  return tuftGeo;
}

// Instanced grass clumps. Each item: x, z, s (height), c (colour).
export function grassTufts(items: { x: number; z: number; s: number; c: string }[], y = 0) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, Math.max(1, items.length));
  mesh.count = items.length;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  items.forEach((t, i) => {
    q.setFromAxisAngle(up, (t.x * 1.3 + t.z * 2.1) % 6.28);
    m.compose(new THREE.Vector3(t.x, y, t.z), q, new THREE.Vector3(t.s * 0.9, t.s, t.s * 0.9));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.set(t.c));
  });
  mesh.receiveShadow = true;
  return mesh;
}

// Mountains made from a noisy height field: ridges, rock, a tree line at the
// bottom and snow on the peaks. Each item: x, z, r (base radius), h (height).
export function mountains(items: { x: number; z: number; r: number; h: number }[], night = false) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const rock = new THREE.Color(night ? "#2a3040" : "#6e6a64");
  const rock2 = new THREE.Color(night ? "#222838" : "#57544f");
  const trees = new THREE.Color(night ? "#141c22" : "#2c3a2c");
  const snow = new THREE.Color(night ? "#9aa6c4" : "#eef1f4");
  items.forEach((it, idx) => {
    const N = 44;
    const geo = new THREE.PlaneGeometry(2, 2, N, N);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const seed = idx * 3.17 + 1;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const d = Math.hypot(x, z * 1.15);
      const fall = Math.max(0, 1 - d);
      const ridge = 1 - Math.abs(fbm(x * 2.2 + seed, z * 2.2, seed, 5) * 2 - 1);
      const hgt = Math.pow(fall, 1.4) * (0.45 + 0.75 * ridge) + fbm(x * 6, z * 6, seed + 9, 3) * 0.05 * fall;
      p.setXYZ(i, x * it.r, hgt * it.h, z * it.r);
    }
    geo.computeVertexNormals();
    const n = geo.attributes.normal;
    const colors: number[] = [];
    const c = new THREE.Color();
    let maxY = 0;
    for (let i = 0; i < p.count; i++) maxY = Math.max(maxY, p.getY(i));
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / Math.max(1, maxY);
      const slope = n.getY(i);
      const jitter = fbm(p.getX(i) * 0.01, p.getZ(i) * 0.01, seed, 2);
      c.copy(rock).lerp(rock2, jitter);
      if (y < 0.3 + jitter * 0.12) c.lerp(trees, Math.min(1, (0.32 + jitter * 0.12 - y) * 6));
      if (y > 0.62 - jitter * 0.12 && slope > 0.55) c.lerp(snow, Math.min(1, (y - 0.6 + jitter * 0.12) * 7 * slope));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(it.x, 0, it.z);
    mesh.rotation.y = idx * 1.3;
    g.add(mesh);
  });
  return g;
}

// Little round glow / flame / emoji sprites drawn on a canvas.
const spriteCache = new Map<string, THREE.SpriteMaterial>();
export function spriteMat(key: string, draw: (c: CanvasRenderingContext2D, s: number) => void, additive = false) {
  let m = spriteCache.get(key);
  if (m) return m;
  const s = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = s;
  draw(cv.getContext("2d")!, s);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  spriteCache.set(key, m);
  return m;
}
export const glowMat = (key: string, inner: string, outer: string) =>
  spriteMat(`glow:${key}`, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  }, true);
export const emojiMat = (emoji: string) =>
  spriteMat(`emoji:${emoji}`, (c, s) => {
    c.font = `${s * 0.75}px serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(emoji, s / 2, s / 2 + s * 0.05);
  });
