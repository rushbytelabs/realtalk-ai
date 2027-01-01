import * as THREE from "three";
import type { Mood, Status } from "@/lib/types";
import type { GestureKind, MicroExpression } from "@/lib/tools";
import type { MouthPose } from "@/engine/lipsync/LipSync";
import type { AttentionState } from "./Attention";

type Weights = Record<string, number>;

const MOODS: Record<Mood, Weights> = {
  neutral: { mouthSmileLeft: 0.08, mouthSmileRight: 0.08 },
  happy: { mouthSmileLeft: 0.42, mouthSmileRight: 0.42, cheekSquintLeft: 0.3, cheekSquintRight: 0.3, eyeSquintLeft: 0.15, eyeSquintRight: 0.15 },
  excited: { mouthSmileLeft: 0.5, mouthSmileRight: 0.5, browOuterUpLeft: 0.35, browOuterUpRight: 0.35, browInnerUp: 0.25, eyeWideLeft: 0.2, eyeWideRight: 0.2 },
  sad: { mouthFrownLeft: 0.28, mouthFrownRight: 0.28, browInnerUp: 0.55, eyeSquintLeft: 0.1, eyeSquintRight: 0.1 },
  surprised: { browOuterUpLeft: 0.6, browOuterUpRight: 0.6, browInnerUp: 0.55, eyeWideLeft: 0.4, eyeWideRight: 0.4 },
  thoughtful: { browDownLeft: 0.2, browOuterUpRight: 0.3, mouthPressLeft: 0.12, mouthPressRight: 0.12 },
  concerned: { browInnerUp: 0.5, mouthFrownLeft: 0.18, mouthFrownRight: 0.18, eyeSquintLeft: 0.08, eyeSquintRight: 0.08 },
};

export interface FaceInput {
  status: Status;
  mouth: MouthPose;
  mood: Mood;
  mic: number;
  /** Gesture queued from a reply; `seq` bumps so repeats replay. */
  gesture?: { kind: GestureKind; seq: number } | null;
  /** Facial accent tied to the reply's words; `seq` bumps on each new one. */
  micro?: { kind: MicroExpression; seq: number } | null;
  /** Let her drift out of frame while the user works (idle + pointer still). */
  peekHide?: boolean;
}

export type FaceFrame = FaceInput & { attention: AttentionState };

const GESTURE_LENGTH: Record<GestureKind, number> = {
  wave: 1.55,
  shrug: 1.35,
  eyeRoll: 1.35,
  chin: 2.5,
  hairToss: 1.3,
};

/** Gesture contribution to the arm bones: [x, y, z] added on top of the rest pose. */
function gestureBones(kind: GestureKind, e: number, t: number): Record<string, [number, number, number]> {
  const off: Record<string, [number, number, number]> = {};
  if (kind === "wave") {
    // right arm comes up, hand swings side to side
    const swing = Math.sin(t * 11.5);
    off.RightArm = [-0.95 * e, 0.2 * e, 0.55 * e];
    off.RightForeArm = [0.75 * e + swing * 0.28 * e, 0, 0];
    off.RightHand = [swing * 0.35 * e, 0, 0.2 * e];
    off.LeftArm = [0, 0, 0.04 * e];
  } else if (kind === "shrug") {
    off.LeftArm = [-0.12 * e, 0, -0.22 * e];
    off.RightArm = [-0.12 * e, 0, 0.22 * e];
    off.LeftForeArm = [0.95 * e, 0, 0];
    off.RightForeArm = [0.95 * e, 0, 0];
    off.LeftHand = [0, 0, 0.35 * e];
    off.RightHand = [0, 0, -0.35 * e];
    off.LeftShoulder = [0, 0, 0.06 * e];
    off.RightShoulder = [0, 0, -0.06 * e];
  } else if (kind === "chin") {
    off.RightArm = [-0.42 * e, 0.1 * e, 0.28 * e];
    off.RightForeArm = [1.1 * e, 0, -0.4 * e];
    off.RightHand = [0.25 * e, 0, 0];
    off.LeftArm = [-0.1 * e, 0, -0.06 * e];
    off.LeftForeArm = [0.35 * e, 0, 0];
  } else if (kind === "hairToss") {
    off.LeftArm = [-0.2 * e, 0, -0.3 * e];
    off.RightArm = [-0.2 * e, 0, 0.3 * e];
    off.LeftForeArm = [0.45 * e, 0, 0];
    off.RightForeArm = [0.45 * e, 0, 0];
  } else if (kind === "eyeRoll") {
    off.LeftShoulder = [0, 0, 0.03 * e];
    off.RightShoulder = [0, 0, -0.03 * e];
  }
  return off;
}

/** Folded arms while she has turned away; a small extra tuck on each peek. */
function awayBones(e: number, peek: number, t: number): Record<string, [number, number, number]> {
  const off: Record<string, [number, number, number]> = {};
  if (e <= 0.0005) return off;
  const breathe = Math.sin(t * 1.5) * 0.015 * e;
  // right forearm lays over the left; left hand tucks under the right elbow
  off.RightArm = [-0.36 * e - 0.03 * peek * e, -0.2 * e, 0.08 * e + breathe];
  off.RightForeArm = [1.5 * e + 0.05 * peek * e, 0, -0.95 * e];
  off.RightHand = [0.12 * e, 0, -0.35 * e];
  off.LeftArm = [-0.24 * e, 0.22 * e, -0.1 * e - breathe];
  off.LeftForeArm = [1.36 * e, 0, 0.98 * e];
  off.LeftHand = [0.1 * e, 0, 0.3 * e];
  off.LeftShoulder = [0.02 * e, 0, 0.03 * e];
  off.RightShoulder = [0.02 * e, 0, -0.03 * e];
  return off;
}

