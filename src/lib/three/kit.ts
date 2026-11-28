// Shared 3D pieces for the map and the fights: the animated human model,
// trees, rocks and lighting. Browser only.

import * as THREE from "three";
import type { WeaponId } from "@/lib/game";

let grass: THREE.Texture | null = null;
export function grassTexture(repeat: number) {
  if (!grass) {
    grass = new THREE.TextureLoader().load("/textures/grass.jpg");
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.colorSpace = THREE.SRGBColorSpace;
    grass.anisotropy = 8;
  }
  const t = grass.clone();
  t.repeat.set(repeat, repeat);
  t.needsUpdate = true;
  return t;
}

export function makeRenderer(canvas: HTMLCanvasElement, alpha = false) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: "high-performance" });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.outputColorSpace = THREE.SRGBColorSpace;
  return r;
}

// Sky gradient + sun + soft fill, tuned per time of day.
export function addLighting(scene: THREE.Scene, mode: "day" | "night" | "dusk" | "overcast", shadowSize: number) {
  const sky = { day: ["#5d9ad6", "#cfe3f2"], night: ["#050914", "#1a2747"], dusk: ["#c9692c", "#f5c27a"], overcast: ["#7d848a", "#c4c6c4"] }[mode];
  const cv = document.createElement("canvas");
  cv.width = 2;
  cv.height = 256;
  const c = cv.getContext("2d")!;
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
  scene.fog = new THREE.Fog(sky[1], shadowSize * 2.2, shadowSize * 7);

  const hemi = new THREE.HemisphereLight(
    mode === "night" ? 0x3a4a80 : 0xdbeaff,
    mode === "night" ? 0x0a0c14 : 0x4a4030,
    mode === "night" ? 0.35 : 1.0,
  );
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(
    mode === "night" ? 0x9fb4ff : mode === "dusk" ? 0xffc68a : mode === "overcast" ? 0xe6ecf0 : 0xfff2dc,
    mode === "night" ? 0.6 : mode === "overcast" ? 1.3 : 2.6,
  );
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = sun.shadow.camera;
  s.left = s.bottom = -shadowSize;
  s.right = s.top = shadowSize;
  s.near = 1;
  s.far = shadowSize * 8;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  return { sun, hemi };
}

// ------------------------------------------------------------ people
//
// Ordinary-looking people built from simple shapes: skin, hair, a shirt and
// trousers, varied per person. The figure faces +Z, so a facing angle of
// atan2(dx, dz) points it where it's going. Walking, running and the combat
// poses are animated by hand, so no model file needs to load.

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

const SKINS = ["#f3d2b5", "#eac0a0", "#d9a47c", "#c68b5e", "#a96f47", "#8a5636", "#6b3f26", "#4f2e1c"];
const HAIRS = ["#16110d", "#2b1d14", "#3e2a1b", "#5c3b21", "#7a4f2a", "#a7783f", "#cfae74", "#8e8e8e", "#5a2016"];
const PANTS = ["#2c3a57", "#3b4b6b", "#22252b", "#4a4136", "#5e5542", "#3a3f36", "#5b4a3c"];
const SHOES = ["#241e1a", "#3b2d22", "#151515", "#584636", "#6b6b6b"];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// A look for a person, from any string (a tribute id, say), with their shirt
// in a muted version of their colour.
export function lookFor(seed: string, color: string): Look {
  let h = hash(seed) || 1;
  const r = () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0;
    h = (h + 0x6d2b79f5) >>> 0;
    return h / 4294967296;
  };
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const shirt = new THREE.Color(color).lerp(new THREE.Color(pick(["#8a8478", "#6f6a62", "#a59c8c", "#545049"])), 0.35 + r() * 0.25);
  return {
    skin: pick(SKINS),
    hair: pick(HAIRS),
    hairStyle: Math.floor(r() * 6),
    shirt: "#" + shirt.getHexString(),
    pants: pick(PANTS),
    shoes: pick(SHOES),
    sleeves: r() < 0.5,
    build: 0.9 + r() * 0.22,
    tall: 0.94 + r() * 0.12,
  };
}

