// Real, rigged people: two scanned-style Mixamo characters (a man in field
// gear and a woman in street clothes) animated by idle / walk / run clips,
// with the game's poses (swinging, blocking, waving, saluting...) laid over
// the top by aiming the arm and spine bones. Browser only.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { PoseOpts } from "./kit";

type Clips = { idle: THREE.AnimationClip; walk: THREE.AnimationClip; run: THREE.AnimationClip };
type Template = { scene: THREE.Object3D; height: number; minY: number; clips: Clips };

let templates: Template[] | null = null;
let loading: Promise<Template[] | null> | null = null;

export function peopleModels() {
  return templates;
}

export function loadPeopleModels() {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    const [man, woman] = await Promise.all([
      loader.loadAsync("/models/Soldier.glb"),
      loader.loadAsync("/models/Michelle.glb"),
    ]);
    // Only bone rotations: position tracks would walk people off, and the
    // rigs' root nodes differ.
    const clip = (name: string) => {
      const c = man.animations.find((a) => a.name === name)!.clone();
      c.tracks = c.tracks.filter((t) => t.name.startsWith("mixamorig") && t.name.endsWith(".quaternion"));
      return c;
    };
    const manClips: Clips = { idle: clip("Idle"), walk: clip("Walk"), run: clip("Run") };
    // Measure before any animation touches the bones.
    const size = (scene: THREE.Object3D) => {
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene, true);
      return { height: box.max.y - box.min.y, minY: box.min.y };
    };
    const manSize = size(man.scene);
    const womanSize = size(woman.scene);
    // Same skeleton names, but the rigs' bones sit in different frames, so
    // the man's moves are carried over to the woman bone by bone.
    const womanClips: Clips = {
      idle: retarget(manClips.idle, man.scene, woman.scene),
      walk: retarget(manClips.walk, man.scene, woman.scene),
      run: retarget(manClips.run, man.scene, woman.scene),
    };
    templates = [
      { scene: man.scene, ...manSize, clips: manClips },
      { scene: woman.scene, ...womanSize, clips: womanClips },
    ];
    return templates;
  })().catch((e) => {
    console.warn("Couldn't load the people models; using simple figures.", e);
    return null;
  });
  return loading;
}

function bonesOf(root: THREE.Object3D) {
  const list: THREE.Bone[] = [];
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) list.push(o as THREE.Bone);
  });
  return list; // parents before children
}

// Carry a clip from one rig to another with the same bone names: each bone
// turns from its resting orientation the same way, in world terms, as the
// source bone does. Baked at 30 frames a second.
function retarget(clip: THREE.AnimationClip, src: THREE.Object3D, dst: THREE.Object3D) {
  const srcBones = new Map(bonesOf(src).map((b) => [b.name, b]));
  const dstBones = bonesOf(dst);
  const world = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
  src.updateMatrixWorld(true);
  dst.updateMatrixWorld(true);
  const srcRestInv = new Map([...srcBones].map(([n, b]) => [n, world(b).invert()]));
  const dstRest = new Map(dstBones.map((b) => [b.name, world(b)]));
  const dstLocalRest = new Map(dstBones.map((b) => [b.name, b.quaternion.clone()]));
  const mixer = new THREE.AnimationMixer(src);
  mixer.clipAction(clip).play();
  const fps = 30;
  const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(frames);
  const values = new Map(dstBones.map((b) => [b.name, new Float32Array(frames * 4)]));
  const cur = new Map<string, THREE.Quaternion>();
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / fps);
    times[f] = t;
    mixer.setTime(t);
    src.updateMatrixWorld(true);
    cur.clear();
    for (const b of dstBones) {
      const parentWorld = b.parent && cur.has(b.parent.name) ? cur.get(b.parent.name)! : b.parent ? world(b.parent) : new THREE.Quaternion();
      const s = srcBones.get(b.name);
      const w = s
        ? world(s).multiply(srcRestInv.get(b.name)!).multiply(dstRest.get(b.name)!)
        : parentWorld.clone().multiply(dstLocalRest.get(b.name)!);
      cur.set(b.name, w);
      const local = parentWorld.clone().invert().multiply(w);
      local.toArray(values.get(b.name)!, f * 4);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(src);
  // put the source back in its resting pose
  src.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.pose();
  });
  const tracks = dstBones.map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values.get(b.name)!));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