const MICRO_WEIGHTS: Record<MicroExpression, Weights> = {
  wry: { mouthSmileLeft: 0.32, browOuterUpLeft: 0.2, mouthPressRight: 0.16 },
  amused: { mouthSmileLeft: 0.28, mouthSmileRight: 0.28, cheekSquintLeft: 0.22, cheekSquintRight: 0.22, eyeSquintLeft: 0.12, eyeSquintRight: 0.12 },
  annoyed: { browDownLeft: 0.28, browDownRight: 0.28, mouthPressLeft: 0.22, mouthPressRight: 0.22, eyeSquintLeft: 0.14, eyeSquintRight: 0.14, mouthFrownRight: 0.12 },
  curious: { browOuterUpLeft: 0.34, browInnerUp: 0.16, mouthSmileLeft: 0.12, eyeWideLeft: 0.1, eyeWideRight: 0.1 },
  smug: { mouthSmileLeft: 0.42, browOuterUpLeft: 0.28, cheekSquintLeft: 0.24, eyeSquintRight: 0.14, mouthPressRight: 0.1 },
};

type CreepEventKind =
  | "tilt"
  | "peek"
  | "smirk"
  | "grin"
  | "doubleBlink"
  | "lean"
  | "behind"
  | "sideEye"
  | "unblink"
  | "glitch";

const CREEP_EVENTS: { kind: CreepEventKind; min: number; max: number; weight: number }[] = [
  { kind: "tilt", min: 1.7, max: 2.7, weight: 2.0 },
  { kind: "peek", min: 1.9, max: 2.8, weight: 1.3 },
  { kind: "smirk", min: 1.5, max: 2.5, weight: 1.9 },
  { kind: "grin", min: 1.6, max: 2.4, weight: 1.5 },
  { kind: "lean", min: 1.7, max: 2.5, weight: 1.2 },
  { kind: "behind", min: 2.4, max: 3.4, weight: 1.5 },
  { kind: "sideEye", min: 1.6, max: 2.4, weight: 1.6 },
  { kind: "unblink", min: 2.2, max: 3.0, weight: 1.2 },
  { kind: "glitch", min: 0.45, max: 0.65, weight: 1.0 },
  { kind: "doubleBlink", min: 0.5, max: 0.5, weight: 0.9 },
];

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const smooth = (v: number) => {
  const k = clamp(v);
  return k * k * (3 - 2 * k);
};
const drift = (t: number, seed: number) => Math.sin(t + seed * 1.7) * 0.55 + Math.sin(t * 0.43 + seed * 3.1) * 0.45;

/** Drives the avatar's blendshapes and head bones: expressions, lip-sync, gaze, and idle presence. */
export class FaceAnimator {
  private morphs = new Map<string, { mesh: THREE.Mesh; index: number }[]>();
  private bones: Record<string, { bone: THREE.Object3D; rest: THREE.Euler }> = {};
  private hasEyeLook = false;
  private current: Weights = {};
  private time = 0;
  private status: Status = "idle";
  private statusSince = 0;

  private gaze = new THREE.Vector2();
  private thought = new THREE.Vector2();
  private nextSaccade = 0;
  private head = new THREE.Vector3();

  private nextBlink = 1.3;
  private blinkAt = -10;
  private blinkDur = 0.17;

  private energy = 0;
  private emphasis = 0;
  private prevJaw = 0;
  private nextBrow = 0;
  private browUntil = -1;
  private browStrength = 0;

  private creep = 0;
  private typingBlend = 0;
  private nextCreepEvent = 0;
  private lastCreepEvent: CreepEventKind | null = null;
  private creepEvent: { kind: CreepEventKind; start: number; until: number; sign: number } | null = null;

  private gesture: { kind: GestureKind; start: number; dur: number } | null = null;
  private lastGestureSeq = 0;
  private micro: { kind: MicroExpression; start: number; until: number } | null = null;
  private lastMicroSeq = 0;
  private quietSince = 0;

  // turning away when ignored: body/head turn, folded arms, and the occasional glance back
  private hide = 0;
  private hideHead = 0;
  private hideSide = 1;
  private hideDepth = 1;
  private wasHiding = false;
  private hidePeek: { start: number; dur: number } | null = null;
  private nextHidePeek = 0;

