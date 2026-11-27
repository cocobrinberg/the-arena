// Shared 3D pieces for the map and the fights: the animated human model,
// trees, rocks and lighting. Browser only.

import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { WeaponId } from "@/lib/game";

let soldier: Promise<GLTF> | null = null;
export function loadHuman() {
  soldier ??= new GLTFLoader().loadAsync("/models/soldier.glb");
  return soldier;
}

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
export function addLighting(scene: THREE.Scene, mode: "day" | "night" | "dusk", shadowSize: number) {
  const sky = { day: ["#5d9ad6", "#cfe3f2"], night: ["#050914", "#1a2747"], dusk: ["#c9692c", "#f5c27a"] }[mode];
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
    mode === "night" ? 0x9fb4ff : mode === "dusk" ? 0xffc68a : 0xfff2dc,
    mode === "night" ? 0.6 : 2.6,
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

const BONES = { arm: "mixamorigRightArm", fore: "mixamorigRightForeArm", hand: "mixamorigRightHand", spine: "mixamorigSpine1", leftArm: "mixamorigLeftArm" };

export class Human {
  root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions: Record<string, THREE.AnimationAction> = {};
  private current = "Idle";
  private bones: Record<keyof typeof BONES, THREE.Bone | undefined>;
  private weaponHolder = new THREE.Group();
  private weapon: string | null = null;
  ring: THREE.Mesh;
  private mats: THREE.MeshStandardMaterial[] = [];

  constructor(gltf: GLTF, color: string, height: number) {
    this.model = SkeletonUtils.clone(gltf.scene);
    const tint = new THREE.Color(color);
    this.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      // A light wash of the district colour over the uniform.
      mat.color = new THREE.Color(1, 1, 1).lerp(tint, 0.12);
      m.material = mat;
      this.mats.push(mat);
    });
    this.model.scale.setScalar(height / 1.8);
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(clip.name === "Idle" ? 1 : 0);
      this.actions[clip.name] = a;
    }
    this.bones = Object.fromEntries(
      Object.entries(BONES).map(([k, n]) => [k, this.model.getObjectByName(n) as THREE.Bone | undefined]),
    ) as Human["bones"];
    this.bones.hand?.add(this.weaponHolder);

    // Player marker on the ground, like a sports game.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(height * 0.32, height * 0.4, 40),
      new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.6;
    this.root.add(this.ring);
  }

  // speed: 0 idle, ~0.5 walk, 1 run
  setMotion(speed: number) {
    const want = speed > 0.7 ? "Run" : speed > 0.08 ? "Walk" : "Idle";
    if (want === this.current) return;
    const from = this.actions[this.current];
    const to = this.actions[want];
    if (!to) return;
    to.enabled = true;
    to.setEffectiveTimeScale(1);
    to.setEffectiveWeight(1);
    to.time = 0;
    if (from) from.crossFadeTo(to, 0.25, true);
    this.current = want;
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
    const w = weaponMesh(weapon);
    // The hand bone carries the rig's scale; undo it so sizes are in metres.
    this.model.updateMatrixWorld(true);
    const ws = new THREE.Vector3();
    this.bones.hand?.getWorldScale(ws);
    const rs = new THREE.Vector3();
    this.root.getWorldScale(rs);
    w.scale.setScalar((rs.x / (ws.x || 1)) * (this.model.scale.x));
    this.weaponHolder.add(w);
  }

  // swing: 0..1 progress of an attack (or -1 for none); pose tweaks on top of the animation
  update(dt: number, opts: { swing?: number; windup?: boolean; block?: boolean; hurt?: boolean; dead?: number; crouch?: number } = {}) {
    this.mixer.update(dt);
    const { arm, fore, spine, leftArm } = this.bones;
    if (opts.windup && arm) arm.rotateX(-1.3);
    if (opts.swing !== undefined && opts.swing >= 0 && arm) {
      const s = Math.sin(opts.swing * Math.PI);
      arm.rotateX(-1.4 * s);
      arm.rotateZ(0.6 * s);
      fore?.rotateX(-0.5 * (1 - s));
      spine?.rotateY(-0.5 * s);
    }
    if (opts.block) {
      arm?.rotateX(-1.1);
      leftArm?.rotateX(-1.1);
      fore?.rotateY(1.2);
    }
    if (opts.hurt) spine?.rotateX(-0.35);
    this.model.position.y = -(opts.crouch ?? 0);
    const d = opts.dead ?? 0;
    this.model.rotation.x = -d * Math.PI * 0.5;
    this.model.position.y += d * 0.15 * this.model.scale.x;
  }

  dispose() {
    this.mixer.stopAllAction();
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
