// The tribute parade, drawn: the Remake Center doors, an avenue between packed
// Capitol stands, the City Circle and the President's mansion with its
// balcony. Each district's chariot is pulled by a pair of matched horses, and
// its tributes ride in costume: gold and gems for 1, winged helmets for 2,
// trees for 7, flaming capes for 12. Browser only. Metres.

import * as THREE from "three";
import { Human, addLighting, dirtTexture, glowMat, makeRenderer } from "@/lib/three/kit";
import type { Tribute } from "@/lib/game";
import { AVENUE, CIRCLE_R, MANSION_Z, THEMES, chariotAt, featuredAt, type Parade } from "@/lib/parade/parade";

const std = (color: THREE.ColorRepresentation, rough = 0.8, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const cloth2 = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide });
const glow = (color: THREE.ColorRepresentation) =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.4 });

const texCache = new Map<string, THREE.CanvasTexture>();
function canvasTex(key: string, draw: (c: CanvasRenderingContext2D, s: number) => void, size = 256) {
  let t = texCache.get(key);
  if (t) return t;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  draw(cv.getContext("2d")!, size);
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

const patchwork = () =>
  canvasTex("patch", (c, s) => {
    const cols = ["#e63946", "#f4a261", "#2a9d8f", "#e9c46a", "#457b9d", "#8338ec", "#ff006e", "#f1faee", "#06d6a0"];
    const n = 8;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      c.fillStyle = cols[(i * 5 + j * 3 + ((i * j) % 4)) % cols.length];
      c.fillRect((i * s) / n, (j * s) / n, s / n, s / n);
    }
    c.strokeStyle = "rgba(255,255,255,0.7)";
    c.setLineDash([4, 4]);
    for (let i = 1; i < n; i++) {
      c.beginPath(); c.moveTo((i * s) / n, 0); c.lineTo((i * s) / n, s); c.stroke();
      c.beginPath(); c.moveTo(0, (i * s) / n); c.lineTo(s, (i * s) / n); c.stroke();
    }
  });
const cowhide = () =>
  canvasTex("cow", (c, s) => {
    c.fillStyle = "#f4f0e6";
    c.fillRect(0, 0, s, s);
    c.fillStyle = "#1c1611";
    for (const [x, y, r] of [[0.2, 0.15, 0.12], [0.7, 0.3, 0.16], [0.35, 0.55, 0.14], [0.8, 0.75, 0.11], [0.15, 0.85, 0.1], [0.55, 0.9, 0.08]]) {
      c.beginPath();
      c.ellipse(x * s, y * s, r * s, r * s * 0.75, x * 3, 0, Math.PI * 2);
      c.fill();
    }
  });
const net = () =>
  canvasTex("net", (c, s) => {
    c.clearRect(0, 0, s, s);
    c.strokeStyle = "#e9dcc0";
    c.lineWidth = 3;
    for (let i = -s; i < s * 2; i += s / 8) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i + s, s); c.stroke();
      c.beginPath(); c.moveTo(i, s); c.lineTo(i + s, 0); c.stroke();
    }
  });
