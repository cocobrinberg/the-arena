// The chariot race, drawn: a sand oval inside packed Capitol stands, a
// golden finish arch, and one chariot per district pulled by two horses with
// the district's tributes standing in it, waving. Browser only. Metres.

import * as THREE from "three";
import { Human, addLighting, dirtTexture, glowMat, grassTexture, makeRenderer } from "@/lib/three/kit";
import { DISTRICT_COLORS, type Tribute } from "@/lib/game";
import { FINISH_S, LANE_MAX, LAP, RADIUS, STRAIGHT, raceAt, trackPoint, type Race } from "@/lib/parade/race";

const std = (color: THREE.ColorRepresentation, rough = 0.8, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

class Horse {
  root = new THREE.Group();
  private legs: THREE.Group[] = [];
  private neck = new THREE.Group();
  constructor(coat: string) {
    const m = std(coat, 0.7);
    const dark = std("#1d1510", 0.9);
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
    this.neck.position.set(0, 1.55, 0.75);
    this.root.add(this.neck);
    add(this.neck, cap, m, [0, 0.32, 0.12], [0.16, 0.3, 0.18], -0.6);
    add(this.neck, box, m, [0, 0.62, 0.42], [0.2, 0.22, 0.5], 0.5);
    add(this.neck, box, dark, [0, 0.55, 0.0], [0.06, 0.5, 0.25], -0.6); // mane
    add(this.neck, box, std("#d4a017", 0.3, 0.8), [0, 0.9, 0.2], [0.04, 0.3, 0.04]); // plume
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
  gallop(phase: number, amt: number) {
    const offs = [0, 0.5, 2.6, 3.1];
    this.legs.forEach((l, i) => (l.rotation.x = Math.sin(phase + offs[i]) * 0.7 * amt));
    this.root.position.y = Math.abs(Math.sin(phase)) * 0.12 * amt;
    this.neck.rotation.x = Math.sin(phase) * 0.12 * amt;
  }
}

type Chariot = { root: THREE.Group; horses: Horse[]; riders: Human[]; phase: number; last: number };

export class Race3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.3, 900);
  private chariots: Chariot[] = [];
  private camPos = new THREE.Vector3(0, 30, 80);
  private camLook = new THREE.Vector3();
  private lastT = 0;
  private lastNow = performance.now();
  private flames: THREE.Group[] = [];
  private clock = 0;

  constructor(canvas: HTMLCanvasElement, private race: Race, tributes: Tribute[]) {
    this.renderer = makeRenderer(canvas);
    addLighting(this.scene, "dusk", 120, this.renderer);
    this.scene.fog = new THREE.Fog(0xf0b878, 200, 700);
    this.buildStadium();
    const coats = ["#3b2416", "#6b3e1f", "#1a1a1a", "#e8e2d6", "#8a5a33", "#555"];
    race.districts.forEach((d, i) => {
      const color = DISTRICT_COLORS[(d - 1) % 12];
      const root = new THREE.Group();
      // the car: an open, curved front with big wheels
      const car = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.1, 20, 1, true, -Math.PI / 2, Math.PI), std(color, 0.35, 0.6));
      car.material.side = THREE.DoubleSide;
      car.scale.set(0.95, 1, 0.75);
      car.position.set(0, 0.95, 0.2);
      car.castShadow = true;
      root.add(car);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.3), std("#5a3b22"));
      floor.position.set(0, 0.42, -0.25);
      root.add(floor);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 20, Math.PI), std("#d4a017", 0.3, 0.9));
      trim.rotation.x = -Math.PI / 2;
      trim.scale.set(1, 0.75, 1);
      trim.position.set(0, 1.5, 0.2);
      trim.rotation.z = Math.PI;
      root.add(trim);
      for (const x of [1.05, -1.05]) {
        const w = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 20), std("#d4a017", 0.35, 0.9));
        w.rotation.y = Math.PI / 2;
        w.position.set(x, 0.62, -0.3);
        root.add(w);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.15, 10), std("#222"));
        hub.rotation.z = Math.PI / 2;
        hub.position.copy(w.position);
        root.add(hub);
      }
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6), std("#5a3b22"));
      pole.rotation.x = Math.PI / 2;
      pole.position.set(0, 0.9, 1.9);
      root.add(pole);
      const horses = [0.55, -0.55].map((x, k) => {
        const h = new Horse(d === 12 ? "#121212" : coats[(i * 2 + k) % coats.length]);
        h.root.position.set(x, 0, 3.4);
        root.add(h.root);
        return h;
      });
      const team = tributes.filter((t) => t.district === d).slice(0, 4);
      const riders = team.map((t, k) => {
        // parade costumes: head to toe in the district's colour
        // District 12 rides in black, their capes trailing flames
        const fire = d === 12;
        const suit = fire ? "#141210" : color;
        const h = new Human(color, 1.72, t.id, { shirt: suit, pants: suit, sleeves: true, shoes: fire ? "#141210" : "#d4a017" });
        h.ring.visible = false;
        if (fire) {
          const flames = new THREE.Group();
          for (let f = 0; f < 7; f++) {
            const sp = new THREE.Sprite(glowMat("flame", "rgba(255,220,120,1)", "rgba(255,60,0,0)"));
            sp.position.set((f % 3 - 1) * 0.18, 0.9 + f * 0.13, -0.25 - (f % 2) * 0.15);
            sp.scale.setScalar(0.55 + (f % 3) * 0.15);
            flames.add(sp);
          }
          h.root.add(flames);
          this.flames.push(flames);
        }
        const cols = Math.min(2, team.length);
        h.root.position.set(cols === 1 ? 0 : k % 2 === 0 ? -0.42 : 0.42, 0.46, -0.1 - Math.floor(k / 2) * 0.55);
        root.add(h.root);
        return h;
      });
      this.scene.add(root);
      this.chariots.push({ root, horses, riders, phase: i, last: 0 });
    });
  }

  private buildStadium() {
    const s = this.scene;
    const h = STRAIGHT / 2;
    const ring = (inner: number, outer: number) => {
      const shape = new THREE.Shape();
      shape.absarc(h, 0, outer, -Math.PI / 2, Math.PI / 2, false);
      shape.absarc(-h, 0, outer, Math.PI / 2, (Math.PI * 3) / 2, false);
      if (inner > 0) {
        const hole = new THREE.Path();
        hole.absarc(h, 0, inner, -Math.PI / 2, Math.PI / 2, false);
        hole.absarc(-h, 0, inner, Math.PI / 2, (Math.PI * 3) / 2, false);
        shape.holes.push(hole);
      }
      const g = new THREE.ShapeGeometry(shape, 48);
      g.rotateX(Math.PI / 2);
      return g;
    };
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ map: dirtTexture(140), color: "#c4bcae", roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    s.add(ground);
    // shape UVs are in metres, so these repeats give one tile every few metres
    const track = new THREE.Mesh(ring(RADIUS - LANE_MAX - 1.5, RADIUS + LANE_MAX + 1.5), new THREE.MeshStandardMaterial({ map: dirtTexture(0.16), color: "#f0d9b5", roughness: 1 }));
    track.receiveShadow = true;
    s.add(track);
    const infield = new THREE.Mesh(ring(0, RADIUS - LANE_MAX - 1.5), new THREE.MeshStandardMaterial({ map: grassTexture(0.08), color: "#b5c49a", roughness: 1 }));
    infield.position.y = 0.01;
    infield.receiveShadow = true;
    s.add(infield);
    // white rail lines
    for (const r of [RADIUS - LANE_MAX - 1.5, RADIUS + LANE_MAX + 1.5]) {
      const line = new THREE.Mesh(ring(r - 0.15, r + 0.15), std("#f3eee2"));
      line.position.y = 0.02;
      s.add(line);
    }
    // golden obelisks on the infield
    for (const x of [-h, 0, h]) {
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, 14, 4), std("#d4a017", 0.3, 0.9));
      ob.position.set(x, 7, 0);
      ob.castShadow = true;
      s.add(ob);
    }
    // stands: stepped tiers all round, packed with a bright Capitol crowd
    const tiers = 9;
    const people = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1.1, 0.45), std("#fff", 0.6), 7000);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 8, 6), std("#e8c4a0", 0.7), 7000);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    let n = 0;
    const loud = ["#ff3fa4", "#7c3aed", "#22d3ee", "#facc15", "#f97316", "#10b981", "#f43f5e", "#a3e635", "#ffffff", "#60a5fa"];
    for (let k = 0; k < tiers; k++) {
      const r0 = RADIUS + LANE_MAX + 5 + k * 1.6;
      const step = new THREE.Mesh(ring(r0, r0 + 1.6), std(k % 2 ? "#e9e1d0" : "#d8cdb6"));
      step.position.y = k * 0.9;
      step.receiveShadow = true;
      s.add(step);
      const riser = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), std("#bfb39a"));
      void riser;
      const per = Math.floor((2 * STRAIGHT + 2 * Math.PI * r0) / 0.75);
      for (let i = 0; i < per && n < 7000; i++) {
        if (Math.sin(i * 1.7 + k) > 0.85) continue;
        const L2 = 2 * STRAIGHT + 2 * Math.PI * (r0 + 0.8);
        const p = trackPoint(((i / per) * L2 * LAP) / L2, r0 + 0.8 - RADIUS);
        const y = k * 0.9 + 0.55 + 0.45;
        m.makeTranslation(p.x, y, p.z);
        people.setMatrixAt(n, m);
        people.setColorAt(n, col.set(loud[(i * 7 + k * 3) % loud.length]));
        m.makeTranslation(p.x, y + 0.75, p.z);
        heads.setMatrixAt(n, m);
        n++;
      }
    }
    people.count = heads.count = n;
    s.add(people, heads);
    // the Capitol beyond the stands: pale towers, glass and gold spires
    const towerMats = ["#dfe6ec", "#c9d4de", "#eef1f4", "#b7c3cf"].map((c) => std(c, 0.25, 0.4));
    const spire = std("#d4a017", 0.3, 0.9);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2 + Math.sin(i * 3.1) * 0.03;
      const dist = 150 + ((i * 37) % 60);
      const hgt = 40 + ((i * 53) % 90);
      const w = 10 + ((i * 17) % 14);
      const tower = new THREE.Mesh(i % 3 ? new THREE.BoxGeometry(w, hgt, w) : new THREE.CylinderGeometry(w * 0.4, w * 0.6, hgt, 8), towerMats[i % 4]);
      tower.position.set(Math.cos(a) * dist * 1.4, hgt / 2, Math.sin(a) * dist);
      s.add(tower);
      if (i % 4 === 0) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(w * 0.35, 25, 6), spire);
        tip.position.set(tower.position.x, hgt + 12, tower.position.z);
        s.add(tip);
      }
    }

    // finish arch
    const fin = trackPoint(FINISH_S, 0);
    const gold = std("#d4a017", 0.3, 0.9);
    for (const off of [-LANE_MAX - 2, LANE_MAX + 2]) {
      const p = trackPoint(FINISH_S, off);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9, 0.8), gold);
      post.position.set(p.x, 4.5, p.z);
      post.castShadow = true;
      s.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, LANE_MAX * 2 + 5), gold);
    beam.position.set(fin.x, 9, fin.z);
    s.add(beam);
    const chk = document.createElement("canvas");
    chk.width = 64;
    chk.height = 8;
    const c = chk.getContext("2d")!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
      c.fillStyle = (i + j) % 2 ? "#111" : "#fff";
      c.fillRect(i * 4, j * 4, 4, 4);
    }
    const ct = new THREE.CanvasTexture(chk);
    ct.magFilter = THREE.NearestFilter;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.2, LANE_MAX * 2 + 3), new THREE.MeshBasicMaterial({ map: ct }));
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = Math.PI / 2;
    line.position.set(fin.x, 0.03, fin.z);
    s.add(line);
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(t: number, follow: number) {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const pos = raceAt(this.race, t);
    const tdt = Math.max(1e-3, Math.abs(t - this.lastT));
    pos.forEach((p, i) => {
      const ch = this.chariots[i];
      const tp = trackPoint(p.s, p.o);
      ch.root.position.set(tp.x, 0, tp.z);
      ch.root.rotation.y = Math.atan2(tp.dx, tp.dz);
      const speed = t === this.lastT ? 0 : Math.abs(p.s - ch.last) / tdt;
      ch.last = p.s;
      ch.phase += dt * speed * 0.55;
      for (const h of ch.horses) h.gallop(ch.phase, Math.min(1, speed / 6));
      ch.riders.forEach((r, k) => r.update(dt, { wave: k % 2 === 0 || speed < 2 ? 0.9 : 0 }));
    });
    this.lastT = t;
    this.clock += dt;
    for (const g of this.flames)
      g.children.forEach((sp, k) => {
        const f = 1 + Math.sin(this.clock * 14 + k * 1.7) * 0.25;
        sp.scale.setScalar((0.55 + (k % 3) * 0.15) * f);
        sp.position.z = -0.25 - (k % 2) * 0.15 - Math.sin(this.clock * 9 + k) * 0.06;
      });

    const f = pos[Math.max(0, follow)];
    const tp = trackPoint(f.s, f.o);
    const intro = t < 0.5;
    const want = intro
      ? new THREE.Vector3(tp.x - 25, 16, tp.z + 30)
      : new THREE.Vector3(tp.x - tp.dx * 16 + tp.dz * 9, 7, tp.z - tp.dz * 16 - tp.dx * 9);
    const look = new THREE.Vector3(tp.x + tp.dx * 8, 1.5, tp.z + tp.dz * 8);
    const k = 1 - Math.pow(0.05, dt);
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
