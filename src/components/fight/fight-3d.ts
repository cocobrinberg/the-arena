// The 3D picture behind a fight. Phaser still draws the HUD, hit sparks and
// text on top; this draws the arena and the two fighters. The camera looks
// straight at the plane z = 0 so a point there lands on the same screen
// pixel Phaser uses (x = screen x, y = screen height - screen y).

import * as THREE from "three";
import { ARENA_W, type FightState } from "@/lib/fight/sim";
import { Human, addLighting, dirtTexture, fbm, forest, grassTexture, grassTufts, makeRenderer, mountains, rocks } from "@/lib/three/kit";
import type { Backdrop } from "./scene";

const VIEW_W = 960;
const VIEW_H = 540;
const GROUND = 468;
const MARGIN = 50;
const FLOOR = VIEW_H - GROUND; // 3D height of the ground line
const mapX = (x: number) => MARGIN + (x / ARENA_W) * (VIEW_W - MARGIN * 2);
const FOV = 30;

export class Fight3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, VIEW_W / VIEW_H, 10, 8000);
  private fighters: (Human | null)[] = [null, null];
  private swing = [0, 0];
  private dead = [0, 0];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, backdrop: Backdrop, colors: [string, string]) {
    this.renderer = makeRenderer(canvas);
    const dist = VIEW_H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.position.set(VIEW_W / 2, VIEW_H / 2, dist);
    this.camera.lookAt(VIEW_W / 2, VIEW_H / 2, 0);
    const { sun } = addLighting(this.scene, backdrop === "night" ? "night" : backdrop === "bloodbath" ? "dusk" : "day", 700, this.renderer);
    sun.position.set(VIEW_W / 2 - 500, 1200, 900);
    sun.target.position.set(VIEW_W / 2, FLOOR, 0);
    this.scene.fog = new THREE.Fog((this.scene.fog as THREE.Fog).color, 2600, 13000);
    if (backdrop === "night") {
      const torch = new THREE.PointLight(0xffb870, 900, 1600, 1);
      torch.position.set(VIEW_W / 2, 420, 300);
      this.scene.add(torch);
    }
    this.buildArena(backdrop);
    colors.forEach((c, i) => {
      const h = new Human(c, 125, `fighter${i}${c}`);
      this.scene.add(h.root);
      this.fighters[i] = h;
    });
  }

  private buildArena(backdrop: Backdrop) {
    const s = this.scene;
    const night = backdrop === "night";
    // Ground that rolls gently into hills behind the fighters.
    const W = 9000, D = 6000;
    const gGeo = new THREE.PlaneGeometry(W, D, 150, 100);
    gGeo.rotateX(-Math.PI / 2);
    const gp = gGeo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), z = gp.getZ(i) - 2000; // world z of this vertex
      const back = Math.max(0, Math.min(1, (-z - 500) / 1800));
      gp.setY(i, (fbm(x * 0.0007, z * 0.0007, 3, 4) - 0.35) * 520 * back * back);
    }
    gGeo.computeVertexNormals();
    const ground = new THREE.Mesh(
      gGeo,
      new THREE.MeshStandardMaterial({
        map: grassTexture(34),
        color: backdrop === "bloodbath" ? 0xcab994 : 0xb7bfa2,
        roughness: 1,
      }),
    );
    ground.position.set(VIEW_W / 2, FLOOR, -2000);
    ground.receiveShadow = true;
    s.add(ground);
    // packed-dirt fighting strip, soft at the edges
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(VIEW_W - MARGIN * 2 + 260, 240),
      new THREE.MeshStandardMaterial({ map: dirtTexture(5), color: 0xffffff, roughness: 1, alphaMap: edgeFade(), transparent: true, depthWrite: false }),
    );
    (strip.material as THREE.MeshStandardMaterial).map!.repeat.set(5, 1.4);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(VIEW_W / 2, FLOOR + 0.5, 0);
    strip.receiveShadow = true;
    s.add(strip);

    // trees: a few rows going back into the distance, thinner near the fight
    const trees: { x: number; z: number; r: number }[] = [];
    let k = 1;
    const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    const groundY = (x: number, z: number) => {
      const back = Math.max(0, Math.min(1, (-z - 500) / 1800));
      return (fbm((x - VIEW_W / 2) * 0.0007, z * 0.0007, 3, 4) - 0.35) * 520 * back * back;
    };
    for (let z = -300; z > -3400; z -= 110 + rnd() * 110) {
      for (let x = -1600; x < VIEW_W + 1600; x += 60 + rnd() * 110) {
        if (z > -600 && x > 100 && x < VIEW_W - 100 && rnd() < 0.75) continue;
        if (fbm(x * 0.002, z * 0.002, 7, 2) < 0.4) continue; // clearings
        trees.push({ x, z: z - rnd() * 80, r: 40 + rnd() * 45 });
      }
    }
    const f = forest(trees, "pine");
    // sit each tree on the hills: forest() builds them at y = 0, so shift per tree
    const tmp = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (const child of f.children) {
      const im = child as THREE.InstancedMesh;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, tmp);
        const t = trees[i];
        pos.setFromMatrixPosition(tmp);
        tmp.setPosition(pos.x, pos.y + groundY(t.x, t.z), pos.z);
        im.setMatrixAt(i, tmp);
      }
      im.instanceMatrix.needsUpdate = true;
    }
    f.position.y = FLOOR;
    s.add(f);
    const stones = rocks(Array.from({ length: 16 }, () => ({ x: -200 + rnd() * (VIEW_W + 400), z: -140 - rnd() * 320, r: 8 + rnd() * 22 })));
    stones.position.y = FLOOR;
    s.add(stones);

    // grass clumps everywhere except the dirt strip
    const tint = backdrop === "bloodbath" ? ["#8c8a5a", "#9a9462", "#7d7d52"] : ["#5d6e3c", "#6b7a44", "#52633a", "#7a8050"];
    const tufts: { x: number; z: number; s: number; c: string }[] = [];
    for (let i = 0; i < 4200; i++) {
      const x = -900 + rnd() * (VIEW_W + 1800);
      const z = 320 - Math.pow(rnd(), 1.6) * 1400;
      if (Math.abs(z) < 135 && x > MARGIN - 160 && x < VIEW_W - MARGIN + 160) continue;
      if (z > 135 && rnd() < 0.5) continue;
      tufts.push({ x, z, s: (z > 0 ? 8 : 12) + rnd() * 16, c: tint[Math.floor(rnd() * tint.length)] });
    }
    const grass = grassTufts(tufts);
    grass.position.y = FLOOR;
    s.add(grass);

    // mountains on the horizon
    const peaks = Array.from({ length: 10 }, (_, i) => ({
      x: -3200 + i * 820 + rnd() * 300, z: -5600 - rnd() * 900, r: 1300 + rnd() * 700, h: 1300 + rnd() * 1100,
    }));
    const m = mountains(peaks, night);
    m.position.y = FLOOR - 60;
    s.add(m);

    if (backdrop === "bloodbath") {
      const horn = new THREE.Mesh(
        new THREE.ConeGeometry(150, 520, 48, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xc9971a, metalness: 1, roughness: 0.32, side: THREE.DoubleSide }),
      );
      horn.rotation.z = Math.PI / 2 + 0.25;
      horn.position.set(VIEW_W / 2, FLOOR + 130, -900);
      horn.castShadow = true;
      s.add(horn);
    }
    if (night) {
      const stars = new THREE.BufferGeometry();
      const pts: number[] = [];
      for (let i = 0; i < 600; i++) pts.push(-5000 + rnd() * 11000, 900 + rnd() * 3200, -6800);
      stars.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      s.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 3, sizeAttenuation: false, fog: false })));
      const moon = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf3efe0, fog: false }));
      moon.position.set(2600, 2600, -6500);
      s.add(moon);
    }
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
  }

  render(v: FightState, dt: number) {
    v.f.forEach((f, i) => {
      const h = this.fighters[i];
      if (!h) return;
      h.root.visible = f.state !== "fled";
      h.root.position.set(mapX(f.x), FLOOR + f.y, 0);
      // turn a little toward the camera, like a fighting game
      h.setFacing(f.facing, 0.45);
      h.setMotion(f.state === "walk" ? (Math.abs(f.vx) > 4 ? 1 : 0.5) : 0);
      h.hold(f.weapon);
      h.setFlash(f.hurt < 5);
      h.setOpacity(f.state === "dodge" ? 0.55 : 1);
      const goal = f.state === "active" ? 0.5 : f.state === "recover" ? 0.95 : f.state === "windup" ? 0.02 : 0;
      this.swing[i] += (goal - this.swing[i]) * Math.min(1, dt * 22);
      this.dead[i] += ((f.state === "dead" ? 1 : 0) - this.dead[i]) * Math.min(1, dt * 6);
      h.update(dt, {
        windup: f.state === "windup",
        swing: f.state === "active" || f.state === "recover" ? this.swing[i] : -1,
        block: f.state === "block",
        hurt: f.state === "hitstun",
        crouch: f.state === "dodge" ? 18 : 0,
        dead: this.dead[i],
      });
    });
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.renderer.dispose();
  }
}

// A mask that fades a strip out at its long edges and ends.
let fade: THREE.Texture | null = null;
function edgeFade() {
  if (fade) return fade;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const c = cv.getContext("2d")!;
  const gx = c.createLinearGradient(0, 0, 128, 0);
  gx.addColorStop(0, "#000");
  gx.addColorStop(0.12, "#fff");
  gx.addColorStop(0.88, "#fff");
  gx.addColorStop(1, "#000");
  c.fillStyle = gx;
  c.fillRect(0, 0, 128, 128);
  c.globalCompositeOperation = "multiply";
  const gy = c.createLinearGradient(0, 0, 0, 128);
  gy.addColorStop(0, "#000");
  gy.addColorStop(0.28, "#fff");
  gy.addColorStop(0.72, "#fff");
  gy.addColorStop(1, "#000");
  c.fillStyle = gy;
  c.fillRect(0, 0, 128, 128);
  fade = new THREE.CanvasTexture(cv);
  return fade;
}