const banner = () =>
  canvasTex("banner", (c, s) => {
    c.fillStyle = "#8f0f14";
    c.fillRect(0, 0, s, s);
    c.strokeStyle = "#d4a017";
    c.lineWidth = s * 0.03;
    c.strokeRect(s * 0.08, s * 0.03, s * 0.84, s * 0.94);
    c.beginPath();
    c.arc(s / 2, s * 0.3, s * 0.2, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#d4a017";
    c.beginPath();
    c.moveTo(s / 2, s * 0.14); c.lineTo(s * 0.6, s * 0.38); c.lineTo(s * 0.4, s * 0.38);
    c.fill();
  });

class Horse {
  root = new THREE.Group();
  private legs: THREE.Group[] = [];
  private neck = new THREE.Group();
  constructor(coat: string, plume: string) {
    const m = std(coat, 0.55);
    const dark = std(coat === "#121212" || coat === "#1a1a1a" ? "#050505" : "#1d1510", 0.9);
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, pos: number[], scl: number[], rx = 0) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scl[0], scl[1], scl[2]);
      mesh.rotation.x = rx;
      mesh.castShadow = true;
      p.add(mesh);
      return mesh;
    };
    const cap = new THREE.CapsuleGeometry(1, 1, 4, 10);
    const box = new THREE.BoxGeometry(1, 1, 1);
    add(this.root, cap, m, [0, 1.35, 0], [0.32, 0.55, 0.36], Math.PI / 2);
    // a caparison in the district's colours over the back
    add(this.root, box, std(plume, 0.6), [0, 1.62, -0.05], [0.7, 0.06, 0.8]);
    this.neck.position.set(0, 1.55, 0.75);
    this.root.add(this.neck);
    add(this.neck, cap, m, [0, 0.32, 0.12], [0.16, 0.3, 0.18], -0.6);
    add(this.neck, box, m, [0, 0.62, 0.42], [0.2, 0.22, 0.5], 0.5);
    add(this.neck, box, dark, [0, 0.55, 0.0], [0.06, 0.5, 0.25], -0.6); // mane
    const pl = std(plume, 0.5);
    add(this.neck, cap, pl, [0, 1.0, 0.25], [0.07, 0.18, 0.07], -0.3); // headdress plume
    add(this.root, cap, dark, [0, 1.3, -0.95], [0.06, 0.3, 0.06], -0.5); // tail
    for (const [x, z] of [[0.18, 0.6], [-0.18, 0.6], [0.18, -0.6], [-0.18, -0.6]]) {
      const leg = new THREE.Group();
      leg.position.set(x, 1.15, z);
      this.root.add(leg);
      add(leg, cap, m, [0, -0.5, 0], [0.07, 0.45, 0.08]);
      add(leg, box, dark, [0, -1.1, 0.02], [0.12, 0.1, 0.15]);
      this.legs.push(leg);
    }
  }
  // a high-stepping parade trot; at rest, the odd shake of the head
  trot(phase: number, amt: number, clock: number) {
    const offs = [0, Math.PI, Math.PI, 0];
    this.legs.forEach((l, i) => (l.rotation.x = Math.sin(phase + offs[i]) * 0.45 * amt));
    this.root.position.y = Math.abs(Math.sin(phase)) * 0.06 * amt;
    this.neck.rotation.x = -0.1 + Math.sin(phase * 2) * 0.05 * amt + Math.sin(clock * 0.7) * 0.04 * (1 - amt);
  }
}

type Spinner = { obj: THREE.Object3D; axis: "x" | "y" | "z"; speed: number };
type Chariot = { root: THREE.Group; horses: Horse[]; riders: Human[]; phase: number };