  constructor(model: THREE.Object3D) {
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        const dict = mesh.morphTargetDictionary;
        if (dict && mesh.morphTargetInfluences) {
          for (const [name, index] of Object.entries(dict)) {
            let refs = this.morphs.get(name);
            if (!refs) this.morphs.set(name, (refs = []));
            refs.push({ mesh, index });
          }
        }
      }
      if ((o as THREE.Bone).isBone) {
        this.bones[o.name] = { bone: o, rest: o.rotation.clone() };
      }
    });

    this.hasEyeLook =
      this.morphs.has("eyeLookUpLeft") && this.morphs.has("eyeLookDownLeft") &&
      this.morphs.has("eyeLookInLeft") && this.morphs.has("eyeLookOutLeft");

    // Relax the A-pose arms into a natural resting position; that becomes the new rest pose
    // so the body animation below can layer small sways on top of it.
    for (const name of ["LeftArm", "RightArm"]) {
      const b = this.bones[name];
      if (b && Math.abs(b.rest.z) < 0.35) {
        b.rest.x += 1.25;
        b.bone.rotation.x += 1.25;
      }
    }
  }

  /** Smoothed loudness of the current utterance, 0..1. Used for scene lighting and camera. */
  get speechEnergy() {
    return this.energy;
  }

  /** How deep into the idle "watching you work" state it is, 0..1. */
  get creepLevel() {
    return this.creep;
  }

  /** How far she has physically turned/stepped away while ignored, 0..1. */
  get awayAmount() {
    return smooth(this.hide) * this.hideDepth;
  }

  /** Which way she turned: +1 viewer's right, -1 viewer's left. */
  get awayDirection() {
    return this.hideSide;
  }

  private add(target: Weights, name: string, v: number) {
    if (v <= 0.0005) return;
    target[name] = Math.min(1, (target[name] ?? 0) + v);
  }

  private rotate(name: string, x: number, y: number, z: number) {
    const b = this.bones[name];
    if (!b) return;
    b.bone.rotation.set(b.rest.x + x, b.rest.y + y, b.rest.z + z);
  }

  private startCreepEvent(t: number) {
    const pool = CREEP_EVENTS.filter((e) => e.kind !== this.lastCreepEvent);
    const total = pool.reduce((a, e) => a + e.weight, 0);
    let r = Math.random() * total;
    let pick = pool[0];
    for (const e of pool) {
      r -= e.weight;
      if (r <= 0) {
        pick = e;
        break;
      }
    }
    const dur = rand(pick.min, pick.max);
    this.lastCreepEvent = pick.kind;
    this.creepEvent = { kind: pick.kind, start: t, until: t + dur, sign: Math.random() < 0.5 ? -1 : 1 };
    this.nextCreepEvent = t + dur + rand(1.7, 4.4);
    if (pick.kind === "doubleBlink") {
      this.blinkAt = t;
      this.blinkDur = 0.16;
      this.nextBlink = t + 0.26;
    } else if (pick.kind === "unblink") {
      // hold the stare: no blinking until well after the event ends
      this.nextBlink = Math.max(this.nextBlink, t + dur + rand(0.9, 2.2));
    }
  }

  update(dt: number, input: FaceFrame) {
    dt = Math.min(0.05, Math.max(0.001, dt));
    this.time += dt;
    const t = this.time;
    const { status, mouth, attention } = input;
    const reduced = attention.reducedMotion;

    // ---- queued gesture & micro-expression ----
    if (input.gesture && input.gesture.seq !== this.lastGestureSeq) {
      this.lastGestureSeq = input.gesture.seq;
      this.gesture = { kind: input.gesture.kind, start: t, dur: GESTURE_LENGTH[input.gesture.kind] };
    }
    if (this.gesture && t - this.gesture.start > this.gesture.dur) this.gesture = null;
    if (input.micro && input.micro.seq !== this.lastMicroSeq) {
      this.lastMicroSeq = input.micro.seq;
      this.micro = { kind: input.micro.kind, start: t, until: t + 6 };
    }
    if (this.micro && t > this.micro.until) this.micro = null;
    let gKind: GestureKind | null = null;
    let gEnv = 0;
    if (this.gesture) {
      const p = clamp((t - this.gesture.start) / this.gesture.dur);
      gKind = this.gesture.kind;
      gEnv = smooth(clamp(p / 0.16)) * (1 - smooth(clamp((p - 0.72) / 0.28)));
    }

    if (status !== this.status) {
      this.status = status;
      this.statusSince = t;
      if (status === "interrupted" || status === "error") this.nextBlink = t + 0.1;
      else if (status === "speaking") this.nextBrow = t + 0.2;
      else if (status === "idle") {
        this.creepEvent = null;
        this.lastCreepEvent = null;
        this.nextCreepEvent = t + rand(2.6, 4.6);
      }
    }
    const since = t - this.statusSince;
    const speaking = status === "speaking";

    // ---- idle creep: the longer nothing happens, the more it watches you ----
    const watch = status === "idle" && since > 2.2 ? smooth((since - 2.2) / 2.6) : 0;
    this.creep = ease(this.creep, reduced ? 0 : watch, watch > this.creep ? 1.3 : 5, dt);
    const creep = this.creep;
    this.typingBlend = ease(this.typingBlend, attention.typing ? 1 : 0, 7, dt);
    const typing = this.typingBlend;

    // ---- turning away when ignored: she physically turns off, folds her arms and peeks back ----
    const wantHide =
      !!input.peekHide && !reduced && status === "idle" && since > 3.4 && attention.idleFor > 8 && !attention.active && creep > 0.3;
    if (wantHide && !this.wasHiding && this.hide < 0.05) {
      this.hideSide = Math.random() < 0.5 ? -1 : 1;
      this.hideDepth = rand(0.9, 1.08);
      this.nextHidePeek = t + rand(2.8, 5.6);
    }
    this.wasHiding = wantHide;
    // head leads on the way out and snaps back first; torso and arms follow slower
    this.hide = ease(this.hide, wantHide ? 1 : 0, wantHide ? 0.9 : 2.5, dt);
    this.hideHead = ease(this.hideHead, wantHide ? 1 : 0, wantHide ? 1.5 : 4.6, dt);
    if (this.hide < 0.02) {
      this.hide = 0;
      this.hidePeek = null;
    }
    if (this.hideHead < 0.02) this.hideHead = 0;

    if (this.hideHead > 0.8 && this.hide > 0.8) {
      if (!this.hidePeek && t > this.nextHidePeek) this.hidePeek = { start: t, dur: rand(1.5, 2.4) };
    } else if (this.hidePeek && this.hide < 0.55) {
      this.hidePeek = null;
    }
    if (this.hidePeek && t > this.hidePeek.start + this.hidePeek.dur) {
      this.hidePeek = null;
      this.nextHidePeek = t + rand(3.6, 9.0);
    }
    let hidePeek = 0;
    if (this.hidePeek) {
      const p = clamp((t - this.hidePeek.start) / this.hidePeek.dur);
      hidePeek = smooth(clamp(p / 0.24)) * (1 - smooth(clamp((p - 0.66) / 0.34)));
    }
    const turnBody = smooth(this.hide) * this.hideDepth;
    const turnHead = smooth(this.hideHead) * this.hideDepth;
    const turnAway = smooth(this.hideHead);

    if (creep > 0.55 && status === "idle" && this.hide < 0.3) {
      if (!this.creepEvent && t > this.nextCreepEvent) this.startCreepEvent(t);
    } else if (this.creepEvent && (status !== "idle" || this.hide >= 0.3)) {
      this.creepEvent = null;
    }
    if (this.creepEvent && t >= this.creepEvent.until) {
      this.creepEvent = null;
      if (status === "idle") this.nextCreepEvent = t + rand(1.7, 4.4);
    }

    let evKind: CreepEventKind | null = null;
    let evEnv = 0;
    let evSign = 1;
    if (this.creepEvent) {
      const { start, until, kind, sign } = this.creepEvent;
      const p = clamp((t - start) / (until - start));
      evKind = kind;
      evEnv = Math.sin(Math.PI * p);
      evSign = sign;
    }

    // ---- speech dynamics ----
    const jaw = speaking && mouth.weight > 0.05 ? mouth.jaw : 0;
    this.energy = ease(this.energy, speaking ? jaw : 0, speaking ? 10 : 5, dt);
    this.emphasis = ease(this.emphasis, speaking ? jaw : 0, 15, dt);
    const energy = this.energy;
    const emphasis = this.emphasis;

    if (speaking) {
      if (t > this.nextBrow) {
        this.browUntil = t + rand(0.35, 0.8);
        this.browStrength = rand(0.16, 0.32);
        this.nextBrow = t + rand(1.2, 3.4);
      }
      // a fresh stressed syllable lifts the brows briefly
      if (jaw > 0.42 && this.prevJaw < 0.1 && t > this.browUntil + 0.12) {
        this.browUntil = t + 0.4;
        this.browStrength = Math.max(this.browStrength * 0.6, 0.18 + energy * 0.2);
      }
      // the mouth closing between phrases gets a blink, like a real speaker
      if (jaw < 0.04 && this.prevJaw > 0.14 && t > this.blinkAt + this.blinkDur + 0.3 && t > this.nextBlink - 0.6 && evKind !== "doubleBlink") {
        this.blinkAt = t + 0.07;
        this.blinkDur = 0.16;
        this.nextBlink = t + rand(2.0, 4.4);
      }
    }
    this.prevJaw = jaw;

    // ---- blink schedule ----
    if (t > this.nextBlink) {
      this.blinkAt = t;
      if (creep > 0.5) {
        // long, deliberate stare-blinking
        this.blinkDur = 0.27;
        this.nextBlink = t + rand(5.5, 10.5);
      } else if (speaking) {
        this.blinkDur = 0.15;
        this.nextBlink = t + rand(2.0, 4.8);
      } else if (status === "thinking") {
        this.blinkDur = 0.16;
        this.nextBlink = t + rand(1.8, 4.0);
      } else {
        this.blinkDur = 0.17;
        this.nextBlink = t + rand(2.4, 5.4);
        if (Math.random() < 0.14) this.nextBlink = t + 0.24;
      }
    }
    let blink = 0;
    const bp = (t - this.blinkAt) / this.blinkDur;
    if (bp >= 0 && bp < 1) blink = bp < 0.3 ? bp / 0.3 : 1 - (bp - 0.3) / 0.7;
    let blinkLeft = blink;
    let blinkRight = blink;
    if (evKind === "unblink") {
      blinkLeft = 0;
      blinkRight = 0;
    } else if (evKind === "glitch") {
      // one eyelid twitches shut while the other stays open
      blinkRight = Math.min(1, blinkRight + evEnv * 0.9);
    }

    // ---- where the eyes look ----
    const pointerOn = attention.present && !reduced;
    const px = pointerOn ? attention.x : 0;
    const py = pointerOn ? attention.y : 0;

    if (t > this.nextSaccade) {
      if (status === "thinking") {
        this.thought.set(rand(0.14, 0.3) * (Math.random() < 0.35 ? -1 : 1), rand(0.08, 0.18));
        this.nextSaccade = t + rand(0.7, 1.5);
      } else {
        const s = creep > 0.5 ? 0.012 : 0.028; // the stare stills the micro-saccades
        this.thought.set(rand(-s, s), rand(-s * 0.7, s * 0.7));
        this.nextSaccade = t + rand(0.5, creep > 0.5 ? 2.2 : 1.6);
      }
    }

    let follow = 0.2;
    if (status === "idle") follow = 0.7 + 0.3 * creep;
    else if (status === "speaking") follow = 0.68;
    else if (status === "listening") follow = 0.45;
    else if (status === "thinking") follow = 0.12;
    else follow = 0;

    let gx: number;
    let gy: number;
    if (status === "thinking") {
      gx = this.thought.x + px * follow;
      gy = this.thought.y + py * follow;
    } else {
      gx = px * follow + this.thought.x;
      gy = py * follow + this.thought.y;
    }

    if (status === "idle") {
      // While you type she glances down at the input, then her eyes crawl back up to you.
      gx -= 0.22 * typing * creep;
      gy -= 0.5 * typing * creep;
      // A still cursor stops being interesting: she loses it and just stares at the viewer.
      const stare = smooth((attention.idleFor - 1.3) / 2.2) * creep;
      gx *= 1 - stare;
      gy *= 1 - stare;
      // tiny ocular tremor that never quite settles
      gx += (Math.sin(t * 41) * 0.006 + Math.sin(t * 17.3 + 1) * 0.004) * creep;
      gy += (Math.cos(t * 37) * 0.005 + Math.sin(t * 13.1 + 2) * 0.003) * creep;
    }

    // creep events that hijack the gaze
    let misalign = 0;
    if (evKind === "peek") {
      // dead-center onto the viewer
      gx *= 1 - evEnv;
      gy *= 1 - evEnv;
    } else if (evKind === "behind") {
      // she looks at something just past your shoulder
      gx = gx * (1 - evEnv) + 0.68 * evSign * evEnv;
      gy = gy * (1 - evEnv) + 0.16 * evEnv;
    } else if (evKind === "sideEye") {
      // head keeps facing you while the eyes slide hard to one side
      gx = gx * (1 - evEnv) + 0.88 * evSign * evEnv;
      gy = gy * (1 - evEnv) + 0.06 * evEnv;
    } else if (evKind === "glitch") {
      // the two eyes stop agreeing for a moment
      misalign = evEnv * evSign * 0.22;
    }
    // gesture overrides on top of everything
    if (gKind === "eyeRoll") {
      gx += 0.35 * gEnv;
      gy += 0.85 * gEnv;
    } else if (gKind === "chin") {
      gy += 0.22 * gEnv;
      gx += 0.12 * gEnv;
    }
    // Turned away she stops tracking you and looks off with her body; a peek slides her eyes back to you.
    if (turnAway > 0.001) {
      const awayX = this.hideSide * 0.32;
      const awayY = -0.2;
      const backX = -this.hideSide * 0.94;
      const backY = -0.02;
      gx = gx * (1 - turnAway) + (awayX + (backX - awayX) * hidePeek) * turnAway;
      gy = gy * (1 - turnAway) + (awayY + (backY - awayY) * hidePeek) * turnAway;
    }
    gx = clamp(gx, -1, 1);
    gy = clamp(gy, -1, 1);
    const gazeRate =
      hidePeek > 0.02
        ? 26
        : turnAway > 0.5
          ? 8
          : evKind === "peek" || evKind === "sideEye" || evKind === "behind" || status === "thinking" || status === "interrupted" || status === "error"
            ? 22
            : creep > 0.5
              ? 19
              : 17;
    this.gaze.x = ease(this.gaze.x, gx, gazeRate, dt);
    this.gaze.y = ease(this.gaze.y, gy, gazeRate, dt);
    const gaze = this.gaze;

    // ---- blendshape targets ----
    const target: Weights = {};
    const add = (name: string, v: number) => this.add(target, name, v);

    // eyes
    const eyeMag = Math.hypot(gaze.x, gaze.y);
    const eyeGain = (eyeMag > 1 ? 1 / eyeMag : 1) * 0.82;
    const ex = gaze.x * eyeGain;
    const ey = gaze.y * eyeGain;
    if (this.hasEyeLook) {
      const exL = clamp(ex + misalign, -1, 1);
      const exR = clamp(ex - misalign, -1, 1);
      if (exL > 0) add("eyeLookOutLeft", exL);
      else if (exL < 0) add("eyeLookInLeft", -exL);
      if (exR > 0) add("eyeLookInRight", exR);
      else if (exR < 0) add("eyeLookOutRight", -exR);
      if (ey > 0) {
        add("eyeLookUpLeft", ey);
        add("eyeLookUpRight", ey);
      } else if (ey < 0) {
        add("eyeLookDownLeft", -ey);
        add("eyeLookDownRight", -ey);
      }
    }
    // expression reads the gaze: brows lift when looking up, lids drop when looking down
    add("browOuterUpLeft", Math.max(0, gaze.y) * 0.17);
    add("browOuterUpRight", Math.max(0, gaze.y) * 0.17);
    add("eyeSquintLeft", Math.max(0, -gaze.y) * 0.11);
    add("eyeSquintRight", Math.max(0, -gaze.y) * 0.11);

    add("eyeBlinkLeft", blinkLeft);
    add("eyeBlinkRight", blinkRight);

    if (speaking) {
      for (const [k, v] of Object.entries(MOODS[input.mood])) add(k, v);
      const brow = (t < this.browUntil ? this.browStrength : 0) + energy * 0.09;
      add("browInnerUp", brow * 0.9);
      add("browOuterUpLeft", brow);
      add("browOuterUpRight", brow);
      add("eyeWideLeft", 0.03 + energy * 0.07);
      add("eyeWideRight", 0.03 + energy * 0.07);
      add("cheekSquintLeft", energy * 0.1);
      add("cheekSquintRight", energy * 0.1);
    } else if (status === "listening") {
      add("browInnerUp", 0.16 + input.mic * 0.1);
      add("browOuterUpLeft", 0.08);
      add("browOuterUpRight", 0.08);
      add("eyeWideLeft", 0.05);
      add("eyeWideRight", 0.05);
      add("mouthSmileLeft", 0.1);
      add("mouthSmileRight", 0.1);
    } else if (status === "interrupted") {
      add("browInnerUp", 0.4);
      add("browOuterUpLeft", 0.45);
      add("browOuterUpRight", 0.45);
      add("eyeWideLeft", 0.35);
      add("eyeWideRight", 0.35);
      add("mouthSmileLeft", 0.16);
      add("mouthSmileRight", 0.16);
    } else if (status === "error") {
      add("browInnerUp", 0.45);
      add("browDownLeft", 0.12);
      add("browDownRight", 0.12);
      add("mouthFrownLeft", 0.22);
      add("mouthFrownRight", 0.22);
    } else if (status === "thinking") {
      add("browDownLeft", 0.18);
      add("browOuterUpRight", 0.32);
      add("mouthPressLeft", 0.14);
      add("mouthPressRight", 0.14);
      add("eyeSquintLeft", 0.06);
      add("eyeSquintRight", 0.06);
    } else {
      // idle
      for (const [k, v] of Object.entries(MOODS[input.mood])) add(k, v);

      // watching-you-work uncanny layer
      add("eyeWideLeft", 0.22 * creep);
      add("eyeWideRight", 0.22 * creep);
      const amused = creep * (0.05 + typing * 0.2);
      add("mouthSmileLeft", amused);
      add("mouthSmileRight", amused);
      add("cheekSquintLeft", typing * creep * 0.1);
      add("cheekSquintRight", typing * creep * 0.1);
      add("browInnerUp", creep * 0.05);
      add("browOuterUpLeft", typing * (0.04 + 0.1 * creep));
      add("browOuterUpRight", typing * (0.04 + 0.1 * creep));
      add("mouthPressLeft", typing * creep * 0.05);
      add("mouthPressRight", typing * creep * 0.05);

      if (evKind && evEnv > 0) {
        const e = evEnv;
        if (evKind === "tilt") {
          add(evSign > 0 ? "browOuterUpRight" : "browOuterUpLeft", 0.42 * e);
          add("browInnerUp", 0.1 * e);
          add("eyeWideLeft", 0.2 * e);
          add("eyeWideRight", 0.2 * e);
          add("mouthSmileLeft", 0.08 * e);
          add("mouthSmileRight", 0.08 * e);
        } else if (evKind === "peek") {
          add("eyeWideLeft", 0.42 * e);
          add("eyeWideRight", 0.42 * e);
          add("browInnerUp", 0.28 * e);
          add("browOuterUpLeft", 0.26 * e);
          add("browOuterUpRight", 0.3 * e);
        } else if (evKind === "smirk") {
          const side = evSign > 0 ? "Right" : "Left";
          const other = evSign > 0 ? "Left" : "Right";
          add(`mouthSmile${side}`, 0.42 * e);
          add(`mouthDimple${side}`, 0.3 * e);
          add(`cheekSquint${side}`, 0.24 * e);
          add(`browOuterUp${side}`, 0.3 * e);
          add(`mouthPress${other}`, 0.1 * e);
        } else if (evKind === "lean") {
          add("eyeSquintLeft", 0.22 * e);
          add("eyeSquintRight", 0.22 * e);
          add("browDownLeft", 0.2 * e);
          add("browDownRight", 0.2 * e);
          add("mouthPressLeft", 0.16 * e);
          add("mouthPressRight", 0.16 * e);
          add("eyeWideLeft", 0.12 * e);
          add("eyeWideRight", 0.12 * e);
        } else if (evKind === "grin") {
          // a full, sudden, toothy smile that doesn't quite reach calm
          add("mouthSmileLeft", 0.58 * e);
          add("mouthSmileRight", 0.58 * e);
          add("cheekSquintLeft", 0.42 * e);
          add("cheekSquintRight", 0.42 * e);
          add("eyeSquintLeft", 0.26 * e);
          add("eyeSquintRight", 0.26 * e);
          add("mouthDimpleLeft", 0.22 * e);
          add("mouthDimpleRight", 0.22 * e);
          add("browOuterUpLeft", 0.18 * e);
          add("browOuterUpRight", 0.18 * e);
        } else if (evKind === "behind") {
          // eyes slide off you to something over your shoulder; brows knit
          add("browInnerUp", 0.2 * e);
          add("browDownLeft", 0.1 * e);
          add("browDownRight", 0.1 * e);
          add("eyeWideLeft", 0.16 * e);
          add("eyeWideRight", 0.16 * e);
          add("mouthPressLeft", 0.14 * e);
          add("mouthPressRight", 0.14 * e);
        } else if (evKind === "sideEye") {
          // one brow lifts, one side of the face squints, eyes slide sideways
          const side = evSign > 0 ? "Right" : "Left";
          const other = evSign > 0 ? "Left" : "Right";
          add(`browOuterUp${side}`, 0.38 * e);
          add(`browDown${other}`, 0.12 * e);
          add("eyeSquintLeft", 0.15 * e);
          add("eyeSquintRight", 0.15 * e);
          add(`mouthSmile${side}`, 0.16 * e);
          add(`mouthPress${other}`, 0.1 * e);
        } else if (evKind === "unblink") {
          // wide, dry stare with no blinking
          add("eyeWideLeft", 0.36 * e);
          add("eyeWideRight", 0.36 * e);
          add("browInnerUp", 0.12 * e);
          add("mouthPressLeft", 0.1 * e);
          add("mouthPressRight", 0.1 * e);
        } else if (evKind === "glitch") {
          add("browOuterUpLeft", 0.18 * e);
          add("mouthPressRight", 0.08 * e);
        }
      }

      // turned away: lids settle; peeking back: brows lift and the eyes widen at you
      if (turnAway > 0.02) {
        const settled = turnAway * (1 - hidePeek);
        add("eyeSquintLeft", 0.07 * settled);
        add("eyeSquintRight", 0.07 * settled);
        add("mouthPressLeft", 0.05 * settled);
        if (hidePeek > 0.02) {
          add("browOuterUpLeft", 0.3 * hidePeek);
          add("browOuterUpRight", 0.3 * hidePeek);
          add("browInnerUp", 0.12 * hidePeek);
          add("eyeWideLeft", 0.14 * hidePeek);
          add("eyeWideRight", 0.14 * hidePeek);
          add("mouthSmileLeft", 0.18 * hidePeek);
          add("mouthSmileRight", 0.1 * hidePeek);
          add("cheekSquintLeft", 0.12 * hidePeek);
        }
      }
    }

    // micro-expression: a small accent that lingers after the words
    if (this.micro) {
      const m = this.micro;
      const p = clamp((t - m.start) / (m.until - m.start));
      const env = smooth(clamp((t - m.start) / 0.5)) * (1 - smooth(clamp((p - 0.74) / 0.26)));
      for (const [k, v] of Object.entries(MICRO_WEIGHTS[m.kind])) add(k, v * env);
    }
    // gesture facial accents
    if (gKind === "eyeRoll") {
      add("eyeSquintLeft", 0.2 * gEnv);
      add("eyeSquintRight", 0.2 * gEnv);
      add("mouthSmileLeft", 0.12 * gEnv);
    } else if (gKind === "shrug") {
      add("browOuterUpLeft", 0.26 * gEnv);
      add("browOuterUpRight", 0.26 * gEnv);
      add("mouthPressLeft", 0.16 * gEnv);
      add("mouthPressRight", 0.16 * gEnv);
    } else if (gKind === "wave") {
      add("mouthSmileLeft", 0.32 * gEnv);
      add("mouthSmileRight", 0.32 * gEnv);
      add("browOuterUpLeft", 0.22 * gEnv);
      add("browOuterUpRight", 0.22 * gEnv);
    } else if (gKind === "chin") {
      add("browDownLeft", 0.18 * gEnv);
      add("browDownRight", 0.18 * gEnv);
      add("mouthPressLeft", 0.14 * gEnv);
    } else if (gKind === "hairToss") {
      add("browOuterUpLeft", 0.24 * gEnv);
      add("browOuterUpRight", 0.24 * gEnv);
      add("mouthSmileLeft", 0.26 * gEnv);
      add("mouthSmileRight", 0.26 * gEnv);
    }

    // mouth shapes: full weight, with a jaw drop for the open vowels
    if (speaking && mouth.weight > 0.01 && mouth.viseme !== "sil") {
      add(`viseme_${mouth.viseme}`, mouth.weight);
      add("jawOpen", mouth.jaw * 0.26);
    }

    // ---- easing: snap on speech, glide on expression ----
    const rateFor = (name: string, rising: boolean) => {
      if (name.startsWith("viseme_")) return rising ? 60 : 30;
      if (name === "jawOpen") return rising ? 58 : 30;
      if (name.startsWith("eyeLook")) return 30;
      if (name.startsWith("eyeBlink")) return 42;
      if (name.startsWith("brow")) return 13;
      if (name.startsWith("mouth") || name.startsWith("cheek")) return 10;
      return 9;
    };
    for (const name of Object.keys(target)) {
      const cur = this.current[name] ?? 0;
      this.current[name] = ease(cur, target[name], rateFor(name, target[name] > cur), dt);
    }
    for (const name of Object.keys(this.current)) {
      if (name in target) continue;
      this.current[name] = ease(this.current[name], 0, rateFor(name, false), dt);
      if (this.current[name] < 0.0004) delete this.current[name];
    }

    for (const [name, refs] of this.morphs) {
      const v = this.current[name] ?? 0;
      for (const { mesh, index } of refs) mesh.morphTargetInfluences![index] = v;
    }

    // ---- head & body ----
    let pitch = drift(t * 0.5, 1) * 0.022;
    let yaw = drift(t * 0.45, 4) * 0.035;
    let roll = drift(t * 0.4, 9) * 0.015;

    const headFollow =
      status === "idle"
        ? 0.1 + 0.22 * creep
        : status === "speaking"
          ? 0.085
          : status === "listening"
            ? 0.065
            : status === "thinking"
              ? 0.025
              : 0.03;
    yaw += gaze.x * headFollow;
    pitch += -gaze.y * headFollow * 0.55;
    roll += -gaze.x * headFollow * 0.35;

    if (speaking) {
      // brows/head ride the loudness of the voice
      pitch += emphasis * 0.15 - 0.012 + drift(t * 1.9, 2) * 0.022;
      yaw += drift(t * 1.25, 7) * 0.05 * (0.5 + energy * 0.5);
      roll += drift(t * 0.9, 12) * 0.03 + Math.sin(t * 0.7 + 1.3) * Math.sin(t * 0.31 + 0.4) * 0.035;
    } else if (status === "listening") {
      pitch += 0.02 + Math.max(0, Math.sin(t * 5.2)) * input.mic * 0.05;
      roll += 0.06;
      yaw += drift(t * 0.6, 3) * 0.02;
    } else if (status === "thinking") {
      pitch -= 0.05 + drift(t * 0.35, 5) * 0.015;
      roll += 0.05 + drift(t * 0.3, 8) * 0.015;
      yaw += drift(t * 0.3, 2) * 0.03;
    } else if (status === "interrupted") {
      pitch -= 0.045;
      roll -= 0.035;
    } else if (status === "error") {
      pitch += 0.04;
      roll += 0.03;
    } else {
      yaw += drift(t * 0.33, 11) * 0.02;
      roll += drift(t * 0.27, 6) * 0.012;
      pitch += 0.012 + typing * creep * 0.015;
      // slow, predatory sway that creeps in the longer she watches
      roll += creep * Math.sin(t * 0.33) * 0.045;
      yaw += creep * Math.sin(t * 0.21 + 1.2) * 0.03;
      pitch += creep * (0.02 + Math.sin(t * 0.27 + 0.5) * 0.018);
      if (evKind === "tilt") {
        roll += evSign * 0.32 * evEnv;
        yaw += evSign * 0.06 * evEnv;
      } else if (evKind === "peek") {
        yaw *= 1 - 0.6 * evEnv;
        roll += -evSign * 0.07 * evEnv;
        pitch -= 0.02 * evEnv;
      } else if (evKind === "smirk") {
        roll += evSign * 0.09 * evEnv;
        yaw += evSign * 0.03 * evEnv;
      } else if (evKind === "lean") {
        pitch += 0.11 * evEnv;
        yaw *= 1 - 0.3 * evEnv;
      } else if (evKind === "grin") {
        roll += evSign * 0.065 * evEnv;
        yaw += evSign * 0.022 * evEnv;
      } else if (evKind === "behind") {
        yaw += evSign * 0.05 * evEnv;
        roll += evSign * 0.05 * evEnv;
        pitch -= 0.015 * evEnv;
      } else if (evKind === "sideEye") {
        // head stays on you; the eyes do the moving
        yaw *= 1 - 0.85 * evEnv;
        roll += -evSign * 0.025 * evEnv;
      } else if (evKind === "unblink") {
        pitch -= 0.03 * evEnv;
        roll += evSign * 0.035 * evEnv;
      } else if (evKind === "glitch") {
        roll += evSign * 0.028 * evEnv;
        yaw += evSign * 0.012 * evEnv;
      }
    }

    // gesture accents on the head, layered over mood and creep
    if (gKind === "eyeRoll") {
      pitch -= 0.07 * gEnv;
      roll += 0.05 * gEnv;
    } else if (gKind === "shrug") {
      roll += 0.04 * gEnv;
      pitch += 0.015 * gEnv;
    } else if (gKind === "wave") {
      roll += 0.05 * gEnv;
      yaw += 0.03 * gEnv;
    } else if (gKind === "chin") {
      roll += 0.06 * gEnv;
      pitch += 0.03 * gEnv;
    } else if (gKind === "hairToss") {
      roll += Math.sin(t * 5.6) * 0.11 * gEnv;
      pitch -= 0.035 * gEnv;
    }

    // In creep mode the head lags behind the eyes: eyes snap, head slowly follows.
    const headRate =
      status === "interrupted" || status === "error" ? 10 : status === "listening" ? 3.2 : speaking ? 4.6 : 2.8 - 1.0 * creep;
    this.head.x = ease(this.head.x, pitch, headRate, dt);
    this.head.y = ease(this.head.y, yaw, headRate, dt);
    this.head.z = ease(this.head.z, roll, headRate, dt);

    // Turn-away pose: the head swivels first, the torso unwinds after, and the arms fold once she's mostly turned.
    const S = this.hideSide;
    const bodyYaw = S * 0.66 * turnBody * (1 - 0.16 * hidePeek);
    const headRel = turnHead - 0.93 * hidePeek;
    const fold = smooth(clamp((turnBody - 0.28) / 0.72));
    const idleLook = Math.sin(t * 0.27 + 0.4) * 0.03 * turnHead;

    this.rotate(
      "Head",
      this.head.x * 0.62 + 0.05 * turnHead - 0.035 * hidePeek,
      this.head.y * 0.62 + S * (0.42 * headRel + idleLook),
      this.head.z * 0.62 + S * (0.07 * turnHead - 0.12 * hidePeek),
    );
    this.rotate(
      "Neck",
      this.head.x * 0.38 + 0.02 * turnHead - 0.015 * hidePeek,
      this.head.y * 0.38 + S * 0.24 * headRel,
      this.head.z * 0.38 + S * (0.03 * turnHead - 0.05 * hidePeek),
    );

    if (!this.hasEyeLook) {
      // fallback for avatars without eye-look blendshapes
      this.rotate("LeftEye", -gaze.y * 0.22, gaze.x * 0.22, 0);
      this.rotate("RightEye", -gaze.y * 0.22, gaze.x * 0.22, 0);
    }

    // ---- body language: breath, weight shift, shoulders, arm swing, finger fidget ----
    const listening = status === "listening";
    const breath = Math.sin(t * 1.5);
    // slow weight shift from hip to hip, with a second slower layer so it never looks looped
    const shift = Math.sin(t * 0.21) * 0.62 + Math.sin(t * 0.093 + 1.3) * 0.38;
    // torso turns a little toward the pointer, and with the voice while speaking
    const bodyTurn = gaze.x * 0.085 + (speaking ? Math.sin(t * 1.9) * 0.03 * energy : 0);
    const leanIn = (listening ? 1 : 0) * 0.03 + typing * creep * 0.035 - creep * 0.01;

    this.rotate("Hips", 0, 0, shift * 0.022 + creep * Math.sin(t * 0.3) * 0.008);
    // the torso turns in place from the waist up (legs stay planted) while she disengages
    this.rotate(
      "Spine",
      breath * 0.007 + leanIn * 0.4 - 0.02 * turnBody,
      bodyTurn * 0.3 + bodyYaw * 0.24,
      -shift * 0.014 - S * 0.012 * turnBody,
    );
    this.rotate(
      "Spine1",
      breath * 0.011 + leanIn * 0.6 - energy * 0.012 + creep * 0.008 - 0.03 * turnBody,
      bodyTurn * 0.42 + bodyYaw * 0.34,
      -shift * 0.026 + drift(t * 0.3, 3) * (0.006 + creep * 0.008) - S * 0.02 * turnBody,
    );
    this.rotate(
      "Spine2",
      breath * 0.008 + energy * 0.018 + (speaking ? Math.sin(t * 4.1) * 0.006 * energy : 0) - 0.02 * turnBody,
      bodyTurn * 0.38 + bodyYaw * 0.42,
      -shift * 0.018 + creep * Math.sin(t * 0.23 + 0.7) * 0.018 - S * 0.025 * turnBody,
    );

    // clavicles rise with each breath, lift on emphasis, and hitch up on a grin
    const lift =
      breath * 0.016 +
      energy * 0.03 +
      (speaking ? Math.sin(t * 2.3 + 0.6) * 0.012 * energy : 0) +
      (listening ? 0.012 : 0) +
      (evKind === "grin" ? evEnv * 0.03 : 0);
    // one shoulder up, the other down, slowly, while she stares
    const shrug = creep * Math.sin(t * 0.37 + 1.1) * 0.01;
    const gBones = gKind ? gestureBones(gKind, gEnv, t) : {};
    const gLS = gBones.LeftShoulder?.[2] ?? 0;
    const gRS = gBones.RightShoulder?.[2] ?? 0;
    const hBones = awayBones(fold, hidePeek, t);
    const hLS = hBones.LeftShoulder ?? [0, 0, 0];
    const hRS = hBones.RightShoulder ?? [0, 0, 0];
    this.rotate("LeftShoulder", lift + shrug + hLS[0], hLS[1], (lift + shrug) * 0.7 + gLS + hLS[2]);
    this.rotate("RightShoulder", lift - shrug + hRS[0], hRS[1], -(lift - shrug) * 0.7 + gRS + hRS[2]);

    // arms hang with a little pendulum sway; while speaking they open with the voice
    const sway = Math.sin(t * 0.8 + 0.3) * 0.012 + Math.sin(t * 0.43) * 0.008;
    const gestureL = speaking ? (0.025 + 0.075 * energy) * (0.5 + 0.5 * Math.sin(t * 2.5 + 0.4)) : 0;
    const gestureR = speaking ? (0.025 + 0.075 * energy) * (0.5 + 0.5 * Math.sin(t * 2.1 + 2.2)) : 0;
    const gLA = gBones.LeftArm ?? [0, 0, 0];
    const gRA = gBones.RightArm ?? [0, 0, 0];
    const gLF = gBones.LeftForeArm ?? [0, 0, 0];
    const gRF = gBones.RightForeArm ?? [0, 0, 0];
    const gLH = gBones.LeftHand ?? [0, 0, 0];
    const gRH = gBones.RightHand ?? [0, 0, 0];
    const hLA = hBones.LeftArm ?? [0, 0, 0];
    const hRA = hBones.RightArm ?? [0, 0, 0];
    const hLF = hBones.LeftForeArm ?? [0, 0, 0];
    const hRF = hBones.RightForeArm ?? [0, 0, 0];
    const hLH = hBones.LeftHand ?? [0, 0, 0];
    const hRH = hBones.RightHand ?? [0, 0, 0];
    this.rotate("LeftArm", sway - gestureL * 0.6 + gLA[0] + hLA[0], gLA[1] + hLA[1], -gestureL * 0.5 - shift * 0.01 + gLA[2] + hLA[2]);
    this.rotate("RightArm", -sway - gestureR * 0.6 + gRA[0] + hRA[0], gRA[1] + hRA[1], gestureR * 0.5 - shift * 0.01 + gRA[2] + hRA[2]);
    this.rotate("LeftForeArm", 0.02 + gestureL * 1.4 + sway * 0.6 + gLF[0] + hLF[0], gLF[1] + hLF[1], gLF[2] + hLF[2]);
    this.rotate("RightForeArm", 0.02 + gestureR * 1.4 - sway * 0.6 + gRF[0] + hRF[0], gRF[1] + hRF[1], gRF[2] + hRF[2]);
    this.rotate("LeftHand", gLH[0] + hLH[0], gLH[1] + hLH[1], gLH[2] + hLH[2]);
    this.rotate("RightHand", gRH[0] + hRH[0], gRH[1] + hRH[1], gRH[2] + hRH[2]);

    // fingers never quite hold still: slow idle curl, quicker twitches while she watches you
    const fidget = 1 + creep * 0.8 + energy * 0.5;
    for (const [i, finger] of ["Index", "Middle", "Ring", "Pinky"].entries()) {
      const phase = t * (0.9 + i * 0.17) + i * 1.3;
      const bend = (0.04 + 0.05 * Math.sin(phase) + 0.03 * Math.sin(phase * 2.3)) * fidget;
      for (const side of ["Left", "Right"]) {
        const s = side === "Left" ? 1 : -1; // mirrored rigs bend on opposite signs
        this.rotate(`${side}Hand${finger}1`, bend * s * 0.6, 0, bend * s * 0.5);
        this.rotate(`${side}Hand${finger}2`, bend * s, 0, 0);
      }
    }
    const thumb = (0.05 + 0.07 * Math.sin(t * 1.1 + 0.8) + creep * 0.06 * Math.sin(t * 2.7)) * fidget;
    this.rotate("LeftHandThumb1", thumb * 0.5, 0, thumb * 0.4);
    this.rotate("RightHandThumb1", -thumb * 0.5, 0, -thumb * 0.4);
  }
}
