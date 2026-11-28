// Draws the walkable arena in 3D. The game itself still runs on the flat
// map (x, y); this turns that into a lit 3D world with a camera behind
// the player. World x -> 3D X, world y -> 3D Z, height -> 3D Y.

import * as THREE from "three";
import { ARENA_R, CENTER, HORN_R, OUTER_ZONES, type Hazard, type Spawn, type WorldSpec } from "@/lib/explore/world";
import { DISTRICT_COLORS, ITEMS, type ItemId, type Tribute, type Zone } from "@/lib/game";
import { THEMES, type ArenaTheme } from "@/lib/explore/themes";
import { Human, addLighting, dirtTexture, fbm, emojiMat, forest, glowMat, grassTexture, grassTufts, makeRenderer, mountains, rocks } from "@/lib/three/kit";

type Obstacle = { x: number; y: number; r: number; kind: "tree" | "rock" | "deadtree" };
type Decor = { x: number; y: number; kind: string; s: number; c: string };
export type Scenery = { obstacles: Obstacle[]; decor: Decor[]; river: { x: number; y: number }[] };

export const HUMAN_H = 46;
const GROUND_TINT: Record<Zone, string> = {
  cornucopia: "#c9b48a", forest: "#5f8a4a", river: "#7aa860", cliffs: "#a39a8c", meadow: "#9cc25a", swamp: "#5e6b45",
};
const X = (x: number) => x - CENTER;

export type FrameState = {
  now: number;
  dt: number;
  player: { x: number; y: number; z: number; fx: number; fy: number; speed: number; dead: boolean; swingT: number; cloak: boolean; held: ItemId | null; burning: boolean };
  others: { id: string; x: number; y: number; ally: boolean; target: boolean; swing: number; dead: boolean }[];
  picked: Set<string>;
  crates: Map<string, number>;
  drops: { key: string; item: ItemId; x: number; y: number; arc: number }[];
  shots: { x: number; y: number; vx: number; vy: number }[];
  snares: { x: number; y: number }[];
  embers: { x: number; y: number; life: number }[];
  closedPulse: number;
  // zoom: 1 = normal, < 1 pulled in close (fights, talking), > 1 pulled back (long walks).
  // x, y: the point the camera centres on.
  cam: { zoom: number; x: number; y: number };
};