export class Parade3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.3, 1200);
  private chariots: Chariot[] = [];
  private camPos = new THREE.Vector3(-AVENUE + 30, 10, 18);
  private camLook = new THREE.Vector3(-AVENUE, 4, 0);
  private shot = "";
  private lastNow = performance.now();
  private clock = 0;
  private flames: THREE.Sprite[] = [];
  private capes: THREE.Mesh[] = [];
  private spinners: Spinner[] = [];
  private president: Human;
  private petals!: THREE.InstancedMesh;
  private petalPos: THREE.Vector3[] = [];

  constructor(canvas: HTMLCanvasElement, private parade: Parade, tributes: Tribute[]) {
    this.renderer = makeRenderer(canvas);
    addLighting(this.scene, "dusk", 140, this.renderer);
    this.scene.fog = new THREE.Fog(0xe6b48a, 220, 800);
    this.buildCity();
    this.president = new Human("#ffffff", 1.75, "president", {
      shirt: "#f4f1ea", pants: "#f4f1ea", shoes: "#d8d4cc", sleeves: true, hair: "#e8e4dc", hairStyle: 0,
    }, false);
    this.president.ring.visible = false;
    this.president.root.position.set(0, 8.1, MANSION_Z - 4);
    this.president.root.rotation.y = Math.PI;
    const rose = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), std("#f5f5f5", 0.6));
    rose.position.set(0.09, 0.4, 0.11);
    this.president.attach("spine", rose); // a white rose in the lapel
    this.scene.add(this.president.root);

    parade.districts.forEach((d, i) => {
      const th = THEMES[d];
      const root = new THREE.Group();
      const body = std(th.chariot, d === 12 ? 0.3 : 0.4, d === 3 || d === 1 ? 0.8 : 0.15);
      const trim = std(th.trim, 0.3, 0.85);
      const car = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.1, 20, 1, true, -Math.PI / 2, Math.PI), body);
      body.side = THREE.DoubleSide;
      car.scale.set(0.95, 1, 0.75);
      car.position.set(0, 0.95, 0.2);
      car.castShadow = true;
      root.add(car);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.3), std("#3a2a1c"));
      floor.position.set(0, 0.42, -0.25);
      root.add(floor);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 20, Math.PI), trim);
      rim.rotation.set(-Math.PI / 2, 0, Math.PI);
      rim.scale.set(1, 0.75, 1);
      rim.position.set(0, 1.5, 0.2);
      root.add(rim);
      for (const x of [1.05, -1.05]) {
        const w = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 20), trim);
        w.rotation.y = Math.PI / 2;
        w.position.set(x, 0.62, -0.3);
        root.add(w);
        for (let k = 0; k < 4; k++) {
          const sp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.15, 0.04), trim);
          sp.position.copy(w.position);
          sp.rotation.x = (k * Math.PI) / 4;
          root.add(sp);
        }
      }
      if (d === 12) {
        // embers trailing off the coal-black car
        for (let f = 0; f < 4; f++) {
          const sp = new THREE.Sprite(glowMat("flame", "rgba(255,220,120,1)", "rgba(255,60,0,0)"));
          sp.position.set((f - 1.5) * 0.5, 1.5, 0.3);
          sp.scale.setScalar(0.7);
          root.add(sp);
          this.flames.push(sp);
        }
      }
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6), std("#3a2a1c"));
      pole.rotation.x = Math.PI / 2;
      pole.position.set(0, 0.9, 1.9);
      root.add(pole);
      const horses = [0.55, -0.55].map((x) => {
        const h = new Horse(th.horse, th.plume);
        h.root.position.set(x, 0, 3.4);
        root.add(h.root);
        return h;
      });
      const team = tributes.filter((t) => t.district === d).slice(0, 4);
      const riders = team.map((t, k) => {
        const h = new Human(th.plume, 1.72, t.id, { ...th.suit, sleeves: true }, false);
        h.ring.visible = false;
        this.dress(h, d, k);
        const cols = Math.min(2, team.length);
        h.root.position.set(cols === 1 ? 0 : k % 2 === 0 ? -0.42 : 0.42, 0.46, -0.1 - Math.floor(k / 2) * 0.55);
        root.add(h.root);
        return h;
      });
      this.scene.add(root);
      this.chariots.push({ root, horses, riders, phase: i * 1.3 });
    });

    // rose petals drifting down from the stands
    const n = 700;
    this.petals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.08), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    const col = new THREE.Color();
    const pal = ["#e11d48", "#f43f5e", "#fb7185", "#ffffff", "#fda4af", "#facc15"];
    for (let i = 0; i < n; i++) {
      this.petalPos.push(new THREE.Vector3((Math.random() - 0.5) * 60, Math.random() * 16, (Math.random() - 0.5) * 60));
      this.petals.setColorAt(i, col.set(pal[i % pal.length]));
    }
    this.petals.frustumCulled = false;
    this.scene.add(this.petals);
  }

  // Costume pieces on the head, torso and around the figure.
  private dress(h: Human, d: number, k: number) {
    const head = { add: (o: THREE.Object3D) => h.attach("head", o) };
    const torso = { add: (o: THREE.Object3D) => h.attach("spine", o) };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: number[], r: number[] = [0, 0, 0], s: number[] = [1, 1, 1]) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(p[0], p[1], p[2]);
      o.rotation.set(r[0], r[1], r[2]);
      o.scale.set(s[0], s[1], s[2]);
      o.castShadow = true;
      return o;
    };
    const cape = (m: THREE.Material, w = 0.46, len = 1.2) => {
      const g = new THREE.PlaneGeometry(w, len, 1, 6);
      g.translate(0, -len / 2, 0);
      const c = mesh(g, m, [0, 0.5, -0.125], [0.12, 0, 0]);
      torso.add(c);
      this.capes.push(c);
    };
    const side = THREE.DoubleSide;
    const gold = std("#d4a017", 0.25, 0.95);
    const band = (m: THREE.Material) => head.add(mesh(new THREE.TorusGeometry(0.098, 0.012, 6, 24), m, [0, 0.05, -0.01], [Math.PI / 2 - 0.15, 0, 0]));
    const cone = (r: number, len: number) => new THREE.ConeGeometry(r, len, 8).translate(0, len / 2, 0);
    switch (d) {
      case 1: { // sunburst crown, gemstones, a shimmering gold cape
        for (let i = 0; i < 9; i++) {
          const a = -1.2 + (i * 2.4) / 8;
          head.add(mesh(cone(0.016, i % 2 ? 0.2 : 0.3), gold, [Math.sin(a) * 0.1, 0.06 + Math.cos(a) * 0.08, -0.06], [0, 0, -a]));
        }
        const gem = new THREE.IcosahedronGeometry(0.028, 0);
        ["#ff3fa4", "#38e1ff", "#a3e635", "#ff3fa4", "#38e1ff"].forEach((c, i) =>
          torso.add(mesh(gem, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.1 }), [-0.08 + i * 0.04, 0.42 - Math.abs(i - 2) * 0.025, 0.105])),
        );
        cape(new THREE.MeshStandardMaterial({ color: "#f2c94c", metalness: 0.85, roughness: 0.25, side }));
        break;
      }
      case 2: { // winged gold helmet, breastplate, crimson cape
        head.add(mesh(new THREE.SphereGeometry(0.112, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), gold, [0, 0.015, -0.01]));
        head.add(mesh(new THREE.BoxGeometry(0.02, 0.07, 0.22), std("#b3202a", 0.7), [0, 0.13, -0.01]));
        for (const sd of [1, -1]) head.add(mesh(new THREE.BoxGeometry(0.008, 0.11, 0.15), gold, [0.115 * sd, 0.07, -0.03], [0, 0, -0.45 * sd]));
        torso.add(mesh(new THREE.BoxGeometry(0.3, 0.26, 0.05), gold, [0, 0.33, 0.1]));
        cape(cloth2("#8b1e1e"));
        break;
      }
      case 3: { // circuit lines, glowing visor, orbiting lights
        const cyan = glow("#38e1ff");
        head.add(mesh(new THREE.TorusGeometry(0.096, 0.01, 6, 24, Math.PI), cyan, [0, 0.015, 0], [Math.PI / 2, 0, Math.PI]));
        for (const [x, y, w, hh] of [[-0.06, 0.3, 0.008, 0.3], [0.06, 0.3, 0.008, 0.3], [0, 0.42, 0.13, 0.008], [0, 0.22, 0.13, 0.008], [0, 0.3, 0.008, 0.16]])
          torso.add(mesh(new THREE.BoxGeometry(w, hh, 0.01), cyan, [x, y, 0.108]));
        const orbit = new THREE.Group();
        orbit.position.y = 1.25;
        for (let i = 0; i < 3; i++) {
          const sp = new THREE.Sprite(glowMat("cyan", "rgba(160,245,255,1)", "rgba(0,200,255,0)"));
          const a = (i / 3) * Math.PI * 2;
          sp.position.set(Math.cos(a) * 0.45, Math.sin(a * 2) * 0.1, Math.sin(a) * 0.45);
          sp.scale.setScalar(0.16);
          orbit.add(sp);
        }
        h.root.add(orbit);
        this.spinners.push({ obj: orbit, axis: "y", speed: 1.6 + k * 0.3 });
        break;
      }
      case 4: { // seashell crown and a net cape
        band(std("#f2e4d0", 0.4, 0.2));
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          head.add(mesh(cone(0.022, 0.08), std(i % 2 ? "#f6d5c8" : "#fff4ea", 0.3), [Math.sin(a) * 0.095, 0.06, Math.cos(a) * 0.095 - 0.01], [0, a, 0]));
        }
        torso.add(mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 18), std("#f8f4ee", 0.2, 0.3), [0, 0.5, 0.02], [Math.PI / 2 - 0.25, 0, 0]));
        cape(new THREE.MeshStandardMaterial({ map: net(), transparent: true, alphaTest: 0.4, side, roughness: 0.9 }), 0.6, 1.3);
        break;
      }
      case 5: { // a lightning bolt across the chest and a crackling halo
        const bolt = new THREE.Shape();
        [[0.02, 0.12], [-0.05, 0.0], [0.0, 0.0], [-0.03, -0.12], [0.06, 0.02], [0.01, 0.02], [0.05, 0.12]].forEach(([x, y], i) => (i ? bolt.lineTo(x, y) : bolt.moveTo(x, y)));
        torso.add(mesh(new THREE.ShapeGeometry(bolt), glow("#ffd23f"), [0, 0.32, 0.112], [0, 0, 0], [1.3, 1.3, 1]));
        band(glow("#ffd23f"));
        const halo = mesh(new THREE.TorusGeometry(0.5, 0.012, 6, 40), glow("#ffe680"), [0, 1.1, 0], [Math.PI / 2 - 0.25, 0, 0]);
        h.root.add(halo);
        this.spinners.push({ obj: halo, axis: "z", speed: 2.2 });
        break;
      }
      case 6: { // a golden wheel turning behind the head
        const wheel = new THREE.Group();
        wheel.position.set(0, 0.03, -0.13);
        wheel.add(mesh(new THREE.TorusGeometry(0.2, 0.014, 6, 32), gold, [0, 0, 0]));
        for (let i = 0; i < 6; i++) wheel.add(mesh(new THREE.BoxGeometry(0.012, 0.4, 0.01), gold, [0, 0, 0], [0, 0, (i * Math.PI) / 6]));
        head.add(wheel);
        this.spinners.push({ obj: wheel, axis: "z", speed: 1.4 });
        torso.add(mesh(new THREE.BoxGeometry(0.035, 0.5, 0.01), std("#f4f4f4", 0.5), [0.05, 0.25, 0.107]));
        break;
      }
      case 7: { // dressed as trees
        const leaf = ["#3f7d2a", "#4f8a2b", "#2f6b22", "#5c9a34"];
        head.add(mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.16), std("#5b3a1e"), [0, 0.13, -0.01]));
        [[0, 0.3, 0, 0.15], [0.1, 0.24, 0.02, 0.11], [-0.1, 0.24, 0.01, 0.11], [0, 0.24, -0.1, 0.12], [0.05, 0.38, -0.03, 0.1], [-0.05, 0.36, 0.05, 0.09]].forEach(([x, y, z, r], i) =>
          head.add(mesh(new THREE.IcosahedronGeometry(r, 1), std(leaf[i % 4], 0.9), [x, y, z])),
        );
        for (const sd of [1, -1]) torso.add(mesh(new THREE.IcosahedronGeometry(0.08, 1), std(leaf[1], 0.9), [0.17 * sd, 0.5, -0.02]));
        break;
      }
      case 8: { // a patchwork cape and headscarf
        cape(new THREE.MeshStandardMaterial({ map: patchwork(), side, roughness: 0.85 }), 0.64, 1.3);
        band(new THREE.MeshStandardMaterial({ map: patchwork(), roughness: 0.85 }));
        break;
      }
      case 9: { // a crown of wheat
        band(std("#c9a25a", 0.7));
        const stalk = std("#d9b26a", 0.8);
        const ear = new THREE.SphereGeometry(1, 8, 6);
        for (let i = 0; i < 9; i++) {
          const a = -1.1 + (i * 2.2) / 8;
          const g = new THREE.Group();
          g.position.set(Math.sin(a) * 0.09, 0.06, -0.03 + Math.cos(a) * 0.02);
          g.rotation.z = -a * 0.5;
          g.add(mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.26), stalk, [0, 0.13, 0]));
          g.add(mesh(ear, std("#e8c36a", 0.7), [0, 0.28, 0], [0, 0, 0], [0.018, 0.055, 0.018]));
          head.add(g);
        }
        cape(cloth2("#c9a25a"), 0.46, 1.0);
        break;
      }
      case 10: { // horns and cowhide
        for (const sd of [1, -1]) head.add(mesh(cone(0.025, 0.17), std("#f2ead8", 0.4), [0.08 * sd, 0.07, 0], [0, 0, -1.05 * sd]));
        cape(new THREE.MeshStandardMaterial({ map: cowhide(), side, roughness: 0.9 }), 0.56, 1.25);
        break;
      }
      case 11: { // a crown of fruit and a cape of leaves
        band(std("#3f7d20", 0.8));
        const fruit = ["#c81d25", "#f28c28", "#6a2c70", "#f2c14e"];
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          head.add(mesh(new THREE.SphereGeometry(0.03, 10, 8), std(fruit[i % 4], 0.35), [Math.sin(a) * 0.1, 0.08, Math.cos(a) * 0.1 - 0.01]));
        }
        cape(cloth2("#4c8c2b"), 0.52, 1.2);
        break;
      }
      case 12: { // plain black, until the capes and headdress catch fire
        const add = (parent: { add(o: THREE.Object3D): void }, x: number, y: number, z: number, s: number) => {
          const sp = new THREE.Sprite(glowMat("flame", "rgba(255,220,120,1)", "rgba(255,60,0,0)"));
          sp.position.set(x, y, z);
          sp.scale.setScalar(s);
          sp.userData.s = s;
          parent.add(sp);
          this.flames.push(sp);
        };
        for (let f = 0; f < 9; f++) add(torso, ((f % 3) - 1) * 0.15, 0.45 - f * 0.13, -0.22 - (f % 2) * 0.12, 0.5 + (f % 3) * 0.15);
        for (let f = 0; f < 3; f++) add(head, (f - 1) * 0.06, 0.16, -0.03, 0.22);
        break;
      }
    }
  }

  private buildCity() {
    const s = this.scene;
    const R = CIRCLE_R;
    const stone = new THREE.MeshStandardMaterial({ map: dirtTexture(60), color: "#e7ded0", roughness: 0.95 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), stone);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);
    // the avenue: a red carpet of a road with gold edging
    const road = new THREE.Mesh(new THREE.PlaneGeometry(AVENUE + 80, 12), std("#7a1e22", 0.9));
    road.rotation.x = -Math.PI / 2;
    road.position.set(-(AVENUE + 80) / 2 + 2, 0.01, 0);
    road.receiveShadow = true;
    s.add(road);
    for (const z of [6.1, -6.1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(AVENUE + 80, 0.06, 0.25), std("#d4a017", 0.3, 0.9));
      edge.position.set(-(AVENUE + 80) / 2 + 2, 0.03, z);
      s.add(edge);
    }
    // the City Circle: a polished ring of road round a fountain
    const ring = new THREE.Mesh(new THREE.RingGeometry(R - 6, R + 6, 96), std("#7a1e22", 0.9));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.012, R);
    ring.receiveShadow = true;
    s.add(ring);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(R - 6, 64), std("#ece5d8", 0.6));
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(0, 0.014, R);
    s.add(inner);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.5, 0.9, 40), std("#f1ece2", 0.5));
    basin.position.set(0, 0.45, R);
    s.add(basin);
    const water = new THREE.Mesh(new THREE.CircleGeometry(8.6, 40), new THREE.MeshStandardMaterial({ color: "#7cc3d8", roughness: 0.05, metalness: 0.3 }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0.85, R);
    s.add(water);

    // stands: stepped tiers along the avenue and round the circle, packed
    const tierMats = [std("#e9e1d0"), std("#d8cdb6")];
    const people = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.0, 0.4), std("#fff", 0.6), 9000);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 8, 6), std("#e8c4a0", 0.7), 9000);
    const loud = ["#ff3fa4", "#7c3aed", "#22d3ee", "#facc15", "#f97316", "#10b981", "#f43f5e", "#a3e635", "#ffffff", "#60a5fa", "#c084fc"];
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    let n = 0;
    const TIERS = 8;
    // a straight run of stands from (x0,z0) to (x1,z1), stepping away along (nx,nz)
    const stand = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      for (let k = 0; k < TIERS; k++) {
        const off = k * 1.5 + 0.75;
        const hgt = (k + 1) * 0.85;
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.5, hgt, len), tierMats[k % 2]);
        step.position.set((x0 + x1) / 2 + nx * off, hgt / 2, (z0 + z1) / 2 + nz * off);
        step.rotation.y = yaw;
        step.receiveShadow = true;
        s.add(step);
        const per = Math.floor(len / 0.72);
        for (let i = 0; i < per && n < 9000; i++) {
          if (Math.sin(i * 1.7 + k * 2.3) > 0.88) continue;
          const f = (i + 0.5) / per;
          const x = x0 + (x1 - x0) * f + nx * off;
          const z = z0 + (z1 - z0) * f + nz * off;
          m.makeTranslation(x, hgt + 0.5, z);
          people.setMatrixAt(n, m);
          people.setColorAt(n, col.set(loud[(i * 7 + k * 3) % loud.length]));
          m.makeTranslation(x, hgt + 1.17, z);
          heads.setMatrixAt(n, m);
          n++;
        }
      }
    };
    stand(-AVENUE + 6, 9, -62, 9, 0, 1);
    stand(-AVENUE + 6, -9, -22, -9, 0, -1);
    const SEG = 56;
    const RR = R + 9;
    for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * Math.PI * 2;
      const a1 = ((i + 1) / SEG) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const p0 = [RR * Math.sin(a0), R - RR * Math.cos(a0)];
      const p1 = [RR * Math.sin(a1), R - RR * Math.cos(a1)];
      const mid = [RR * Math.sin(am), R - RR * Math.cos(am)];
      if (mid[0] < 6 && Math.abs(mid[1]) < 15) continue; // where the avenue comes in
      if (mid[0] < -50) continue;
      if (mid[1] > 2 * R - 2 && Math.abs(mid[0]) < 34) continue; // the mansion's forecourt
      stand(p0[0], p0[1], p1[0], p1[1], Math.sin(am), -Math.cos(am));
    }
    people.count = heads.count = n;
    s.add(people, heads);

    // lamps along the avenue
    const lampMat = std("#2b2b2b", 0.5, 0.6);
    for (let x = -AVENUE + 10; x < -10; x += 16)
      for (const z of [7.2, -7.2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5), lampMat);
        post.position.set(x, 2.5, z);
        s.add(post);
        const g = new THREE.Sprite(glowMat("lamp", "rgba(255,240,200,1)", "rgba(255,200,120,0)"));
        g.position.set(x, 5.2, z);
        g.scale.setScalar(1.6);
        s.add(g);
      }

    // the Remake Center, with the tunnel the chariots roll out of
    const facade = std("#d9dee4", 0.35, 0.3);
    const L = 80;
    for (const [z, w] of [[-16, 20], [16, 20]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(L, 24, w), facade);
      b.position.set(-AVENUE - L / 2, 12, z);
      b.castShadow = true;
      s.add(b);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(L, 14, 12), facade);
    lintel.position.set(-AVENUE - L / 2, 17, 0);
    s.add(lintel);
    const tunnel = new THREE.Mesh(new THREE.BoxGeometry(L, 0.1, 12), std("#1a1414"));
    tunnel.position.set(-AVENUE - L / 2, 9.95, 0);
    s.add(tunnel);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6, 0.35, 8, 24, Math.PI), std("#d4a017", 0.3, 0.9));
    arch.rotation.y = Math.PI / 2;
    arch.position.set(-AVENUE + 0.1, 4, 0);
    arch.scale.set(1, 0.95, 1);
    s.add(arch);

    // the President's mansion: a white colonnade with a balcony and red banners
    const white = std("#f3f0ea", 0.4, 0.1);
    const house = new THREE.Mesh(new THREE.BoxGeometry(70, 20, 30), white);
    house.position.set(0, 10, MANSION_Z + 15);
    house.castShadow = true;
    s.add(house);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(74, 1.6, 34), std("#d4a017", 0.35, 0.8));
    cornice.position.set(0, 20.8, MANSION_Z + 15);
    s.add(cornice);
    for (let i = 0; i < 12; i++) {
      const x = -33 + i * 6;
      if (Math.abs(x) < 6) continue;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 18, 14), white);
      c.position.set(x, 9, MANSION_Z - 1.5);
      c.castShadow = true;
      s.add(c);
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 7), white);
    slab.position.set(0, 7.8, MANSION_Z - 3.5);
    slab.castShadow = true;
    s.add(slab);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(14, 0.12, 0.12), std("#d4a017", 0.3, 0.9));
    rail.position.set(0, 9.1, MANSION_Z - 7);
    s.add(rail);
    for (let i = 0; i < 15; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2), std("#d4a017", 0.3, 0.9));
      b.position.set(-7 + i, 8.5, MANSION_Z - 7);
      s.add(b);
    }
    for (const x of [-5, 5]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 7.6, 12), white);
      p.position.set(x, 3.8, MANSION_Z - 6);
      s.add(p);
    }
    const doorway = new THREE.Mesh(new THREE.PlaneGeometry(4, 6), std("#2a1a12", 0.6));
    doorway.position.set(0, 11.1, MANSION_Z - 0.01);
    doorway.rotation.y = Math.PI;
    s.add(doorway);
    const bmat = new THREE.MeshStandardMaterial({ map: banner(), roughness: 0.8, side: THREE.DoubleSide });
    for (const x of [-27, -15, 15, 27]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(4, 15), bmat);
      b.position.set(x, 11, MANSION_Z - 2.6);
      b.rotation.y = Math.PI;
      s.add(b);
    }

    // the Capitol skyline beyond the stands: pale towers, glass and gold spires
    const towerMats = ["#dfe6ec", "#c9d4de", "#eef1f4", "#b7c3cf"].map((c) => std(c, 0.25, 0.4));
    const spire = std("#d4a017", 0.3, 0.9);
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * Math.PI * 2 + Math.sin(i * 3.1) * 0.03;
      const dist = 170 + ((i * 37) % 70);
      const hgt = 45 + ((i * 53) % 100);
      const w = 10 + ((i * 17) % 14);
      const tower = new THREE.Mesh(i % 3 ? new THREE.BoxGeometry(w, hgt, w) : new THREE.CylinderGeometry(w * 0.4, w * 0.6, hgt, 8), towerMats[i % 4]);
      tower.position.set(Math.cos(a) * dist * 1.25 - 30, hgt / 2, Math.sin(a) * dist + R);
      s.add(tower);
      if (i % 4 === 0) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(w * 0.35, 25, 6), spire);
        tip.position.set(tower.position.x, hgt + 12, tower.position.z);
        s.add(tip);
      }
    }
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // follow: the chariot index to keep the camera on, or -1 for the broadcast
  // director, which cuts from district to district in procession order.
  render(t: number, follow: number) {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.clock += dt;
    const p = this.parade;
    const at = p.districts.map((_, i) => chariotAt(p, i, t));
    at.forEach((c, i) => {
      const ch = this.chariots[i];
      ch.root.position.set(c.x, 0, c.z);
      ch.root.rotation.y = c.yaw;
      ch.phase += dt * c.speed * 1.5;
      for (const h of ch.horses) h.trot(ch.phase, Math.min(1, c.speed / 3), this.clock);
      ch.riders.forEach((r, k) => {
        const on = Math.sin(this.clock * 0.5 + k * 2.1 + i) > -0.4;
        const left = r.root.position.x > 0;
        const cheer = t > p.arrive + 8.5 ? 1 : 0;
        r.update(dt, left ? { salute: on || cheer ? 0.8 : 0 } : { wave: on || cheer ? 0.9 : 0 });
      });
    });
    for (const c of this.capes) c.rotation.x = 0.15 + Math.sin(this.clock * 3 + c.id) * 0.06;
    for (const sp of this.spinners) sp.obj.rotation[sp.axis] += dt * sp.speed;
    this.flames.forEach((sp, k) => {
      const base = (sp.userData.s as number) ?? 0.7;
      sp.scale.setScalar(base * (1 + Math.sin(this.clock * 14 + k * 1.7) * 0.25));
    });
    const speech = t > p.arrive + 3.5 && t < p.arrive + 8.5;
    this.president.update(dt, { raise: speech ? 0.85 : 0, wave: t > p.arrive + 8.5 ? 0.6 : 0 });

    // the camera
    let want: THREE.Vector3;
    let look: THREE.Vector3;
    let shot: string;
    let fov = 42;
    if (t < 0.5) {
      shot = "doors";
      want = new THREE.Vector3(-AVENUE + 32, 9, 16);
      look = new THREE.Vector3(-AVENUE, 3.5, 0);
    } else if (t > p.arrive + 3.5 && t < p.arrive + 8.5) {
      shot = "president";
      const k = (t - p.arrive - 3.5) / 5;
      want = new THREE.Vector3(3.6 - k, 10.1, MANSION_Z - 11.5 + k * 1.5);
      look = new THREE.Vector3(0, 9.6, MANSION_Z - 4);
    } else if (t >= p.arrive + 8.5) {
      // over the President's shoulder, down onto the chariots
      shot = "balcony";
      const k = Math.min(1, (t - p.arrive - 8.5) / 4.5);
      want = new THREE.Vector3(2.4 + k * 1.5, 11.6 + k, MANSION_Z - 1.2);
      look = new THREE.Vector3(0, 0.5, CIRCLE_R + 12 - k * 6);
    } else if (t >= p.arrive - 1.5) {
      shot = "circle";
      const k = Math.max(0, t - p.arrive + 1.5) / 5;
      want = new THREE.Vector3(0, 6.5 + k * 2, -10 + k * 4);
      look = new THREE.Vector3(0, 4, CIRCLE_R + 25);
    } else {
      const idx = follow >= 0 ? follow : featuredAt(p, t);
      const c = at[idx];
      const inX = -c.dz;
      const inZ = c.dx; // towards the inside of the circle
      if (follow >= 0) {
        shot = "follow";
        want = new THREE.Vector3(c.x - c.dx * 4 + inX * 6.5, 5, c.z - c.dz * 4 + inZ * 6.5);
        look = new THREE.Vector3(c.x + c.dx * 3, 1.8, c.z + c.dz * 3);
      } else {
        const k = Math.min(1, Math.max(0, (t - 1 - idx * p.featureEvery) / p.featureEvery));
        if (k < 0.55) {
          // open on a close-up of the riders' costumes, slowly pushing in
          shot = "close" + idx;
          fov = 30;
          const push = k / 0.55;
          const ahead = 3.1 - push * 0.4;
          const side = 1.9 - push * 0.3;
          want = new THREE.Vector3(c.x + c.dx * ahead + inX * side, 2.3, c.z + c.dz * ahead + inZ * side);
          look = new THREE.Vector3(c.x - c.dx * 0.1, 1.9, c.z - c.dz * 0.1);
        } else {
          // then cut wide: a long-lens tracking shot of the whole chariot
          shot = "feature" + idx;
          const w = (k - 0.55) / 0.45;
          const ahead = 6.5 - w * 2.5;
          want = new THREE.Vector3(c.x + c.dx * ahead + inX * 5.5, 3.1 + w * 0.4, c.z + c.dz * ahead + inZ * 5.5);
          look = new THREE.Vector3(c.x + c.dx * 0.3, 2.0, c.z + c.dz * 0.3);
        }
      }
    }
    // the broadcast cuts between shots; following a chariot glides
    if (shot !== this.shot && shot !== "follow") {
      this.camPos.copy(want);
      this.camLook.copy(look);
    }
    this.shot = shot;
    const k = 1 - Math.pow(shot === "follow" ? 0.05 : 0.0005, dt);
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, k);
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // petals drift down around wherever the camera is looking
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    this.petalPos.forEach((pp, i) => {
      pp.y -= dt * (0.9 + (i % 5) * 0.15);
      pp.x += Math.sin(this.clock * 0.8 + i) * dt * 0.6;
      if (pp.y < 0 || pp.distanceTo(this.camLook) > 45) {
        pp.set(this.camLook.x + (Math.random() - 0.5) * 50, 6 + Math.random() * 12, this.camLook.z + (Math.random() - 0.5) * 50);
      }
      e.set(this.clock * 2 + i, this.clock * 1.3 + i * 0.7, 0);
      mat.compose(pp, q.setFromEuler(e), one);
      this.petals.setMatrixAt(i, mat);
    });
    this.petals.instanceMatrix.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