const lerpDir = (a: THREE.Vector3, b: THREE.Vector3, k: number) => a.clone().lerp(b, k).normalize();

// Arm directions in the character's own space (it faces +Z, its right is -X).
const POSE = {
  carryF: v(-0.1, -0.55, 0.85),
  windU: v(-0.35, 0.75, -0.55),
  windF: v(-0.1, 0.95, 0.3),
  strikeU: v(-0.15, -0.25, 1),
  strikeF: v(-0.05, -0.4, 1),
  blockUR: v(-0.35, -0.3, 0.9),
  blockFR: v(0.45, 0.85, 0.3),
  blockUL: v(0.35, -0.3, 0.9),
  blockFL: v(-0.45, 0.85, 0.3),
  raiseU: v(-0.15, 1, 0.05),
  raiseF: v(-0.1, 1, 0),
  waveU: v(-0.95, 0.3, 0.1),
  saluteU: v(0.15, 1, 0.15),
  saluteF: v(0.1, 1, 0.05),
  reachU: v(-0.15, -0.5, 0.85),
  reachF: v(-0.05, -0.6, 0.8),
  hurtSpine: v(0, 0.94, -0.35),
};

export class RealBody {
  group = new THREE.Group();
  holder = new THREE.Group(); // weapons go here; it rides the right hand
  mats: THREE.MeshStandardMaterial[] = [];
  private mixer: THREE.AnimationMixer;
  private actions: Record<keyof Clips, THREE.AnimationAction>;
  private bones: Record<string, THREE.Bone> = {};
  bone(name: string): THREE.Bone | undefined {
    return this.bones[name];
  }
  private rootQ = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private clock = Math.random() * 10;