export class Explore3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 5, 6000);
  private sun: THREE.DirectionalLight;
  private me: Human | null = null;
  private people = new Map<string, { h: Human; last: THREE.Vector3; target: THREE.Mesh }>();
  private loot = new Map<string, THREE.Object3D>();
  private dynamic = new THREE.Group();
  private closed: THREE.Mesh[] = [];
  private fires: { h: Hazard; light: THREE.PointLight; flames: THREE.Sprite[] }[] = [];
  private fogs: { h: Hazard; s: THREE.Sprite }[] = [];
  private water!: THREE.Mesh;
  private field!: THREE.Mesh;
  private horn!: THREE.Mesh;
  private ray = new THREE.Raycaster();
  private hornFade = 1;
  private camPos = new THREE.Vector3();
  private disposed = false;
  private playerLight: THREE.PointLight | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private world: WorldSpec,
    scenery: Scenery,
    myColor: string,
    others: Tribute[],
    private spotPoison = false, // survival experts can tell poisoned food apart
    private theme: ArenaTheme = THEMES.forest,
  ) {
    this.renderer = makeRenderer(canvas);
    const night = world.night;
    const { sun } = addLighting(this.scene, night ? "night" : "day", 520, this.renderer);
    this.sun = sun;
    if (night) {
      this.playerLight = new THREE.PointLight(0xffd9a0, 700, 420, 1.2);
      this.scene.add(this.playerLight);
    }
    this.buildGround(scenery);
    this.buildHazards();
    this.buildHorizon(night);
    this.scene.add(this.dynamic);

    {
      this.me = new Human(myColor, HUMAN_H, "me:" + myColor);
      this.scene.add(this.me.root);
      for (const t of others) {
        const h = new Human(DISTRICT_COLORS[(t.district - 1) % DISTRICT_COLORS.length], HUMAN_H, t.id);
        const target = new THREE.Mesh(
          new THREE.RingGeometry(HUMAN_H * 0.5, HUMAN_H * 0.58, 40),
          new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, depthWrite: false }),
        );
        target.rotation.x = -Math.PI / 2;
        target.position.y = 0.8;
        h.root.add(target);
        this.scene.add(h.root);
        this.people.set(t.id, { h, last: new THREE.Vector3(), target });
      }
    }
  }

  private buildGround(sc: Scenery) {
    const s = this.scene;
    // world outside the force field
    const outside = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_R * 3.5, 64),
      new THREE.MeshStandardMaterial({ map: grassTexture(60), color: this.theme.outside, roughness: 1 }),
    );
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = -2;
    outside.receiveShadow = true;
    s.add(outside);
    // one wedge per zone, same grass photo tinted per biome
    const sector = (Math.PI * 2) / OUTER_ZONES.length;
    OUTER_ZONES.forEach((z, i) => {
      // CircleGeometry runs counter-clockwise in XY; after rotating flat the
      // angle maps to -Z, so mirror to match the 2D map's angles.
      const geo = new THREE.CircleGeometry(ARENA_R, 48, -(i + 1) * sector, sector);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: grassTexture(14), color: this.theme.ground[z], roughness: 1 }));
      m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true;
      s.add(m);
      const red = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0, depthWrite: false }));
      red.rotation.x = -Math.PI / 2;
      red.position.y = 1.5;
      red.userData.zone = z;
      s.add(red);
      this.closed.push(red);
    });
    // the sandy plaza around the horn
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(HORN_R * 1.18, 64),
      new THREE.MeshStandardMaterial({
        map: this.theme.horn === "rubble" ? grassTexture(4) : dirtTexture(9),
        color: this.theme.horn === "rubble" ? this.theme.ground.cornucopia : "#e6dccb",
        roughness: 1, alphaMap: softEdge(), transparent: true, depthWrite: false,
      }),
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.5;
    plaza.receiveShadow = true;
    s.add(plaza);

    // podiums
    const podMat = new THREE.MeshStandardMaterial({ color: 0x5d6269, metalness: 0.6, roughness: 0.5 });
    for (let d = 0; d < 12; d++) {
      const a = (d / 12) * Math.PI * 2 + 0.15;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(11, 12, 5, 24), podMat);
      p.position.set(Math.cos(a) * (HORN_R + 40), 2.5, Math.sin(a) * (HORN_R + 40));
      p.castShadow = p.receiveShadow = true;
      s.add(p);
    }

    // the golden horn: a curved, tapering tube
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      pts.push(new THREE.Vector3(-110 + t * 220, 50 * (1 - t) + 8 + t * t * 40, Math.sin(t * Math.PI) * -30));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 40, 1, 24, false);
    const pos = tube.attributes.position;
    const center = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const ring = Math.floor(i / 25);
      const t = ring / 40;
      curve.getPointAt(Math.min(1, t), center);
      const r = 55 * (1 - t) + 4;
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(center).normalize().multiplyScalar(r);
      pos.setXYZ(i, center.x + v.x, center.y + v.y, center.z + v.z);
    }
    tube.computeVertexNormals();
    const gold = this.theme.horn === "rubble"
      ? new THREE.MeshStandardMaterial({ color: 0x6b6258, metalness: 0.2, roughness: 0.85, side: THREE.DoubleSide, flatShading: true })
      : new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 1, roughness: 0.28, side: THREE.DoubleSide });
    const horn = new THREE.Mesh(tube, gold);
    horn.castShadow = horn.receiveShadow = true;
    horn.rotation.y = 0.5;
    s.add(horn);
    this.horn = horn;

    // river: a wide ribbon of water along the path
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];
    const rp = sc.river;
    for (let i = 0; i < rp.length; i++) {
      const a = rp[Math.max(0, i - 1)];
      const b = rp[Math.min(rp.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      left.push(new THREE.Vector3(X(rp[i].x + nx * 44), 1.2, X(rp[i].y + ny * 44)));
      right.push(new THREE.Vector3(X(rp[i].x - nx * 44), 1.2, X(rp[i].y - ny * 44)));
    }
    const verts: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i < rp.length - 1; i++) {
      const quad = [left[i], right[i], left[i + 1], right[i], right[i + 1], left[i + 1]];
      for (const v of quad) verts.push(v.x, v.y, v.z);
      uvs.push(0, i, 1, i, 0, i + 1, 1, i, 1, i + 1, 0, i + 1);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    rg.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    rg.computeVertexNormals();
    this.water = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({
      color: 0x23485a, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
    }));
    this.water.receiveShadow = true;
    s.add(this.water);

    // trees and rocks
    const at = (o: Obstacle) => ({ x: X(o.x), z: X(o.y), r: o.r });
    s.add(forest(sc.obstacles.filter((o) => o.kind === "tree").map(at), "pine"));
    s.add(forest(sc.obstacles.filter((o) => o.kind === "deadtree").map(at), "dead"));
    s.add(rocks(sc.obstacles.filter((o) => o.kind === "rock").map(at)));

    // flowers, grass tufts, pebbles, puddles
    // grass clumps and reeds as real blades; flowers as small heads on top
    const tufts = sc.decor.filter((d) => d.kind === "grass" || d.kind === "reed" || d.kind === "flower");
    const blades: { x: number; z: number; s: number; c: string }[] = tufts.map((d) => ({
      x: X(d.x), z: X(d.y), s: (d.kind === "reed" ? 2.6 : 2) * d.s, c: d.kind === "flower" ? "#5f7040" : d.c,
    }));
    // plus a dense carpet of extra clumps across the grassy zones
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const grassy = this.theme.wall === "stands" ? 0.25 : 1;
    for (let i = 0; i < 9000 * grassy; i++) {
      const a = rnd() * Math.PI * 2;
      const r = HORN_R + 30 + Math.sqrt(rnd()) * (ARENA_R - HORN_R - 40);
      const zi = Math.floor(a / sector) % OUTER_ZONES.length;
      const base = new THREE.Color(this.theme.ground[OUTER_ZONES[zi]]);
      const hsl = { h: 0, s: 0, l: 0 };
      base.getHSL(hsl);
      if (hsl.h < 0.12 || hsl.h > 0.45) continue; // sand, rock and rubble stay bare
      base.multiplyScalar(0.62 + rnd() * 0.25);
      blades.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 7 + rnd() * 9, c: "#" + base.getHexString() });
    }
    if (blades.length) s.add(grassTufts(blades, 0.5));
    const flowers = tufts.filter((d) => d.kind === "flower");
    if (flowers.length) {
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowers.length);
      const m = new THREE.Matrix4();
      const col = new THREE.Color();
      flowers.forEach((d, i) => {
        m.compose(new THREE.Vector3(X(d.x), d.s * 1.9, X(d.y)), new THREE.Quaternion(), new THREE.Vector3(d.s * 0.35, d.s * 0.2, d.s * 0.35));
        heads.setMatrixAt(i, m);
        heads.setColorAt(i, col.set(d.c));
      });
      s.add(heads);
    }
    // murky pools with ragged edges, and small stones
    const pool = new THREE.MeshStandardMaterial({ color: 0x10160f, roughness: 0.35, metalness: 0, envMapIntensity: 0.18, transparent: true, opacity: 0.94 });
    const pebbles = sc.decor.filter((d) => d.kind === "pebble");
    for (const d of sc.decor) {
      if (d.kind !== "puddle") continue;
      const geo = new THREE.CircleGeometry(1, 28);
      const pp = geo.attributes.position;
      for (let i = 1; i < pp.count; i++) {
        const a = Math.atan2(pp.getY(i), pp.getX(i));
        const k = 0.75 + fbm(Math.cos(a) * 1.5 + d.x, Math.sin(a) * 1.5 + d.y, 1, 3) * 0.5;
        pp.setXY(i, pp.getX(i) * k, pp.getY(i) * k);
      }
      const m = new THREE.Mesh(geo, pool);
      m.rotation.set(-Math.PI / 2, 0, d.x);
      m.scale.set(d.s, d.s * 0.7, 1);
      m.position.set(X(d.x), 0.8, X(d.y));
      m.receiveShadow = true;
      s.add(m);
    }
    if (pebbles.length) {
      const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), pebbles.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const col = new THREE.Color();
      pebbles.forEach((d, i) => {
        q.setFromEuler(new THREE.Euler(d.x, d.y, 0));
        m.compose(new THREE.Vector3(X(d.x), d.s * 0.2, X(d.y)), q, new THREE.Vector3(d.s, d.s * 0.55, d.s * 0.8));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, col.set(d.c).multiplyScalar(0.55));
      });
      mesh.receiveShadow = true;
      s.add(mesh);
    }

    // woods beyond the force field, so the arena sits in a landscape
    if (this.theme.wall !== "stands") {
      const outer: { x: number; z: number; r: number }[] = [];
      let k2 = 11;
      const r2 = () => ((k2 = (k2 * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 520; i++) {
        const a = r2() * Math.PI * 2;
        const rr = ARENA_R + 90 + Math.pow(r2(), 0.7) * 1500;
        if (fbm(Math.cos(a) * 3, Math.sin(a) * 3, rr * 0.002, 2) < 0.38) continue;
        outer.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, r: 14 + r2() * 14 });
      }
      s.add(forest(outer, "pine", false));
    }

    // force field wall
    this.field = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_R, ARENA_R, 260, 96, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.field.position.y = 130;
    s.add(this.field);

    if (this.theme.wall === "stands") {
      // The stadium: tiers of crumbling concrete seating all the way round.
      const concrete = new THREE.MeshStandardMaterial({ color: 0x8a857c, roughness: 0.95, side: THREE.DoubleSide, flatShading: true });
      for (let i = 0; i < 6; i++) {
        const r = ARENA_R + 20 + i * 70;
        const tier = new THREE.Mesh(new THREE.CylinderGeometry(r + 70, r + 70, 40, 72, 1, true), concrete);
        tier.position.y = 20 + i * 40;
        tier.receiveShadow = true;
        s.add(tier);
        const top = new THREE.Mesh(new THREE.RingGeometry(r, r + 70, 72), concrete);
        top.rotation.x = -Math.PI / 2;
        top.position.y = 40 + i * 40;
        s.add(top);
      }
    }
  }

  // Same far-off scenery as the fight scene: mountains, and stars and a moon at night.
  private buildHorizon(night: boolean) {
    this.scene.fog = new THREE.Fog((this.scene.fog as THREE.Fog).color, 1400, 6500);
    let k = 7;
    const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    const peaks = Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2 + rnd() * 0.2;
      const r = 3900 + rnd() * 700;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, r: 1100 + rnd() * 500, h: 900 + rnd() * 900 };
    });
    const range = mountains(peaks, night);
    range.position.y = -60;
    this.scene.add(range);
    if (night) {
      const stars = new THREE.BufferGeometry();
      const pts: number[] = [];
      for (let i = 0; i < 500; i++) {
        const a = rnd() * Math.PI * 2;
        pts.push(Math.cos(a) * 5000, 800 + rnd() * 3000, Math.sin(a) * 5000);
      }
      stars.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      this.scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xffffff, size: 6, fog: false })));
      const moon = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf8f4e3, fog: false }));
      moon.position.set(1800, 2400, -5000);
      this.scene.add(moon);
    }
  }

  private buildHazards() {
    for (const h of this.world.hazards) {
      if (h.kind === "fire") {
        const light = new THREE.PointLight(0xff8a3d, 0, h.r * 5, 1.5);
        light.position.set(X(h.x), 30, X(h.y));
        this.scene.add(light);
        const scorch = new THREE.Mesh(new THREE.CircleGeometry(h.r * 1.1, 32), new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 1 }));
        scorch.rotation.x = -Math.PI / 2;
        scorch.position.set(X(h.x), 1, X(h.y));
        this.scene.add(scorch);
        const flames: THREE.Sprite[] = [];
        for (let i = 0; i < 9; i++) {
          const sp = new THREE.Sprite(glowMat(i % 2 ? "flameA" : "flameB", i % 2 ? "rgba(255,230,140,1)" : "rgba(255,120,40,1)", "rgba(200,30,0,0)"));
          this.scene.add(sp);
          flames.push(sp);
        }
        this.fires.push({ h, light, flames });
      } else {
        const sp = new THREE.Sprite(glowMat("fog", "rgba(170,230,90,0.55)", "rgba(170,230,90,0)"));
        sp.material = sp.material.clone();
        sp.material.blending = THREE.NormalBlending;
        sp.scale.set(h.r * 2.6, h.r * 1.4, 1);
        sp.position.set(X(h.x), h.r * 0.4, X(h.y));
        this.scene.add(sp);
        this.fogs.push({ h, s: sp });
      }
    }
  }

  private lootObject(s: Spawn) {
    const g = new THREE.Group();
    if (s.crate) {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(34, 30, 34),
        new THREE.MeshStandardMaterial({ color: 0x6e4d30, roughness: 0.9 }),
      );
      crate.position.y = 15;
      crate.castShadow = crate.receiveShadow = true;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(crate.geometry), new THREE.LineBasicMaterial({ color: 0x3f2410 }));
      crate.add(edges);
      g.add(crate);
      g.userData.crate = crate;
    } else {
      const glow = new THREE.Sprite(glowMat("loot", "rgba(253,230,138,0.7)", "rgba(253,230,138,0)"));
      glow.scale.setScalar(44);
      glow.position.y = 16;
      const icon = new THREE.Sprite(emojiMat(s.kind === "berries" ? "🫐" : ITEMS[s.kind].emoji));
      icon.scale.setScalar(26);
      icon.position.y = 18;
      g.add(glow, icon);
      g.userData.icon = icon;
      if (s.poison && this.spotPoison) {
        const skull = new THREE.Sprite(emojiMat("☠️"));
        skull.scale.setScalar(14);
        skull.position.set(12, 34, 0);
        g.add(skull);
      }
    }
    g.position.set(X(s.x), 0, X(s.y));
    return g;
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Screen position (CSS px) of a world point, for name tags.
  project(x: number, y: number, height: number, w: number, h: number) {
    const v = new THREE.Vector3(X(x), height, X(y)).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, on: v.z < 1 && v.z > -1 };
  }

  render(f: FrameState) {
    const { now, dt, player: p } = f;
    const px = X(p.x);
    const pz = X(p.y);

    // camera: low and close behind you, like the fight scene, looking out to the
    // horizon. It pulls in for fights and conversations and back on long walks.
    const z = f.cam.zoom;
    const cx = X(f.cam.x);
    const cz = X(f.cam.y);
    const want = new THREE.Vector3(cx, 140 * z, cz + 230 * z);
    if (this.camPos.lengthSq() === 0) this.camPos.copy(want);
    this.camPos.lerp(want, 1 - Math.pow(0.001, dt));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camPos.x, 24 + 6 * z, this.camPos.z - 230 * z - 120 * Math.min(1.4, z));
    this.sun.position.set(px + 300, 700, pz + 200);
    this.sun.target.position.set(px, 0, pz);
    if (this.playerLight) this.playerLight.position.set(px, 80, pz);

    // you
    if (this.me) {
      const m = this.me;
      m.root.position.set(px, p.z, pz);
      m.setFacing(p.fx, p.fy);
      m.setMotion(p.dead ? 0 : p.speed);
      m.hold(p.held && ITEMS[p.held].weapon ? p.held : null);
      m.setOpacity(p.cloak ? 0.45 : 1);
      m.setFlash(p.burning && Math.sin(now / 60) > 0);
      m.update(dt, { swing: p.swingT > 0 ? 1 - p.swingT / 0.25 : -1, dead: p.dead ? 1 : 0 });
    }

    // other tributes
    const seen = new Set<string>();
    for (const o of f.others) {
      const e = this.people.get(o.id);
      if (!e) continue;
      seen.add(o.id);
      const pos = new THREE.Vector3(X(o.x), 0, X(o.y));
      const v = pos.clone().sub(e.last);
      const speed = e.last.lengthSq() === 0 ? 0 : v.length() / Math.max(dt, 1e-3) / 150;
      e.last.copy(pos);
      e.h.root.position.copy(pos);
      if (!o.dead && v.lengthSq() > 0.01) e.h.setFacing(v.x, v.z);
      e.h.setMotion(o.dead ? 0 : speed);
      e.h.ring.visible = !o.dead;
      (e.h.ring.material as THREE.MeshBasicMaterial).color.set(o.ally ? 0x34d399 : 0xffffff);
      e.target.visible = o.target && !o.dead;
      e.target.scale.setScalar(1 + Math.sin(now / 150) * 0.08);
      e.h.update(dt, { swing: o.swing, dead: o.dead ? 1 : 0 });
    }
    for (const [id, e] of this.people) e.h.root.visible = seen.has(id);

    // loot and crates
    for (const s of this.world.spawns) {
      const gone = f.picked.has(s.id);
      let obj = this.loot.get(s.id);
      if (gone) {
        if (obj) obj.visible = false;
        continue;
      }
      if (!obj) {
        obj = this.lootObject(s);
        this.loot.set(s.id, obj);
        this.scene.add(obj);
      }
      const hits = f.crates.get(s.id) ?? 0;
      if (s.crate && hits >= 3 && obj.userData.crate) {
        // crate broke: swap to the item inside
        this.scene.remove(obj);
        obj = this.lootObject({ ...s, crate: false });
        this.loot.set(s.id, obj);
        this.scene.add(obj);
      } else if (obj.userData.crate) {
        (obj.userData.crate as THREE.Mesh).rotation.z = hits ? Math.sin(now / 30) * 0.03 * hits : 0;
      }
      if (obj.userData.icon) (obj.userData.icon as THREE.Sprite).position.y = 18 + Math.sin(now / 300 + s.x) * 3;
    }

    // thrown things, arrows, snares, embers
    this.dynamic.clear();
    for (const d of f.drops) {
      const sp = new THREE.Sprite(emojiMat(ITEMS[d.item].emoji));
      sp.scale.setScalar(24);
      sp.position.set(X(d.x), 12 + d.arc, X(d.y));
      this.dynamic.add(sp);
    }
    for (const s of f.shots) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 26), new THREE.MeshStandardMaterial({ color: 0xf5e6c8 }));
      a.position.set(X(s.x), 24, X(s.y));
      a.rotation.z = Math.PI / 2;
      a.rotation.y = -Math.atan2(s.vy, s.vx);
      this.dynamic.add(a);
    }
    for (const s of f.snares) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(10, 0.8, 6, 20), new THREE.MeshStandardMaterial({ color: 0xd6d3d1 }));
      r.rotation.x = Math.PI / 2;
      r.position.set(X(s.x), 1, X(s.y));
      this.dynamic.add(r);
    }
    for (const e of f.embers) {
      const sp = new THREE.Sprite(glowMat("ember", "rgba(255,200,120,1)", "rgba(255,120,40,0)"));
      sp.scale.setScalar(6 * e.life + 2);
      sp.position.set(X(e.x), 20 + (1 - e.life) * 80, X(e.y));
      this.dynamic.add(sp);
    }

    // fire flicker, fog drift, closed zones
    for (const fire of this.fires) {
      fire.light.intensity = ((this.world.night ? 9 : 4) + Math.sin(now / 70) * 1.2 + Math.sin(now / 33) * 0.6) * 250;
      fire.flames.forEach((sp, i) => {
        const a = (i / fire.flames.length) * Math.PI * 2 + now / 900;
        const rr = fire.h.r * (i % 3 === 0 ? 0.1 : 0.5);
        const fl = 1 + Math.sin(now / 90 + i * 1.7) * 0.25;
        sp.position.set(X(fire.h.x) + Math.cos(a) * rr, 14 * fl + (i % 3) * 6, X(fire.h.y) + Math.sin(a) * rr);
        sp.scale.set(fire.h.r * 0.7 * fl, fire.h.r * 1.1 * fl, 1);
      });
    }
    for (const fg of this.fogs) fg.s.position.x = X(fg.h.x) + Math.sin(now / 700 + fg.h.x) * 10;
    for (const c of this.closed) {
      (c.material as THREE.MeshBasicMaterial).opacity = this.world.closed.includes(c.userData.zone) ? 0.25 + f.closedPulse * 0.08 : 0;
    }
    (this.field.material as THREE.MeshBasicMaterial).opacity = 0.1 + Math.sin(now / 400) * 0.04;
    const wm = this.water.material as THREE.MeshStandardMaterial;
    wm.color.setHSL(0.55, 0.42, 0.22 + Math.sin(now / 900) * 0.015);

    // See-through horn when it stands between the camera and you.
    const head = new THREE.Vector3(px, 30, pz);
    const toMe = head.clone().sub(this.camera.position);
    this.ray.set(this.camera.position, toMe.clone().normalize());
    this.ray.far = toMe.length();
    const blocked = this.ray.intersectObject(this.horn, false).length > 0;
    this.hornFade += ((blocked ? 0.25 : 1) - this.hornFade) * Math.min(1, dt * 8);
    const hm = this.horn.material as THREE.MeshStandardMaterial;
    hm.transparent = this.hornFade < 0.99;
    hm.opacity = this.hornFade;
    hm.depthWrite = this.hornFade >= 0.99;

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.renderer.dispose();
  }
}

// A round mask that fades out over the outer part of the circle.
let soft: THREE.Texture | null = null;
function softEdge() {
  if (soft) return soft;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const c = cv.getContext("2d")!;
  const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.8, "#fff");
  g.addColorStop(1, "#000");
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  soft = new THREE.CanvasTexture(cv);
  return soft;
}
