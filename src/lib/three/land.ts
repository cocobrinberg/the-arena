// 3D pieces for the arena's varied land: broadleaf trees, cacti, ground
// grit, and a helper that sits kit-built scenery on hilly ground. Browser only.

import * as THREE from "three";
import { fbm, noise3 } from "./kit";

// kit's forest()/rocks()/grassTufts() build everything at y = 0. Lift each
// instance by the ground height under it.
export function liftToGround(g: THREE.Object3D, groundY: (x: number, z: number) => number) {
  const tmp = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  g.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (!im.isInstancedMesh) return;
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, tmp);
      pos.setFromMatrixPosition(tmp);
      tmp.setPosition(pos.x, pos.y + groundY(pos.x, pos.z), pos.z);
      im.setMatrixAt(i, tmp);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  });
  return g;
}

// Re-tint the needles of a kit pine forest to snow-dusted.
export function dustWithSnow(g: THREE.Object3D) {
  const col = new THREE.Color();
  g.children.forEach((o, k) => {
    const im = o as THREE.InstancedMesh;
    if (k === 0 || !im.isInstancedMesh || !im.instanceColor) return; // first child is the trunks
    for (let i = 0; i < im.count; i++) {
      const v = (Math.sin(i * 12.9898 + k * 7.1) * 43758.5453) % 1;
      im.setColorAt(i, col.setHSL(0.56, 0.12, 0.3 + Math.abs(v) * 0.22 + k * 0.025));
    }
    im.instanceColor.needsUpdate = true;
  });
  return g;
}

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

const vary = (t: { x: number; z: number }, k: number) => {
  const n = Math.sin(t.x * 12.9898 + t.z * 78.233 + k * 37.7) * 43758.5453;
  return n - Math.floor(n);
};

// Broadleaf trees: a trunk and a few lumpy blobs of leaves. palette: leaf
// colours (sRGB) to pick from. tall: thin, high jungle trees.
export function leafyTrees(items: { x: number; z: number; r: number; y?: number }[], palette: string[], tall = false, shadows = true) {
  const g = new THREE.Group();
  if (!items.length) return g;
  const trunkGeo = lumpy(new THREE.CylinderGeometry(0.07, 0.14, 1, 7, 3), 0.15, 5, 3);
  trunkGeo.translate(0, 0.5, 0);
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: tall ? 0x4a3d30 : 0x3f3126, roughness: 0.95 }), items.length);
  trunk.castShadow = shadows;
  trunk.receiveShadow = true;
  const BLOBS = 4;
  const leafGeo = lumpy(new THREE.IcosahedronGeometry(1, 2), 0.45, 1.8, 7);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), items.length * BLOBS);
  leaves.castShadow = shadows;
  leaves.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const col = new THREE.Color();
  items.forEach((t, i) => {
    const base = t.y ?? 0;
    const h = t.r * (tall ? 4.6 : 2.6) * (0.85 + vary(t, 1) * 0.35);
    e.set((vary(t, 2) - 0.5) * 0.12, t.x * 3.1, (vary(t, 3) - 0.5) * 0.12);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(t.x, base - 2, t.z), q, new THREE.Vector3(t.r * 1.6, h * (tall ? 0.85 : 0.6) + 2, t.r * 1.6));
    trunk.setMatrixAt(i, m);
    const c = new THREE.Color(palette[Math.floor(vary(t, 4) * palette.length)]);
    for (let j = 0; j < BLOBS; j++) {
      const a = vary(t, 10 + j) * Math.PI * 2;
      const off = j === 0 ? 0 : t.r * (tall ? 0.55 : 0.6) * (0.6 + vary(t, 20 + j) * 0.5);
      const sz = t.r * (j === 0 ? (tall ? 1.1 : 1.0) : 0.7 + vary(t, 30 + j) * 0.25) * (tall ? 1.15 : 1);
      q.setFromEuler(e.set(vary(t, 40 + j) * 3, vary(t, 50 + j) * 3, 0));
      m.compose(
        new THREE.Vector3(t.x + Math.cos(a) * off, base + h * (j === 0 ? 0.9 : 0.72 + vary(t, 60 + j) * 0.2), t.z + Math.sin(a) * off),
        q, new THREE.Vector3(sz, sz * (tall ? 0.55 : 0.78), sz),
      );
      leaves.setMatrixAt(i * BLOBS + j, m);
      leaves.setColorAt(i * BLOBS + j, col.copy(c).multiplyScalar(0.8 + vary(t, 70 + j) * 0.35));
    }
  });
  g.add(trunk, leaves);
  return g;
}

