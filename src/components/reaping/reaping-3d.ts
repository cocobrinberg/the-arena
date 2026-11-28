// The reaping in the town square: the Justice Building, a stage with two
// glass bowls of names, the escort at the microphone, officials behind, the
// district's young people roped into pens facing the stage, and white-clad
// Peacekeepers along the edges. Each name read walks out of the crowd, up the
// aisle and onto the stage. Everything is a function of the ceremony clock,
// so every viewer sees the same thing. Browser only. Units are metres.

import * as THREE from "three";
import { Human, addLighting, makeRenderer } from "@/lib/three/kit";
import { DISTRICT_COLORS, type ReapingSlot, type Tribute } from "@/lib/game";

export type ReapingView = {
  elapsed: number; // ms since the ceremony began (-1 before)
  slot: ReapingSlot | null;
  revealed: number; // names read in this slot
  volunteerOpen: boolean;
  done: boolean;
  tributes: Tribute[];
};

const STAGE_Y = 1.2;
const PODIUM = new THREE.Vector3(0, STAGE_Y, -5.2);
const BOWLS = [new THREE.Vector3(-1.8, STAGE_Y, -5.4), new THREE.Vector3(1.8, STAGE_Y, -5.4)];
const COLS = 12;
const ROWS = 8;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// Where crowd member (col,row) stands; an aisle runs down the middle.
function spot(col: number, row: number) {
  const x = (col - (COLS - 1) / 2) * 1.05 + (col >= COLS / 2 ? 0.9 : -0.9);
  return new THREE.Vector3(x, 0, 0.5 + row * 1.15);
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return { t, cv };
}

// Point along a walk path at distance d.
function along(path: THREE.Vector3[], d: number) {
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i].distanceTo(path[i + 1]);
    if (d <= seg) return { p: path[i].clone().lerp(path[i + 1], seg ? d / seg : 1), dir: path[i + 1].clone().sub(path[i]) };
    d -= seg;
  }
  const n = path.length;
  return { p: path[n - 1].clone(), dir: null };
}
const pathLen = (path: THREE.Vector3[]) => path.slice(1).reduce((s, p, i) => s + p.distanceTo(path[i]), 0);