let geo: Record<"limb" | "ball" | "cap" | "box" | "neck" | "curls", THREE.BufferGeometry> | null = null;
function geos() {
  geo ??= {
    limb: new THREE.CapsuleGeometry(1, 1, 4, 10),
    ball: new THREE.SphereGeometry(1, 18, 14),
    cap: new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    box: new THREE.BoxGeometry(1, 1, 1),
    neck: new THREE.CylinderGeometry(1, 1, 1, 10),
    curls: new THREE.IcosahedronGeometry(1, 1),
  };
  return geo;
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
  private mats: THREE.MeshStandardMaterial[] = [];
  readonly look: Look;

  constructor(color: string, height: number, seed: string = color + Math.random(), look: Partial<Look> = {}) {
    this.look = { ...lookFor(seed, color), ...look };
    const L = this.look;
    const g = geos();
    const mat = (c: string, rough = 0.85) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough });
      this.mats.push(m);
      return m;
    };
    const skin = mat(L.skin, 0.7);
    const hair = mat(L.hair, 0.95);
    const shirt = mat(L.shirt);
    const pants = mat(L.pants, 0.9);
    const shoes = mat(L.shoes, 0.6);
    const dark = mat("#1a1412", 0.4);
    const part = (
      parent: THREE.Object3D, geom: THREE.BufferGeometry, m: THREE.Material,
      pos: [number, number, number], scl: [number, number, number], rot?: [number, number, number],
    ) => {
      const mesh = new THREE.Mesh(geom, m);
      mesh.position.set(...pos);
      mesh.scale.set(...scl);
      if (rot) mesh.rotation.set(...rot);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const b = L.build;
    this.root.add(this.body);
    this.body.add(this.hips);
    this.hips.position.y = 0.92;
    part(this.hips, g.box, pants, [0, 0.01, 0], [0.3 * b, 0.16, 0.19]);
    for (const side of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(0.085 * side * b, -0.02, 0);
      this.hips.add(leg);
      part(leg, g.limb, pants, [0, -0.2, 0], [0.072, 0.18, 0.075]);
      const knee = new THREE.Group();
      knee.position.y = -0.42;
      leg.add(knee);
      part(knee, g.limb, pants, [0, -0.2, 0], [0.058, 0.18, 0.06]);
      part(knee, g.box, shoes, [0, -0.445, 0.035], [0.1, 0.075, 0.25]);
      this.legs.push(leg);
      this.knees.push(knee);
    }
    this.hips.add(this.spine);
    this.spine.position.y = 0.04;
    part(this.spine, g.limb, shirt, [0, 0.25, 0], [0.165 * b, 0.15, 0.11]);
    part(this.spine, g.ball, shirt, [0, 0.42, 0], [0.2 * b, 0.08, 0.115]);
    part(this.spine, g.neck, skin, [0, 0.53, 0], [0.048, 0.1, 0.048]);
    this.spine.add(this.head);
    this.head.position.y = 0.665;
    part(this.head, g.ball, skin, [0, 0, 0], [0.095, 0.115, 0.105]);
    part(this.head, g.ball, dark, [0.034, 0.018, 0.092], [0.013, 0.015, 0.008]);
    part(this.head, g.ball, dark, [-0.034, 0.018, 0.092], [0.013, 0.015, 0.008]);
    part(this.head, g.ball, skin, [0, -0.012, 0.104], [0.016, 0.026, 0.02]);
    part(this.head, g.ball, skin, [0.094, 0, 0], [0.016, 0.026, 0.014]);
    part(this.head, g.ball, skin, [-0.094, 0, 0], [0.016, 0.026, 0.014]);
    part(this.head, g.box, mat("#8a4a42", 0.6), [0, -0.058, 0.093], [0.035, 0.008, 0.01]);
    const capR = L.hairStyle === 3 ? 0.1 : 0.108;
    part(this.head, g.cap, hair, [0, 0.012, -0.008], [capR * 0.93, capR * 1.08, capR * 1.02], [-0.25, 0, 0]);
    if (L.hairStyle === 1) part(this.head, g.box, hair, [0, -0.08, -0.06], [0.2, 0.26, 0.07]);
    if (L.hairStyle === 2) part(this.head, g.limb, hair, [0, -0.07, -0.13], [0.03, 0.08, 0.03], [0.5, 0, 0]);
    if (L.hairStyle === 4) part(this.head, g.ball, hair, [0, 0.09, -0.08], [0.05, 0.05, 0.05]);
    if (L.hairStyle === 5) part(this.head, g.curls, hair, [0, 0.04, -0.012], [0.112, 0.105, 0.115]);

    for (const side of [1, -1]) {
      const arm = new THREE.Group();
      arm.position.set(0.2 * side * b, 0.43, 0);
      this.spine.add(arm);
      part(arm, g.limb, shirt, [0, -0.13, 0], [0.05, 0.12, 0.05]);
      const elbow = new THREE.Group();
      elbow.position.y = -0.28;
      arm.add(elbow);
      part(elbow, g.limb, L.sleeves ? shirt : skin, [0, -0.12, 0], [0.042, 0.1, 0.042]);
      const hand = new THREE.Group();
      hand.position.y = -0.27;
      elbow.add(hand);
      part(hand, g.ball, skin, [0, -0.02, 0.005], [0.04, 0.05, 0.03]);
      if (side === -1) {
        // right hand (the figure faces +Z, so its right is -X); weapons point forward
        this.weaponHolder.rotation.x = Math.PI / 2;
        this.weaponHolder.position.y = -0.03;
        hand.add(this.weaponHolder);
      }
      this.arms.push(arm);
      this.elbows.push(elbow);
    }

    this.scaleM = (height / 1.75) * L.tall;
    this.body.scale.setScalar(this.scaleM);

    // Player marker on the ground, like a sports game.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(height * 0.32, height * 0.4, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.6;
    this.root.add(this.ring);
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

  setFlash(on: boolean) {
    for (const m of this.mats) m.emissive.setRGB(on ? 0.8 : 0, on ? 0.15 : 0, on ? 0.1 : 0);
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
    this.weaponHolder.clear();
    if (!weapon || weapon === "fists") return;
    // Weapons are built in metres, and so is the body.
    this.weaponHolder.add(weaponMesh(weapon));
  }

  update(dt: number, opts: PoseOpts = {}) {
    this.clock += dt;
    this.speed += (this.want - this.speed) * Math.min(1, dt * 8);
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
    kneeL.rotation.set(Math.max(0, Math.sin(this.phase - 1.3)) * bend + 0.02, 0, 0);
    kneeR.rotation.set(Math.max(0, Math.sin(this.phase - 1.3 + Math.PI)) * bend + 0.02, 0, 0);
    const breathe = Math.sin(this.clock * 1.6) * 0.012 * (1 - m);
    armL.rotation.set(-s * amp * 0.85, 0, 0.07 + breathe);
    armR.rotation.set(s * amp * 0.85, 0, -0.07 - breathe);
    elL.rotation.set(-0.12 - 1.0 * run * m - 0.15 * m, 0, 0);
    elR.rotation.set(-0.12 - 1.0 * run * m - 0.15 * m, 0, 0);
    this.hips.position.y = 0.92 - (1 - Math.abs(c)) * 0.025 * m - 0.04 * run;
    this.hips.rotation.set(0, s * 0.08 * m, 0);
    this.spine.rotation.set(0.04 + 0.16 * run + breathe, -s * 0.12 * m, 0);
    this.head.rotation.set(-0.08 * run, s * 0.06 * m, 0);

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
  }

  dispose() {
    this.root.removeFromParent();
  }
}