  constructor(t: Template, height: number, private unitsPerMeter: number, seed: number) {
    const model = SkeletonUtils.clone(t.scene);
    const k = height / t.height;
    model.scale.setScalar(k);
    model.position.y = -t.minY * k;
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
          const c = (m as THREE.MeshStandardMaterial).clone();
          // A little variety between people who share a model.
          const hsl = { h: 0, s: 0, l: 0 };
          c.color.getHSL(hsl);
          c.color.setHSL(hsl.h, hsl.s, hsl.l * (0.88 + ((seed >>> 3) % 25) / 100));
          this.mats.push(c);
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
      if ((o as THREE.Bone).isBone) this.bones[o.name.replace(/^mixamorig:?/, "")] = o as THREE.Bone;
    });
    this.group.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    const act = (c: THREE.AnimationClip) => {
      const a = this.mixer.clipAction(c);
      a.play();
      a.time = Math.random() * c.duration;
      return a;
    };
    this.actions = { idle: act(t.clips.idle), walk: act(t.clips.walk), run: act(t.clips.run) };
    this.bones.RightHand?.add(this.holder);
  }

  // Point a bone (its +Y runs along it) toward a direction given in the
  // character's own space, by amount w.
  private aim(name: string, dir: THREE.Vector3, w: number) {
    const bone = this.bones[name];
    if (!bone || w <= 0.001 || !bone.parent) return;
    bone.parent.getWorldQuaternion(this.q1);
    bone.getWorldQuaternion(this.q2);
    const axis = this.v1.copy(UP).applyQuaternion(this.q2);
    const target = this.v2.copy(dir).applyQuaternion(this.rootQ);
    const turn = new THREE.Quaternion().setFromUnitVectors(axis, target);
    const local = this.q1.invert().multiply(turn.multiply(this.q2));
    bone.quaternion.slerp(local, Math.min(1, w));
    bone.updateMatrixWorld(true);
  }

  update(dt: number, speed: number, opts: PoseOpts, armed: boolean) {
    this.clock += dt;
    const m = Math.min(1, speed / 0.4);
    const run = Math.max(0, Math.min(1, (speed - 0.5) / 0.4));
    const dead = (opts.dead ?? 0) > 0.5;
    this.actions.idle.setEffectiveWeight(dead ? 1 : 1 - m);
    this.actions.walk.setEffectiveWeight(dead ? 0 : m * (1 - run));
    this.actions.run.setEffectiveWeight(dead ? 0 : m * run);
    this.actions.walk.setEffectiveTimeScale(Math.max(0.7, Math.min(1.4, speed / 0.45)));
    this.mixer.update(dead ? 0 : dt);

    this.group.updateMatrixWorld(true);
    this.group.getWorldQuaternion(this.rootQ);

    if (opts.hurt) this.aim("Spine1", POSE.hurtSpine, 0.8);

    // Right arm: the strongest pose wins.
    if (opts.windup) {
      this.aim("RightArm", POSE.windU, 1);
      this.aim("RightForeArm", POSE.windF, 1);
    } else if (opts.swing !== undefined && opts.swing >= 0) {
      const k = Math.min(1, opts.swing * 1.4);
      this.aim("RightArm", lerpDir(POSE.windU, POSE.strikeU, k), 1);
      this.aim("RightForeArm", lerpDir(POSE.windF, POSE.strikeF, k), 1);
    } else if (opts.block) {
      this.aim("RightArm", POSE.blockUR, 1);
      this.aim("RightForeArm", POSE.blockFR, 1);
      this.aim("LeftArm", POSE.blockUL, 1);
      this.aim("LeftForeArm", POSE.blockFL, 1);
    } else if (opts.raise) {
      this.aim("RightArm", POSE.raiseU, opts.raise);
      this.aim("RightForeArm", POSE.raiseF, opts.raise);
    } else if (opts.wave) {
      this.aim("RightArm", POSE.waveU, opts.wave);
      this.aim("RightForeArm", v(-0.25 + Math.sin(this.clock * 9) * 0.35, 1, 0.15), opts.wave);
    } else if (opts.reach) {
      this.aim("RightArm", POSE.reachU, opts.reach);
      this.aim("RightForeArm", POSE.reachF, opts.reach);
    } else if (armed && !dead) {
      this.aim("RightForeArm", POSE.carryF, 0.7);
    }
    if (opts.salute) {
      this.aim("LeftArm", POSE.saluteU, opts.salute);
      this.aim("LeftForeArm", POSE.saluteF, opts.salute);
    }

    this.placeWeapon();
  }

  // Grip the weapon across the fist: its length runs forward from the hand,
  // square to the forearm; the bow stands along the forearm.
  private placeWeapon() {
    const hand = this.bones.RightHand;
    const fore = this.bones.RightForeArm;
    if (!hand || !fore || !this.holder.children.length) return;
    const a = fore.getWorldPosition(new THREE.Vector3());
    const b = hand.getWorldPosition(new THREE.Vector3());
    const along = b.clone().sub(a).normalize();
    const fwd = FWD.clone().applyQuaternion(this.rootQ);
    let w = fwd.clone().addScaledVector(along, -fwd.dot(along));
    if (w.lengthSq() < 0.04) w = UP.clone().applyQuaternion(this.rootQ).addScaledVector(along, -along.y);
    w.normalize();
    const x = new THREE.Vector3().crossVectors(w, along).normalize();
    const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, w, along));
    hand.getWorldQuaternion(this.q1);
    this.holder.quaternion.copy(this.q1.invert().multiply(world));
    // Weapons are built in metres: one metre is unitsPerMeter of this body's units.
    const metre = this.group.getWorldScale(new THREE.Vector3()).x * this.unitsPerMeter;
    const s = hand.getWorldScale(new THREE.Vector3()).x;
    this.holder.scale.setScalar(metre / s);
    this.holder.position.set(0, (0.07 * metre) / s, 0);
  }
}
