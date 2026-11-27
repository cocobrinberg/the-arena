// The 3D picture behind a fight. Phaser still draws the HUD, hit sparks and
// text on top; this draws the arena and the two fighters. The camera looks
// straight at the plane z = 0 so a point there lands on the same screen
// pixel Phaser uses (x = screen x, y = screen height - screen y).

import * as THREE from "three";
import { ARENA_W, type FightState } from "@/lib/fight/sim";
import { Human, addLighting, forest, grassTexture, loadHuman, makeRenderer, rocks } from "@/lib/three/kit";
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
    const { sun } = addLighting(this.scene, backdrop === "night" ? "night" : backdrop === "bloodbath" ? "dusk" : "day", 700);
    sun.position.set(VIEW_W / 2 - 500, 1200, 900);
    sun.target.position.set(VIEW_W / 2, FLOOR, 0);
    this.scene.fog = new THREE.Fog((this.scene.fog as THREE.Fog).color, 2500, 11000);
    if (backdrop === "night") {
      const torch = new THREE.PointLight(0xffc27a, 4, 1600, 1);
      torch.position.set(VIEW_W / 2, 420, 300);
      this.scene.add(torch);
    }
    this.buildArena(backdrop);
    void loadHuman().then((gltf) => {
      if (this.disposed) return;
      colors.forEach((c, i) => {
        const h = new Human(gltf, c, 125);
        h.ring.visible = true;
        this.scene.add(h.root);
        this.fighters[i] = h;
      });
    });
  }

  private buildArena(backdrop: Backdrop) {
    const s = this.scene;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 6000),
      new THREE.MeshStandardMaterial({
        map: grassTexture(40),
        color: backdrop === "bloodbath" ? 0xc9b48a : 0x8fb36a,
        roughness: 1,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(VIEW_W / 2, FLOOR, -2000);
    ground.receiveShadow = true;
    s.add(ground);
    // packed-dirt fighting strip
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(VIEW_W - MARGIN * 2 + 120, 220),
      new THREE.MeshStandardMaterial({ map: grassTexture(6), color: 0x9c8462, roughness: 1 }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(VIEW_W / 2, FLOOR + 0.5, 0);
    strip.receiveShadow = true;
    s.add(strip);

    // trees: a few rows going back into the distance
    const trees: { x: number; z: number; r: number }[] = [];
    let k = 1;
    const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    for (let z = -260; z > -3200; z -= 140 + rnd() * 120) {
      for (let x = -1500; x < VIEW_W + 1500; x += 70 + rnd() * 120) {
        if (z > -500 && x > 150 && x < VIEW_W - 150 && rnd() < 0.7) continue;
        trees.push({ x, z: z - rnd() * 80, r: 45 + rnd() * 40 });
      }
    }
    const f = forest(trees, "pine");
    f.position.y = FLOOR;
    s.add(f);
    const stones = rocks(Array.from({ length: 14 }, () => ({ x: -200 + rnd() * (VIEW_W + 400), z: -120 - rnd() * 300, r: 10 + rnd() * 24 })));
    stones.position.y = FLOOR;
    s.add(stones);

    // mountains on the horizon
    const mtn = new THREE.MeshStandardMaterial({ color: backdrop === "night" ? 0x1c2540 : 0x6d7f8f, roughness: 1, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const h = 900 + rnd() * 900;
      const m = new THREE.Mesh(new THREE.ConeGeometry(900 + rnd() * 500, h, 7), mtn);
      m.position.set(-2500 + i * 750, FLOOR + h / 2 - 40, -5200 - rnd() * 600);
      s.add(m);
    }

    if (backdrop === "bloodbath") {
      const horn = new THREE.Mesh(
        new THREE.ConeGeometry(150, 520, 40, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }),
      );
      horn.rotation.z = Math.PI / 2 + 0.25;
      horn.position.set(VIEW_W / 2, FLOOR + 130, -900);
      horn.castShadow = true;
      s.add(horn);
    }
    if (backdrop === "night") {
      const stars = new THREE.BufferGeometry();
      const pts: number[] = [];
      for (let i = 0; i < 400; i++) pts.push(-4000 + rnd() * 9000, 600 + rnd() * 3000, -6000);
      stars.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      s.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xffffff, size: 6, fog: false })));
      const moon = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf8f4e3, fog: false }));
      moon.position.set(2600, 2600, -6000);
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