const wood = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 });
const steel = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.9, roughness: 0.25 });

// Weapons in metres, pointing along the hand's +Y (fingers).
export function weaponMesh(kind: string) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = true;
    g.add(m);
    return m;
  };
  switch (kind) {
    case "knives":
    case "knife":
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.1), wood, 0.05);
      add(new THREE.BoxGeometry(0.035, 0.2, 0.006), steel, 0.2);
      break;
    case "spear":
      add(new THREE.CylinderGeometry(0.018, 0.018, 2.0), wood, 0.3);
      add(new THREE.ConeGeometry(0.04, 0.22, 4), steel, 1.4);
      break;
    case "axe": {
      add(new THREE.CylinderGeometry(0.02, 0.022, 0.7), wood, 0.25);
      const head = add(new THREE.BoxGeometry(0.2, 0.13, 0.02), steel, 0.52);
      head.position.x = 0.08;
      break;
    }
    case "bow": {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.014, 6, 24, Math.PI * 0.8), wood);
      arc.rotation.z = Math.PI * 0.6;
      arc.position.x = -0.35;
      g.add(arc);
      break;
    }
    case "arrow":
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.75), wood, 0);
      add(new THREE.ConeGeometry(0.02, 0.07, 4), steel, 0.4);
      break;
  }
  return g;
}