// Saguaro cacti: a ribbed column with an arm or two.
export function cacti(items: { x: number; z: number; r: number; y?: number }[]) {
  const g = new THREE.Group();
  if (!items.length) return g;
  const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 4);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const rib = 0.88 + 0.12 * Math.abs(Math.cos(a * 5));
    const top = p.getY(i) > 0.49 ? 0.6 : 1;
    p.setXYZ(i, p.getX(i) * rib * top, p.getY(i) + 0.5, p.getZ(i) * rib * top);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x4f6b3a, roughness: 0.75 }), items.length * 5);
  mesh.castShadow = mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Quaternion();
  let n = 0;
  items.forEach((t) => {
    const base = (t.y ?? 0) - 1;
    const h = t.r * (5 + vary(t, 1) * 1.5);
    const w = t.r * 0.42;
    m.compose(new THREE.Vector3(t.x, base, t.z), one, new THREE.Vector3(w, h, w));
    mesh.setMatrixAt(n++, m);
    const arms = vary(t, 2) > 0.5 ? 2 : 1;
    for (let k = 0; k < arms; k++) {
      const a = vary(t, 3) * Math.PI * 2 + k * Math.PI;
      const dx = Math.cos(a), dz = Math.sin(a);
      const y0 = base + h * (0.35 + k * 0.15);
      const aw = w * 0.75;
      const reach = t.r * 0.9;
      // elbow going out, then up
      q.setFromAxisAngle(new THREE.Vector3(dz, 0, -dx), Math.PI / 2);
      m.compose(new THREE.Vector3(t.x, y0, t.z), q, new THREE.Vector3(aw, reach, aw));
      mesh.setMatrixAt(n++, m);
      m.compose(new THREE.Vector3(t.x + dx * reach, y0 - aw * 0.3, t.z + dz * reach), one, new THREE.Vector3(aw, h * 0.32, aw));
      mesh.setMatrixAt(n++, m);
    }
  });
  mesh.count = n;
  g.add(mesh);
  return g;
}

// Fine, neutral grit (about white) to break up flat-coloured ground.
let gritCanvas: HTMLCanvasElement | null = null;
export function gritTexture(repeat: number) {
  if (!gritCanvas) {
    const S = 256;
    gritCanvas = document.createElement("canvas");
    gritCanvas.width = gritCanvas.height = S;
    const c = gritCanvas.getContext("2d")!;
    const img = c.createImageData(S, S);
    const d = img.data;
    // Tileable: sample noise on a torus.
    const R = 1.6;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const a = (x / S) * Math.PI * 2, b = (y / S) * Math.PI * 2;
        const nx = Math.cos(a) * R, ny = Math.sin(a) * R, nz = Math.cos(b) * R + Math.sin(b) * 3.1;
        const broad = fbm(nx * 2, ny * 2, nz * 2, 4);
        const fine = noise3(nx * 40, ny * 40, nz * 40 + Math.sin(b) * 40);
        const k = 0.78 + broad * 0.3 + (fine - 0.5) * 0.24;
        const i = (y * S + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = Math.min(255, 255 * k);
        d[i + 3] = 255;
      }
    c.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(gritCanvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  return t;
}