export class Reaping3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 400);
  private camPos = new THREE.Vector3(0, 9, 24);
  private camLook = new THREE.Vector3(0, 3, -6);
  private escort: Human;
  private officials: Human[] = [];
  private crowd: { h: Human; col: number; row: number }[] = [];
  private tributes = new Map<string, { h: Human; t: Tribute }>();
  private screens: { t: THREE.CanvasTexture; cv: HTMLCanvasElement }[] = [];
  private screenDistrict = -1;
  private crowdDistrict = -1;
  private slip: THREE.Mesh;
  private last = performance.now();
  private salute = 0;
  private clock = 0;

  constructor(canvas: HTMLCanvasElement, tributes: Tribute[]) {
    this.renderer = makeRenderer(canvas);
    addLighting(this.scene, "overcast", 30, this.renderer);
    this.scene.fog = new THREE.Fog(0xb9bcbb, 35, 120);
    this.buildSquare();

    this.escort = new Human("#d6338a", 1.75, "escort", {
      shirt: "#d6338a", pants: "#6a1b9a", hair: "#ff7ac2", hairStyle: 4, skin: "#f6dcc8", sleeves: true, shoes: "#f5d142", tall: 1.02,
    }, false); // costumed: keep the simple figure so the colours show
    this.escort.ring.visible = false;
    this.scene.add(this.escort.root);
    // mayor and two officials at the back of the stage
    [
      { x: -5, look: { shirt: "#2b2b30", pants: "#2b2b30", hair: "#8e8e8e", sleeves: true } },
      { x: 5, look: { shirt: "#3a3a42", pants: "#2b2b30", sleeves: true } },
      { x: 6.4, look: { shirt: "#4a3a34", pants: "#2b2b30", sleeves: true } },
    ].forEach(({ x, look }, i) => {
      const h = new Human("#333", 1.75, "official" + i, look, false);
      h.ring.visible = false;
      h.root.position.set(x, STAGE_Y, -8.4);
      this.officials.push(h);
      this.scene.add(h.root);
    });
    // Peacekeepers along the pens, all in white
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? -1 : 1;
      const h = new Human("#fff", 1.8, "pk" + i, { shirt: "#f2f2f0", pants: "#e8e8e6", shoes: "#1a1a1a", hair: "#f2f2f0", hairStyle: 3, sleeves: true, build: 1.1 }, false);
      h.ring.visible = false;
      h.root.position.set(side * 8.6, 0, 0.5 + (i % 4) * 2.8);
      h.root.rotation.y = -side * 0.4 + Math.PI;
      this.officials.push(h);
      this.scene.add(h.root);
    }
    this.syncTributes(tributes);
    this.slip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.005, 0.08), new THREE.MeshStandardMaterial({ color: 0xfaf7ee }));
    this.scene.add(this.slip);
  }

  private buildSquare() {
    const s = this.scene;
    const std = (color: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      b.castShadow = b.receiveShadow = true;
      s.add(b);
      return b;
    };
    // cobbled square
    const cob = canvasTex(256, 256, (c) => {
      c.fillStyle = "#77716a";
      c.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const v = 100 + ((x * 31 + y * 17) % 40);
          c.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
          c.fillRect(x * 16 + (y % 2) * 8 + 1, y * 16 + 1, 14, 14);
        }
    }).t;
    cob.wrapS = cob.wrapT = THREE.RepeatWrapping;
    cob.repeat.set(30, 30);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: cob, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);

    // Justice Building
    const stone = std(0xb8ab92);
    box(34, 13, 6, stone, 0, 6.5, -15);
    box(36, 1.2, 7, std(0xa3967e), 0, 13.6, -15);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 3, 1), stone);
    ped.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    ped.scale.set(1, 1, 0.5);
    ped.position.set(0, 15.6, -13);
    s.add(ped);
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 11, 14), std(0xcfc3aa));
      c.position.set(-14 + i * 4, 5.5, -11.6);
      c.castShadow = true;
      s.add(c);
    }
    for (let i = 0; i < 3; i++) box(30 - i * 2, 0.3, 1, std(0xa79a82), 0, 0.15 + i * 0.3, -11 + i * -0.4);
    box(4, 6.5, 0.3, std(0x3b2a1e), 0, 3.25, -11.9); // great doors
    // Capitol banners between the columns
    const banner = canvasTex(128, 512, (c) => {
      c.fillStyle = "#8b0d14";
      c.fillRect(0, 0, 128, 512);
      c.strokeStyle = "#d4a017";
      c.lineWidth = 6;
      c.strokeRect(8, 8, 112, 496);
      c.beginPath();
      c.arc(64, 170, 38, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = "#d4a017";
      c.beginPath();
      c.moveTo(64, 130);
      c.lineTo(84, 200);
      c.lineTo(64, 185);
      c.lineTo(44, 200);
      c.closePath();
      c.fill();
      for (let i = 0; i < 5; i++) c.fillRect(30, 280 + i * 30, 68, 6);
    }).t;
    for (const x of [-12, -4, 4, 12]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 8.5), new THREE.MeshStandardMaterial({ map: banner, roughness: 0.8, side: THREE.DoubleSide }));
      b.position.set(x, 7.2, -11.3);
      s.add(b);
    }

    // stage, steps, podium, microphone
    box(18, STAGE_Y, 7, std(0x6b4a2e), 0, STAGE_Y / 2, -7.6);
    box(18.2, 0.08, 7.2, std(0x8b0d14, 0.95), 0, STAGE_Y + 0.02, -7.6); // red carpet
    for (let i = 0; i < 4; i++) box(2.4, 0.3, 0.45, std(0x6b4a2e), 0, 0.15 + i * 0.3, -3.6 - i * 0.4 + 0.45);
    box(0.9, 1.15, 0.6, std(0x3b2a1e), PODIUM.x, STAGE_Y + 0.58, PODIUM.z + 0.55);
    const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5), std(0x222222, 0.3));
    mic.position.set(PODIUM.x, STAGE_Y + 1.4, PODIUM.z + 0.42);
    mic.rotation.x = -0.5;
    s.add(mic);
    // chairs for the officials
    for (const x of [-5, 5, 6.4]) box(0.6, 0.9, 0.6, std(0x4a3020), x, STAGE_Y + 0.45, -9.1);

    // two glass bowls full of folded names
    const glass = new THREE.MeshStandardMaterial({ color: 0xdff3ff, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, depthWrite: false });
    const paper = new THREE.MeshStandardMaterial({ color: 0xf6f1e2, roughness: 0.9 });
    BOWLS.forEach((b, k) => {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 0.8, 12), std(0xd4a017, 0.3));
      stand.position.set(b.x, STAGE_Y + 0.4, b.z);
      s.add(stand);
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), glass);
      bowl.position.set(b.x, STAGE_Y + 1.3, b.z);
      s.add(bowl);
      const slips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.01, 0.05), paper, 160);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < 160; i++) {
        const a = Math.sin(i * 12.9 + k) * 43758.5;
        const r1 = a - Math.floor(a);
        const r2 = (i * 0.618 + k * 0.3) % 1;
        const r3 = ((i * 7.31) % 1);
        const rad = Math.sqrt(r1) * 0.42;
        const y = -0.45 + r3 * 0.45;
        q.setFromEuler(new THREE.Euler(r1 * 6, r2 * 6, r3 * 6));
        m.compose(new THREE.Vector3(b.x + Math.cos(r2 * 6.28) * rad, STAGE_Y + 1.3 + y, b.z + Math.sin(r2 * 6.28) * rad), q, new THREE.Vector3(1, 1, 1));
        slips.setMatrixAt(i, m);
      }
      s.add(slips);
    });

    // big screens either side of the stage
    for (const x of [-13, 13]) {
      box(0.3, 5, 0.3, std(0x222222), x, 2.5, -6);
      const tex = canvasTex(512, 288, () => {});
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.6), new THREE.MeshBasicMaterial({ map: tex.t }));
      scr.position.set(x, 6.6, -5.9);
      scr.rotation.y = -Math.sign(x) * 0.35;
      box(6.7, 3.9, 0.2, std(0x111111), x, 6.6, -6.05).rotation.y = scr.rotation.y;
      s.add(scr);
      this.screens.push(tex);
    }

    // ropes around the pens
    const rope = std(0xc9b48a);
    const post = std(0x5a4632);
    const ropeLine = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 6), rope);
      r.position.set((x0 + x1) / 2, 0.9, (z0 + z1) / 2);
      r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize());
      s.add(r);
      for (const [x, z] of [[x0, z0], [x1, z1]]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8), post);
        p.position.set(x, 0.5, z);
        s.add(p);
      }
    };
    const zEnd = 0.5 + ROWS * 1.15;
    for (const side of [-1, 1]) {
      ropeLine(side * 0.55, -0.3, side * 0.55, zEnd);
      ropeLine(side * 7.9, -0.3, side * 7.9, zEnd);
      ropeLine(side * 0.55, -0.3, side * 7.9, -0.3);
    }
  }

  // The tribute list arrives (and changes, with volunteers) after the scene
  // is built, so add a person for anyone new, hidden until their name is read.
  private syncTributes(tributes: Tribute[]) {
    for (const t of tributes) {
      const have = this.tributes.get(t.id);
      if (have) {
        have.t = t;
        continue;
      }
      const h = new Human(DISTRICT_COLORS[(t.district - 1) % 12], 1.72, t.id);
      h.ring.visible = false;
      h.root.visible = false;
      this.scene.add(h.root);
      this.tributes.set(t.id, { h, t });
    }
  }

  private drawScreens(district: number, text: string) {
    for (const { t, cv } of this.screens) {
      const c = cv.getContext("2d")!;
      const g = c.createLinearGradient(0, 0, 0, 288);
      g.addColorStop(0, "#1a0608");
      g.addColorStop(1, "#000");
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 288);
      c.strokeStyle = "#d4a017";
      c.lineWidth = 8;
      c.strokeRect(6, 6, 500, 276);
      c.fillStyle = "#d4a017";
      c.font = "bold 30px serif";
      c.textAlign = "center";
      c.fillText("THE REAPING", 256, 70);
      c.fillStyle = district > 0 ? DISTRICT_COLORS[(district - 1) % 12] : "#f5f0e0";
      c.font = "bold 72px serif";
      c.fillText(text, 256, 175);
      c.fillStyle = "#bfb59a";
      c.font = "24px serif";
      c.fillText("Live from the square", 256, 240);
      t.needsUpdate = true;
    }
  }

  // Fill the pens with this district's people.
  private fillCrowd(district: number) {
    for (const c of this.crowd) c.h.dispose();
    this.crowd = [];
    // Their best clothes, washed pale: whites, creams, faded blues and greys.
    // Girls stand in the pens on the left, boys on the right, youngest at the front.
    const pale = ["#e9e4d8", "#d9d2c2", "#c9d3dc", "#b8bfc4", "#e2dccb", "#a9b3ba", "#cfc6b4", "#f1efe8"];
    const pants = ["#3b3a36", "#4a4f55", "#5a5246", "#2f3238"];
    for (let row = 0; row < ROWS; row++)
      for (let col = 0; col < COLS; col++) {
        const girl = col < COLS / 2;
        const k = col * 5 + row * 3 + district;
        const shirt = pale[k % pale.length];
        const h = new Human(shirt, 1.5 + row * 0.04 + (k % 3) * 0.03, `d${district}:${col}:${row}`, {
          shirt,
          pants: girl ? shirt : pants[k % pants.length], // dresses read as one colour
          sleeves: k % 3 !== 0,
          hairStyle: girl ? [1, 2, 4, 1, 5][k % 5] : [0, 3, 0, 5][k % 4],
          build: girl ? 0.9 : 1.02,
        }, false); // hundreds of people: the light figure
        h.ring.visible = false;
        const p = spot(col, row);
        const j = hash(`${district}${col}${row}`);
        h.root.position.set(p.x + ((j % 100) / 100 - 0.5) * 0.3, 0, p.z + (((j >> 8) % 100) / 100 - 0.5) * 0.3);
        h.root.rotation.y = Math.PI + (((j >> 16) % 100) / 100 - 0.5) * 0.4;
        h.root.traverse((o) => (o.castShadow = false));
        this.scene.add(h.root);
        this.crowd.push({ h, col, row });
      }
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(v: ReapingView) {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.syncTributes(v.tributes);
    const slot = v.slot;
    const district = slot?.district ?? 0;
    const screenText = v.done ? "TRIBUTES" : slot ? `DISTRICT ${district}` : "PANEM";
    if (this.screenDistrict !== (v.done ? -2 : district)) {
      this.screenDistrict = v.done ? -2 : district;
      this.drawScreens(v.done ? 0 : district, screenText);
    }
    if (slot && slot.district !== this.crowdDistrict) {
      this.crowdDistrict = slot.district;
      this.fillCrowd(slot.district);
    } else if (!this.crowd.length) {
      this.crowdDistrict = 1;
      this.fillCrowd(1);
    }

    // escort: walks to a bowl, reaches in, comes back to read the slip
    const e = this.escort;
    const t = slot ? v.elapsed - slot.start : -1;
    let escortPos = PODIUM.clone();
    let reach = 0;
    let face = 0;
    let holding = false;
    let walking = false;
    if (slot && t >= 0) {
      const draws = slot.tributeIds.length;
      const idx = Math.min(draws - 1, t < slot.reveal ? 0 : Math.floor((t - slot.reveal) / slot.perName) + 1);
      const winStart = idx === 0 ? 0 : slot.reveal + (idx - 1) * slot.perName;
      const winLen = idx === 0 ? slot.reveal : slot.perName;
      const k = clamp01((t - winStart) / winLen);
      const done = t >= slot.reveal + (draws - 1) * slot.perName;
      const bowl = BOWLS[idx % 2];
      const atBowl = bowl.clone().add(new THREE.Vector3(0, 0, 0.75));
      if (!done) {
        if (k < 0.35) { escortPos = PODIUM.clone().lerp(atBowl, k / 0.35); walking = true; }
        else if (k < 0.6) { escortPos = atBowl; reach = Math.sin(((k - 0.35) / 0.25) * Math.PI); face = Math.PI; }
        else if (k < 0.9) { escortPos = atBowl.clone().lerp(PODIUM, (k - 0.6) / 0.3); walking = true; holding = true; }
        else holding = true;
        if (walking) {
          const to = k < 0.35 ? atBowl : PODIUM;
          const from = k < 0.35 ? PODIUM : atBowl;
          face = Math.atan2(to.x - from.x, to.z - from.z);
        }
      } else holding = v.revealed < draws;
    }
    e.root.position.copy(escortPos);
    e.root.rotation.y += (Math.atan2(Math.sin(face - e.root.rotation.y), Math.cos(face - e.root.rotation.y))) * Math.min(1, dt * 10);
    e.setMotion(walking ? 0.5 : 0);
    e.update(dt, { reach, wave: !slot && v.elapsed >= 0 ? 0.8 : 0 });
    this.slip.visible = holding;
    if (holding) this.slip.position.set(escortPos.x - 0.25, STAGE_Y + 1.2, escortPos.z + 0.35);

    for (const o of this.officials) o.update(dt);

    // crowd: still, facing the stage; those in the current slot's district
    // whose name is read step out of it
    const onStage = new Set<string>();
    const ids = slot?.tributeIds ?? [];
    const n = ids.length;
    let walker: THREE.Vector3 | null = null;
    for (const [id, entry] of this.tributes) {
      const i = ids.indexOf(id);
      const h = entry.h;
      if (i < 0 || i >= v.revealed) {
        h.root.visible = false;
        continue;
      }
      h.root.visible = true;
      onStage.add(id);
      const j = hash(id);
      const col = j % COLS;
      const row = 1 + ((j >> 4) % (ROWS - 1));
      const start = spot(col, row);
      const stagePos = new THREE.Vector3((i - (n - 1) / 2) * 1.3 + (n > 1 ? 0 : 1.2), STAGE_Y, -6.9);
      const path = [
        start,
        new THREE.Vector3(0, 0, start.z),
        new THREE.Vector3(0, 0, -3.4),
        new THREE.Vector3(0, STAGE_Y, -4.6),
        new THREE.Vector3(stagePos.x, STAGE_Y, -4.6),
        stagePos,
      ];
      const readAt = slot!.reveal + i * slot!.perName;
      const avail = Math.max(1.2, (slot!.end - slot!.start - readAt) / 1000 - 0.6);
      const len = pathLen(path);
      const speed = Math.max(1.6, len / avail);
      const d = Math.max(0, (t - readAt) / 1000 - 0.4) * speed;
      const { p, dir } = along(path, d);
      h.root.position.copy(p);
      if (dir && d > 0) {
        h.setFacing(dir.x, dir.z);
        h.setMotion(speed > 3 ? 1 : 0.5);
        if (!walker) walker = p;
      } else {
        h.setFacing(0, 1);
        h.setMotion(0);
      }
      h.update(dt);
    }
    // the silent salute, once a district's names are all read, and at the end
    const namesDone = !!slot && t >= slot.reveal + slot.perName * slot.tributeIds.length + 400 && !v.volunteerOpen;
    this.salute += ((v.done || namesDone ? 1 : 0) - this.salute) * Math.min(1, dt * 2.5);
    for (const c of this.crowd) c.h.update(dt, { salute: (c.col * 3 + c.row) % 4 ? this.salute : 0 });
    void onStage;

    // camera: wide over the crowd, then on the stage, following whoever walks up
    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;
    if (v.done || !slot) {
      wantPos = new THREE.Vector3(0, 8.5, 22);
      wantLook = new THREE.Vector3(0, 3, -6);
    } else if (walker) {
      wantPos = new THREE.Vector3(walker.x * 0.5 + 4, 5.5, Math.max(walker.z, -2) + 10);
      wantLook = walker.clone().setY(1.2).add(new THREE.Vector3(0, 0, -2.5));
    } else if (v.revealed === 0) {
      wantPos = new THREE.Vector3(0, 5.5, 13);
      wantLook = new THREE.Vector3(0, 2, -6);
    } else {
      wantPos = new THREE.Vector3(0, 6, 15);
      wantLook = new THREE.Vector3(0, 2, -6.5);
    }
    const k = 1 - Math.pow(0.15, dt);
    this.camPos.lerp(wantPos, k);
    this.camLook.lerp(wantLook, k);
    this.clock += dt;
    this.camera.position.copy(this.camPos).add(new THREE.Vector3(Math.sin(this.clock * 0.7) * 0.06, Math.sin(this.clock * 1.1) * 0.04, 0));
    this.camera.lookAt(this.camLook);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
