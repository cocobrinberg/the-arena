// The Phaser scene that draws a fight. All game logic lives in
// lib/fight/sim.ts; this file only turns fight state into pictures.

import type * as PhaserType from "phaser";
import { sfx } from "@/lib/sfx";
import {
  ARENA_W, FLEE_TICKS, MAX_TICKS, WEAPONS, step,
  type Fighter, type FightInput, type FightState, type SimEvent,
} from "@/lib/fight/sim";
import type { FightAI } from "@/lib/fight/ai";
import type { InputSource } from "./input";

export const VIEW_W = 960;
export const VIEW_H = 540;
const GROUND = 468;
const MARGIN = 50;
const mapX = (x: number) => MARGIN + (x / ARENA_W) * (VIEW_W - MARGIN * 2);

export type Backdrop = "day" | "night" | "bloodbath";

// Shared between React and Phaser. React fills inputs and reads results.
export type FightController = {
  state: FightState; // authoritative state (or latest network state)
  view: FightState; // what we draw (smoothed on the remote side)
  me: 0 | 1;
  authority: boolean;
  running: boolean;
  countdownAt: number | null; // performance.now() when the countdown began
  local: InputSource;
  remote: InputSource;
  ai: FightAI | null; // controls the side that isn't me, if any
  backdrop: Backdrop;
  onSnapshotDue?: (events: SimEvent[]) => void; // authority: send state now
  onEnd?: () => void;
};

type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number };
type Floater = { text: PhaserType.GameObjects.Text; vy: number; life: number };

const hex = (c: string) => parseInt(c.replace("#", ""), 16);