// ------------------------------------------------------------ scenery

function jitter(geo: THREE.BufferGeometry, amt: number, seed: number) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const n = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    const f = 1 + ((n - Math.floor(n)) - 0.5) * amt;
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * (1 + (f - 1) * 0.5), p.getZ(i) * f);
  }
  geo.computeVertexNormals();
  return geo;
}

const TREE_H = 4.2; // tree height as a multiple of its footprint radius

// Many trees in a few draw calls. Each item: x, z, radius (footprint).
export function forest(items: { x: number; z: number; r: number }[], kind: "pine" | "dead") {
  const g = new THREE.Group();
  if (!items.length) return g;
  const trunkMat = new THREE.MeshStandardMaterial({ color: kind === "dead" ? 0x4a4236 : 0x4b3621, roughness: 0.95 });
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.12, 1, 7), trunkMat, items.length);
  trunk.castShadow = trunk.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  items.forEach((t, i) => {
    const h = t.r * (kind === "dead" ? 4 : TREE_H);
    q.setFromAxisAngle(up, t.x * 7.1);
    m.compose(new THREE.Vector3(t.x, h * 0.5, t.z), q, new THREE.Vector3(t.r * 2.4, h, t.r * 2.4));
    trunk.setMatrixAt(i, m);
  });
  g.add(trunk);
  if (kind === "dead") return g;
  const tiers = [
    { y: 0.38, s: 1.0, h: 0.42 },
    { y: 0.58, s: 0.78, h: 0.36 },
    { y: 0.76, s: 0.52, h: 0.3 },
  ];
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2c5a2e, roughness: 0.9, flatShading: true });
  tiers.forEach((tier, k) => {
    const cone = new THREE.InstancedMesh(jitter(new THREE.ConeGeometry(1, 1, 10, 3), 0.25, k), leafMat, items.length);
    cone.castShadow = cone.receiveShadow = true;
    const col = new THREE.Color();
    items.forEach((t, i) => {
      const h = t.r * TREE_H;
      q.setFromAxisAngle(up, t.z * 3.3 + k);
      m.compose(new THREE.Vector3(t.x, h * tier.y + tier.h * h * 0.4, t.z), q, new THREE.Vector3(t.r * 1.5 * tier.s, h * tier.h, t.r * 1.5 * tier.s));
      cone.setMatrixAt(i, m);
      const v = (Math.sin(t.x * 0.37 + t.z) + 1) * 0.5;
      cone.setColorAt(i, col.setHSL(0.3 + v * 0.05, 0.45, 0.17 + v * 0.08 + k * 0.03));
    });
    g.add(cone);
  });
  return g;
}

export function rocks(items: { x: number; z: number; r: number }[]) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a847c, roughness: 0.95, flatShading: true });
  const g = new THREE.Group();
  for (let v = 0; v < 3; v++) {
    const set = items.filter((_, i) => i % 3 === v);
    if (!set.length) continue;
    const mesh = new THREE.InstancedMesh(jitter(new THREE.IcosahedronGeometry(1, 1), 0.45, v + 3), mat, set.length);
    mesh.castShadow = mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    set.forEach((t, i) => {
      q.setFromEuler(new THREE.Euler(t.x * 0.1, t.z * 0.7, 0));
      m.compose(new THREE.Vector3(t.x, t.r * 0.35, t.z), q, new THREE.Vector3(t.r * 1.15, t.r * 0.9, t.r));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setHSL(0.08, 0.06, 0.38 + (Math.sin(t.x) + 1) * 0.08));
    });
    g.add(mesh);
  }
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