export function createFightScene(Phaser: typeof PhaserType, ctl: FightController) {
  return class FightScene extends Phaser.Scene {
    private g!: PhaserType.GameObjects.Graphics;
    private hud!: PhaserType.GameObjects.Graphics;
    private names: PhaserType.GameObjects.Text[] = [];
    private weapons: PhaserType.GameObjects.Text[] = [];
    private timer!: PhaserType.GameObjects.Text;
    private banner!: PhaserType.GameObjects.Text;
    private sub!: PhaserType.GameObjects.Text;
    private youTag!: PhaserType.GameObjects.Text;
    private particles: Particle[] = [];
    private floaters: Floater[] = [];
    private trail: [number, number] = [100, 100];
    private acc = 0;
    private hitstop = 0;
    private pendingEvents: SimEvent[] = [];
    private ended = false;
    private lastBeat = -1;

    constructor() {
      super("fight");
    }

    create() {
      this.drawBackdrop();
      this.g = this.add.graphics().setDepth(2);
      this.hud = this.add.graphics().setDepth(5);
      const font = { fontFamily: "system-ui, sans-serif", fontStyle: "bold" };
      ctl.view.f.forEach((f, i) => {
        this.names.push(
          this.add.text(i === 0 ? 24 : VIEW_W - 24, 46, f.setup.name.toUpperCase(), { ...font, fontSize: "18px", color: "#ffffff" })
            .setOrigin(i === 0 ? 0 : 1, 0).setDepth(6),
        );
        this.weapons.push(
          this.add.text(i === 0 ? 24 : VIEW_W - 24, 68, WEAPONS[f.setup.weapon].name, { ...font, fontSize: "12px", color: "#d4d4d8" })
            .setOrigin(i === 0 ? 0 : 1, 0).setDepth(6),
        );
      });
      this.trail = [ctl.view.f[0].hp, ctl.view.f[1].hp];
      this.timer = this.add.text(VIEW_W / 2, 18, "60", { ...font, fontSize: "30px", color: "#fbbf24" }).setOrigin(0.5, 0).setDepth(6);
      this.banner = this.add.text(VIEW_W / 2, VIEW_H / 2 - 50, "", {
        ...font, fontSize: "84px", color: "#fbbf24", stroke: "#000000", strokeThickness: 8,
      }).setOrigin(0.5).setDepth(10);
      this.sub = this.add.text(VIEW_W / 2, VIEW_H / 2 + 20, "", {
        ...font, fontSize: "22px", color: "#ffffff", stroke: "#000000", strokeThickness: 5,
      }).setOrigin(0.5).setDepth(10);
      this.youTag = this.add.text(0, 0, "YOU", { ...font, fontSize: "13px", color: "#fbbf24" }).setOrigin(0.5).setDepth(6);
    }

    private drawBackdrop() {
      const bg = this.add.graphics().setDepth(0);
      const palette = {
        day: { top: 0x7cc4e8, bottom: 0xf7d9a8, hill: 0x4b6b3a, tree: 0x2f4a25, ground: 0x5b4a32 },
        night: { top: 0x070b1f, bottom: 0x23305a, hill: 0x18243d, tree: 0x0e1626, ground: 0x2a2433 },
        bloodbath: { top: 0xd9772b, bottom: 0xf6c36a, hill: 0x7a4a2a, tree: 0x4a2c1a, ground: 0x6b4a2a },
      }[ctl.backdrop];
      bg.fillGradientStyle(palette.top, palette.top, palette.bottom, palette.bottom, 1);
      bg.fillRect(0, 0, VIEW_W, GROUND);
      if (ctl.backdrop === "night") {
        bg.fillStyle(0xffffff, 0.8);
        for (let i = 0; i < 60; i++) bg.fillCircle((i * 157) % VIEW_W, (i * 71) % 260, i % 5 === 0 ? 1.6 : 0.9);
        bg.fillStyle(0xf8f4e3, 1);
        bg.fillCircle(800, 80, 30);
      } else {
        bg.fillStyle(0xfff4c2, 0.9);
        bg.fillCircle(820, 90, 34);
      }
      // clouds
      if (ctl.backdrop !== "night") {
        bg.fillStyle(0xffffff, 0.55);
        for (const [cx, cy, s] of [[140, 90, 1], [420, 60, 1.3], [640, 120, 0.9]] as const) {
          bg.fillEllipse(cx, cy, 90 * s, 30 * s);
          bg.fillEllipse(cx + 30 * s, cy - 12 * s, 60 * s, 34 * s);
          bg.fillEllipse(cx - 28 * s, cy - 6 * s, 50 * s, 26 * s);
        }
      }
      // far mountains
      const shade = (c: number, amt: number) => Phaser.Display.Color.IntegerToColor(c).lighten(amt).color;
      bg.fillStyle(shade(palette.hill, 18), 0.8);
      for (let x = -80; x < VIEW_W + 80; x += 170) {
        const h = 150 + ((x * 53) % 90);
        bg.fillTriangle(x, GROUND - 40, x + 110, GROUND - 40 - h, x + 220, GROUND - 40);
      }
      bg.fillStyle(0xffffff, ctl.backdrop === "night" ? 0.15 : 0.5);
      for (let x = -80; x < VIEW_W + 80; x += 170) {
        const h = 150 + ((x * 53) % 90);
        bg.fillTriangle(x + 85, GROUND - 40 - h + 26, x + 110, GROUND - 40 - h, x + 135, GROUND - 40 - h + 26);
      }
      // hills
      bg.fillStyle(palette.hill, 1);
      for (let x = -100; x < VIEW_W + 100; x += 220) bg.fillEllipse(x + 60, GROUND + 10, 420, 220);
      // back row of trees, then a darker front row
      bg.fillStyle(shade(palette.tree, 10), 1);
      for (let x = -20; x < VIEW_W; x += 46) {
        const h = 50 + ((x * 29) % 40);
        bg.fillTriangle(x, GROUND - 40, x + 18, GROUND - 40 - h, x + 36, GROUND - 40);
      }
      for (let x = 10; x < VIEW_W; x += 64) {
        const h = 70 + ((x * 37) % 60);
        bg.fillStyle(0x3b2414, 1);
        bg.fillRect(x + 19, GROUND - 26, 6, 10);
        bg.fillStyle(palette.tree, 1);
        bg.fillTriangle(x, GROUND - 20, x + 22, GROUND - 20 - h, x + 44, GROUND - 20);
        bg.fillTriangle(x + 4, GROUND - 20 - h * 0.35, x + 22, GROUND - 20 - h - 10, x + 40, GROUND - 20 - h * 0.35);
      }
      if (ctl.backdrop === "bloodbath") {
        // the golden horn
        bg.fillStyle(0xd4a017, 1);
        bg.fillTriangle(VIEW_W / 2 - 120, GROUND - 6, VIEW_W / 2 + 90, GROUND - 90, VIEW_W / 2 + 120, GROUND - 6);
        bg.fillStyle(0x8a6a10, 1);
        bg.fillEllipse(VIEW_W / 2 + 104, GROUND - 48, 40, 84);
      }
      bg.fillStyle(palette.ground, 1);
      bg.fillRect(0, GROUND, VIEW_W, VIEW_H - GROUND);
      bg.fillStyle(0x000000, 0.25);
      bg.fillRect(0, GROUND, VIEW_W, 4);
      // dirt texture and grass tufts
      for (let k = 0; k < 90; k++) {
        const x = (k * 97) % VIEW_W;
        const y = GROUND + 8 + ((k * 31) % (VIEW_H - GROUND - 12));
        bg.fillStyle(0x000000, 0.12);
        bg.fillEllipse(x, y, 6 + (k % 4) * 3, 3);
      }
      bg.fillStyle(shade(palette.hill, 8), 1);
      for (let x = 4; x < VIEW_W; x += 23) {
        bg.fillTriangle(x, GROUND + 2, x + 3, GROUND - 8 - (x % 7), x + 6, GROUND + 2);
        bg.fillTriangle(x + 5, GROUND + 2, x + 9, GROUND - 5 - (x % 5), x + 12, GROUND + 2);
      }
      // escape zones
      bg.fillStyle(0xffffff, 0.06);
      bg.fillRect(0, 0, MARGIN, GROUND);
      bg.fillRect(VIEW_W - MARGIN, 0, MARGIN, GROUND);
    }

    update(_time: number, delta: number) {
      const now = performance.now();

      // Countdown: 3, 2, 1, FIGHT!
      if (!ctl.running && ctl.countdownAt !== null && !ctl.view.result) {
        const t = (now - ctl.countdownAt) / 1000;
        const beat = Math.floor(t);
        if (beat !== this.lastBeat && beat < 4) {
          this.lastBeat = beat;
          if (beat < 3) sfx.drum();
          else sfx.hit(true);
        }
        this.banner.setText(t < 3 ? String(3 - beat) : "FIGHT!");
        if (t >= 3) ctl.running = true;
      } else if (ctl.running && !ctl.view.result && this.banner.text === "FIGHT!") {
        if (now - (ctl.countdownAt ?? 0) > 3800) this.banner.setText("");
      }

      // Simulate (authority only), fixed 60 ticks per second.
      if (ctl.authority && ctl.running && !ctl.state.result) {
        this.acc += Math.min(delta, 100);
        while (this.acc >= 1000 / 60) {
          this.acc -= 1000 / 60;
          if (this.hitstop > 0) {
            this.hitstop--;
            continue;
          }
          const mine = ctl.local.take();
          const theirs = ctl.ai ? ctl.ai(ctl.state) : ctl.remote.take();
          const inputs: [FightInput, FightInput] = ctl.me === 0 ? [mine, theirs] : [theirs, mine];
          step(ctl.state, inputs);
          this.handleEvents(ctl.state.events);
          this.pendingEvents.push(...ctl.state.events);
          if (ctl.state.tick % 4 === 0 || ctl.state.result) {
            ctl.onSnapshotDue?.(this.pendingEvents);
            this.pendingEvents = [];
          }
          if (ctl.state.result) break;
        }
        ctl.view = ctl.state;
      } else if (!ctl.authority) {
        // Smooth toward the latest network state.
        const v = ctl.view;
        const s = ctl.state;
        if (v !== s) {
          v.tick = s.tick;
          v.result = s.result;
          v.projectiles = s.projectiles;
          v.ground = s.ground;
          s.f.forEach((sf, i) => {
            const vf = v.f[i];
            const far = Math.abs(sf.x - vf.x) > 120;
            vf.x = far ? sf.x : vf.x + (sf.x - vf.x) * 0.45;
            vf.y = vf.y + (sf.y - vf.y) * 0.5;
            Object.assign(vf, { facing: sf.facing, hp: sf.hp, stamina: sf.stamina, state: sf.state, attack: sf.attack, fleeTimer: sf.fleeTimer, hurt: sf.hurt, timer: sf.timer, weapon: sf.weapon, arms: sf.arms, knives: sf.knives });
          });
        }
      }

      if (ctl.view.result && !this.ended) {
        this.ended = true;
        const r = ctl.view.result;
        this.banner.setText(r.reason === "ko" ? "K.O.!" : r.reason === "fled" ? "ESCAPED!" : "TIME!");
        const winner = r.winner !== null ? ctl.view.f[r.winner].setup.name : null;
        this.sub.setText(
          r.reason === "ko" ? `${winner} wins`
            : r.reason === "fled" ? `${ctl.view.f[r.fled!].setup.name} got away`
            : "Both tributes survive",
        );
        if (r.reason === "ko") {
          sfx.cannon();
          this.cameras.main.shake(400, 0.012);
        }
        this.time.delayedCall(1800, () => ctl.onEnd?.());
      }

      this.draw(now);
    }

    // Called by React on the remote side when a network snapshot arrives.
    remoteEvents(events: SimEvent[]) {
      this.handleEvents(events);
    }

    private handleEvents(events: SimEvent[]) {
      for (const e of events) {
        switch (e.type) {
          case "hit": {
            sfx.hit(e.heavy);
            this.burst(mapX(e.x), GROUND - e.y, e.heavy ? 0xff3b3b : 0xff8a65, e.heavy ? 18 : 10);
            this.floatText(mapX(e.x), GROUND - e.y - 20, `-${e.dmg}`, e.heavy ? "#ff4d4d" : "#ffd166", e.heavy ? 34 : 24);
            if (e.lethal || e.zone === "head") {
              this.burst(mapX(e.x), GROUND - e.y, 0xb91c1c, 30);
              this.floatText(mapX(e.x), GROUND - e.y - 60, e.lethal ? (e.zone === "head" ? "HEADSHOT!" : "STRAIGHT THROUGH THE CHEST!") : "HEADSHOT", "#ef4444", e.lethal ? 40 : 28);
              this.cameras.main.shake(260, 0.014);
              this.hitstop = 10;
              break;
            }
            if (e.heavy) {
              this.cameras.main.shake(160, 0.008);
              this.hitstop = 5;
            } else {
              this.hitstop = 2;
            }
            break;
          }
          case "block":
            sfx.block();
            this.burst(mapX(e.x), GROUND - e.y, 0x9ad8ff, 8);
            this.floatText(mapX(e.x), GROUND - e.y - 20, "BLOCK", "#9ad8ff", 18);
            break;
          case "miss":
            this.floatText(mapX(e.x), GROUND - e.y - 30, "DODGE", "#c4f1be", 18);
            break;
          case "swing":
            sfx.swing(e.heavy);
            break;
          case "shoot":
          case "throw":
            sfx.shoot();
            break;
          case "switch":
          case "pickup":
            sfx.swing(false);
            break;
          case "flee":
            sfx.chime();
            break;
        }
      }
    }

    private burst(x: number, y: number, color: number, n: number) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 2 + Math.random() * 5;
        this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 0, max: 20 + Math.random() * 15, color, size: 2 + Math.random() * 3 });
      }
    }

    private floatText(x: number, y: number, text: string, color: string, size: number) {
      const t = this.add.text(x, y, text, {
        fontFamily: "system-ui, sans-serif", fontStyle: "bold", fontSize: `${size}px`, color, stroke: "#000000", strokeThickness: 4,
      }).setOrigin(0.5).setDepth(8);
      this.floaters.push({ text: t, vy: -1.6, life: 45 });
    }

    private draw(now: number) {
      const g = this.g;
      g.clear();
      const v = ctl.view;

      // weapons lying in the dirt
      for (const gi of v.ground ?? []) {
        const x = mapX(gi.x);
        g.fillStyle(0xfde68a, 0.18 + 0.1 * Math.sin(now / 200));
        g.fillEllipse(x, GROUND - 2, 60, 14);
        this.drawWeapon(g, gi.weapon, [x, GROUND - 6], 1, false, 1, 0.05);
      }

      // projectiles: arrows, thrown rocks, knives, spears, axes
      for (const p of v.projectiles) {
        const x = mapX(p.x);
        const y = GROUND - p.y;
        const dir = p.vx > 0 ? 1 : -1;
        if (p.kind === "spear" || p.kind === "bow") {
          this.drawWeapon(g, p.kind, [x - dir * 20, y], dir, false, 1, -(p.vy ?? 0) * 0.06 * dir);
          continue;
        }
        if (p.kind === "axe") {
          this.drawWeapon(g, "axe", [x, y], dir, false, 1, (now / 60) * dir);
          continue;
        }
        if (p.kind === "rock") {
          g.fillStyle(0x8a8079, 1);
          g.fillCircle(x, y, 7);
          g.fillStyle(0xb5aca4, 1);
          g.fillCircle(x - 2, y - 2, 3);
          continue;
        }
        if (p.kind === "knife") {
          const spin = now / 40;
          const cx = Math.cos(spin) * 12;
          const cy = Math.sin(spin) * 12;
          g.lineStyle(4, 0xe4e4e7, 1);
          g.lineBetween(x - cx, y - cy, x + cx, y + cy);
          g.lineStyle(4, 0x7c2d12, 1);
          g.lineBetween(x - cx, y - cy, x - cx * 0.4, y - cy * 0.4);
          continue;
        }
        g.lineStyle(3, 0xf5e6c8, 1);
        g.lineBetween(x - dir * 22, y, x + dir * 6, y);
        g.fillStyle(0xd4d4d8, 1);
        g.fillTriangle(x + dir * 12, y, x + dir * 4, y - 4, x + dir * 4, y + 4);
      }

      v.f.forEach((f, i) => this.drawFighter(g, f, i as 0 | 1, now));

      // particles
      for (const p of this.particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.3;
        p.life++;
        g.fillStyle(p.color, 1 - p.life / p.max);
        g.fillCircle(p.x, p.y, p.size);
      }
      this.particles = this.particles.filter((p) => p.life < p.max);
      for (const fl of this.floaters) {
        fl.text.y += fl.vy;
        fl.life--;
        fl.text.setAlpha(Math.min(1, fl.life / 20));
      }
      this.floaters = this.floaters.filter((fl) => {
        if (fl.life <= 0) fl.text.destroy();
        return fl.life > 0;
      });

      this.drawHud();
    }

    private drawFighter(g: PhaserType.GameObjects.Graphics, f: Fighter, i: 0 | 1, now: number) {
      if (f.state === "fled") return;
      const sx = mapX(f.x);
      const gy = GROUND - f.y;
      const color = hex(f.setup.color);
      const flash = f.hurt < 5;
      const body = flash ? 0xffffff : color;
      const dir = f.facing;
      const weapon = f.weapon;
      this.weapons[i]?.setText(WEAPONS[weapon].name);

      // shadow
      g.fillStyle(0x000000, 0.3);
      g.fillEllipse(sx, GROUND + 4, Math.max(16, 46 - f.y * 0.2), 10);

      if (f.state === "dead") {
        g.fillStyle(color, 0.9);
        g.fillRoundedRect(sx - 36, GROUND - 14, 60, 14, 6);
        g.fillStyle(0xf1d3b3, 1);
        g.fillCircle(sx + 32 * -dir, GROUND - 9, 10);
        return;
      }

      const alpha = f.state === "dodge" ? 0.55 : 1;
      const crouch = f.state === "dodge" ? 14 : f.state === "block" ? 4 : 0;
      const t = now / 1000;
      const walk = f.state === "walk" ? Math.sin(t * 14 + i) : 0;
      const bob = f.state === "idle" ? Math.sin(t * 3 + i) * 1.5 : 0;
      const lean = f.state === "hitstun" ? -dir * 8 : f.state === "active" ? dir * 6 : 0;
      const hipY = gy - 48 + crouch;
      const shoulderY = gy - 88 + crouch + bob;
      const hx = sx + lean;

      const skin = flash ? 0xffffff : 0xf1c9a5;
      const skinDark = flash ? 0xffffff : 0xc99a74;
      const ink = 0x14110f;
      const dark = Phaser.Display.Color.IntegerToColor(color).darken(30).color;
      const limb = (x1: number, y1: number, x2: number, y2: number, w: number, c: number) => {
        g.lineStyle(w + 4, ink, alpha);
        g.lineBetween(x1, y1, x2, y2);
        g.lineStyle(w, c, alpha);
        g.lineBetween(x1, y1, x2, y2);
      };
      // legs: trousers and boots
      const feet: [number, number][] = f.y > 0
        ? [[sx - 12, gy - 14], [sx + 14, gy - 22]]
        : [[sx - 10 - walk * 12, gy], [sx + 10 + walk * 12, gy]];
      for (const [fx, fy] of feet) {
        const kx = (sx + fx) / 2 + dir * 4;
        const ky = (hipY + fy) / 2;
        limb(sx, hipY, kx, ky, 8, 0x3b3630);
        limb(kx, ky, fx, fy - 4, 7, 0x3b3630);
        g.fillStyle(ink, alpha);
        g.fillRoundedRect(fx - 6 + dir * 2, fy - 7, 14, 7, 3);
      }
      // back arm
      limb(hx, shoulderY + 4, hx - dir * 12, shoulderY + 30, 6, skinDark);
      // torso: tunic with shading and a belt
      g.fillStyle(ink, alpha);
      g.fillRoundedRect(hx - 14, shoulderY - 7, 28, hipY - shoulderY + 14, 10);
      g.fillStyle(body, alpha);
      g.fillRoundedRect(hx - 12, shoulderY - 5, 24, hipY - shoulderY + 10, 9);
      g.fillStyle(flash ? 0xffffff : dark, alpha);
      g.fillRoundedRect(hx - 12 + (dir > 0 ? 0 : 14), shoulderY - 5, 10, hipY - shoulderY + 10, 6);
      g.fillStyle(0x5b3a1e, alpha);
      g.fillRect(hx - 12, hipY - 6, 24, 5);
      g.fillStyle(0xd4a017, alpha);
      g.fillRect(hx - 3, hipY - 6, 6, 5);
      // neck and head
      limb(hx, shoulderY - 2, hx + dir * 2, shoulderY - 10, 6, skin);
      g.fillStyle(ink, alpha);
      g.fillCircle(hx + dir * 2, shoulderY - 18, 14);
      g.fillStyle(skin, alpha);
      g.fillCircle(hx + dir * 2, shoulderY - 18, 12);
      // hair
      g.fillStyle(0x3a2516, alpha);
      g.slice(hx + dir * 2, shoulderY - 18, 12.5, Math.PI * 1.05, Math.PI * 1.95, false);
      g.fillPath();
      g.fillCircle(hx - dir * 8, shoulderY - 20, 6);
      g.fillStyle(color, alpha);
      g.fillRect(hx - 11 + dir * 2, shoulderY - 25, 22, 4); // headband
      // face
      g.fillStyle(ink, alpha);
      g.fillCircle(hx + dir * 8, shoulderY - 18, 2);
      g.fillStyle(skinDark, alpha);
      g.fillCircle(hx + dir * 13, shoulderY - 14, 2.5);
      if (f.state === "hitstun") {
        g.lineStyle(2, ink, alpha);
        g.lineBetween(hx + dir * 5, shoulderY - 11, hx + dir * 10, shoulderY - 10);
      }

      // weapon arm: hand position by state
      const reachVis = Math.min(WEAPONS[weapon].reach * 0.55, 62);
      let hand: [number, number];
      switch (f.state) {
        case "windup":
          hand = f.attack === "heavy" ? [hx - dir * 22, shoulderY - 14] : [hx - dir * 14, shoulderY + 2];
          break;
        case "active":
          hand = [hx + dir * reachVis, shoulderY + 8];
          break;
        case "recover":
          hand = [hx + dir * 28, shoulderY + 18];
          break;
        case "block":
          hand = [hx + dir * 16, shoulderY - 6];
          break;
        case "hitstun":
          hand = [hx - dir * 8, shoulderY + 22];
          break;
        default:
          hand = [hx + dir * 20, shoulderY + 24];
      }
      limb(hx, shoulderY + 4, (hx + hand[0]) / 2, (shoulderY + 4 + hand[1]) / 2 + 4, 7, skin);
      limb((hx + hand[0]) / 2, (shoulderY + 4 + hand[1]) / 2 + 4, hand[0], hand[1], 6, skin);
      this.drawWeapon(g, weapon, hand, dir, f.state === "active", alpha);

      // block shield glow
      if (f.state === "block") {
        g.lineStyle(4, 0x9ad8ff, 0.8);
        g.beginPath();
        g.arc(hx + dir * 18, shoulderY + 20, 34, dir > 0 ? -1.2 : Math.PI - 1.2, dir > 0 ? 1.2 : Math.PI + 1.2);
        g.strokePath();
      }
      // heavy windup glow
      if (f.state === "windup" && f.attack === "heavy") {
        g.fillStyle(0xff5533, 0.25 + 0.2 * Math.sin(now / 40));
        g.fillCircle(hand[0], hand[1], 16);
      }

      // escape meter
      if (f.fleeTimer > 0) {
        const w = 60;
        g.fillStyle(0x000000, 0.6);
        g.fillRect(sx - w / 2, gy - 150, w, 8);
        g.fillStyle(0x6ee7b7, 1);
        g.fillRect(sx - w / 2, gy - 150, (w * f.fleeTimer) / FLEE_TICKS, 8);
      }

      if (i === ctl.me) {
        this.youTag.setPosition(sx, gy - 140 + (f.fleeTimer > 0 ? -16 : 0));
        g.fillStyle(0xfbbf24, 1);
        g.fillTriangle(sx - 6, gy - 130, sx + 6, gy - 130, sx, gy - 122);
      }
    }

    private drawWeapon(
      g: PhaserType.GameObjects.Graphics, weapon: string, [x0, y0]: [number, number], dir: number, active: boolean, alpha: number,
      angle = 0,
    ) {
      // Draw in a rotated frame so thrown weapons can tumble and tilt.
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const R = (px: number, py: number): [number, number] => [x0 + (px - x0) * cos - (py - y0) * sin, y0 + (px - x0) * sin + (py - y0) * cos];
      const line = (ax: number, ay: number, bx: number, by: number) => {
        const [a1, a2] = R(ax, ay);
        const [b1, b2] = R(bx, by);
        g.lineBetween(a1, a2, b1, b2);
      };
      const tri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
        const [a1, a2] = R(ax, ay);
        const [b1, b2] = R(bx, by);
        const [c1, c2] = R(cx, cy);
        g.fillTriangle(a1, a2, b1, b2, c1, c2);
      };
      const x = x0;
      const y = y0;
      switch (weapon) {
        case "fists":
          g.fillStyle(0xf1d3b3, alpha);
          g.fillCircle(x, y, 6);
          break;
        case "knives":
          g.lineStyle(4, 0x5b3a1e, alpha);
          line(x - dir * 4, y + 1, x + dir * 4, y - 1);
          g.lineStyle(3, 0xe5e7eb, alpha);
          line(x + dir * 4, y - 1, x + dir * 20, y - 5);
          if (active) {
            g.lineStyle(2, 0xffffff, 0.5);
            g.lineBetween(x + dir * 6, y - 14, x + dir * 30, y);
          }
          break;
        case "spear": {
          const len = active ? 70 : 52;
          g.lineStyle(6, 0x2a1a0c, alpha);
          line(x - dir * 34, y + 6, x + dir * len, y - 6);
          g.lineStyle(4, 0x9a6b3a, alpha);
          line(x - dir * 34, y + 6, x + dir * len, y - 6);
          g.fillStyle(0xe5e7eb, alpha);
          tri(x + dir * (len + 18), y - 9, x + dir * len, y - 14, x + dir * len, y + 1);
          g.fillStyle(0x9ca3af, alpha);
          tri(x + dir * (len + 18), y - 9, x + dir * len, y - 6, x + dir * len, y + 1);
          break;
        }
        case "axe":
          g.lineStyle(7, 0x2a1a0c, alpha);
          line(x - dir * 6, y + 14, x + dir * 22, y - 18);
          g.lineStyle(5, 0x8b5a2b, alpha);
          line(x - dir * 6, y + 14, x + dir * 22, y - 18);
          g.fillStyle(0x6b7280, alpha);
          tri(x + dir * 14, y - 28, x + dir * 36, y - 18, x + dir * 20, y - 4);
          g.fillStyle(0xe5e7eb, alpha);
          tri(x + dir * 30, y - 24, x + dir * 36, y - 18, x + dir * 26, y - 10);
          break;
        case "bow":
          g.lineStyle(4, 0x8b5a2b, alpha);
          g.beginPath();
          g.arc(x, y, 22, (dir > 0 ? -1.3 : Math.PI - 1.3) + angle, (dir > 0 ? 1.3 : Math.PI + 1.3) + angle);
          g.strokePath();
          g.lineStyle(1, 0xffffff, 0.7 * alpha);
          line(x + dir * 6, y - 21, x + dir * 6, y + 21);
          break;
      }
    }

    private drawHud() {
      const h = this.hud;
      h.clear();
      const v = ctl.view;
      const barW = 360;
      v.f.forEach((f, i) => {
        this.trail[i] += (f.hp - this.trail[i]) * 0.06;
        if (this.trail[i] < f.hp) this.trail[i] = f.hp;
        const x = i === 0 ? 24 : VIEW_W - 24 - barW;
        const pct = Math.max(0, f.hp) / 100;
        const trailPct = Math.max(0, this.trail[i]) / 100;
        h.fillStyle(0x000000, 0.65);
        h.fillRoundedRect(x - 3, 15, barW + 6, 26, 6);
        h.fillStyle(0xffffff, 0.8);
        if (i === 0) h.fillRect(x, 18, barW * trailPct, 20);
        else h.fillRect(x + barW * (1 - trailPct), 18, barW * trailPct, 20);
        const hpColor = pct > 0.5 ? 0x22c55e : pct > 0.25 ? 0xeab308 : 0xef4444;
        h.fillStyle(hpColor, 1);
        if (i === 0) h.fillRect(x, 18, barW * pct, 20);
        else h.fillRect(x + barW * (1 - pct), 18, barW * pct, 20);
        // stamina
        const st = f.stamina / 100;
        h.fillStyle(0x000000, 0.6);
        h.fillRect(i === 0 ? x : x + barW - 200, 88, 200, 6);
        h.fillStyle(0x60a5fa, 1);
        if (i === 0) h.fillRect(x, 88, 200 * st, 6);
        else h.fillRect(x + barW - 200 * st, 88, 200 * st, 6);
        this.names[i].setColor(i === ctl.me ? "#fbbf24" : "#ffffff");
      });
      const left = Math.max(0, Math.ceil((MAX_TICKS - v.tick) / 60));
      this.timer.setText(String(left));
      this.timer.setColor(left <= 10 ? "#ef4444" : "#fbbf24");
    }
  };
}
