import * as THREE from 'three'
import type { Breed, Persona } from '@/domain/breeds'
import { clamp, damp, type Vec3 } from '@/engine/math'
import type { FetchState } from '@/engine/motion/fetch'
import type { BodyPose, MotionState } from '@/engine/motion/locomotion'
import { setPose } from '@/engine/motion/poses'
import type { Routine } from '@/engine/motion/routine'
import type { BallState } from '@/engine/room/ball'
import { SHAKE_HZ, SHAKE_ROLL, SHAKE_TIME, TREMBLE_HZ, type BathPhase } from '@/engine/room/bath'
import type { Anatomy, ZoneId } from './anatomy'
import { sm } from './sdf'

export const LID_OPEN = -0.62,
  LID_SHUT = 0.55,
  LOW_LID = 0.44

/** Seconds a caress keeps counting after the last stroke. */
const PET_GRACE = 0.35
/** Seconds the pointer keeps the puppy's attention after it last moved. */
export const POINTER_ATTENTION = 1.6
const SCRATCH_AFTER = 0.7
const BLINK = 0.14
const YAWN = 1.8
/** Eating: head down over the bowl with a little bob, the jaw chewing 0 to CHEW at CHEW_HZ. */
const EAT_PITCH = 0.9
const EAT_BOB = { amp: 0.07, hz: 1.3 }
const CHEW = 0.12,
  CHEW_HZ = 3
/** In the puddle: the head dips at the mud with a quick sniffing nod. */
const MUD_PITCH = 0.75,
  MUD_NOD = { amp: 0.08, hz: 2.2 }
/**
 * Rolling in it: the body turns onto its side and wriggles towards its back and down again, the
 * legs kicking; radians of the turn, how far it wriggles on from there, and how often.
 */
const ROLL = { side: 1.45, wriggle: 0.75, hz: 1.4 }
/**
 * Digging in it: head down at the hole, the front paws scrape in turn, each reaching forward
 * lifted and pulling back along the ground; [upper, middle, paw] rotations at the reach and at the
 * pull, and strokes a second.
 */
export const DIG = {
  pitch: 0.95,
  reach: [-0.75, 0.95, 0.7],
  pull: [0.3, 0.05, -0.2],
  hz: 3,
} as const
/**
 * The more it likes its bath above half, the happier rubbing it makes it, up to BATH_JOY a second.
 * Below BATH_DISLIKE it puts its ears back and looks away, and below BATH_HATE it wriggles too
 * when the rubbing starts and trembles more wet. Its mood never drops for being bathed.
 */
const BATH_JOY = 0.08,
  BATH_DISLIKE = 0.4,
  BATH_HATE = 0.25
/** The wriggle of one who hates its bath: seconds, roll and beat. */
const WRIGGLE = 0.8,
  WRIGGLE_ROLL = 0.07,
  WRIGGLE_HZ = 4
/** How much more one who hates its bath trembles wet. */
const HATE_TREMBLE = 1.8
/**
 * Every puppy enjoys the brush, a cuddly one more: happiness a second at no cuddliness and on top
 * at full, and how far its head leans into the brush at full.
 */
const BRUSH_JOY = 0.03,
  BRUSH_FONDNESS = 0.09,
  BRUSH_LEAN = 0.25
/** One who does not puts its ears back and looks a radian away for a moment when the rubbing starts. */
const LOOK_AWAY = 0.9
/** Seconds the shake takes to build up and to die down. */
const SHAKE_EASE = 0.12
/** How fast a shake cut short settles. */
const SHAKE_SETTLE = 10
/** Wet through, it trembles this much; merely damp, up to DAMP, not at all. */
const TREMBLE = 0.02,
  DAMP = 0.3
/** Asking for food: the head tips to one side, then the other. */
const BEG_TILT = 0.24
/** Asleep: the head turns onto the front paws and the tail wraps round the body. */
export const SLEEP = {
  neck: [0.35, 0.25],
  head: [0.25, 0.3],
  tail: [1, 1, 0.75, 0.55],
  breath: 0.7,
} as const

/** The share of the body's pitch the neck and the head turn back, so the gaze stays level. */
export const NECK_LEVEL = 0.4,
  HEAD_LEVEL = 0.3

/** What behaviour needs to know about a puppy besides its state. */
export interface BehaviourRig {
  persona: Persona
  ear: 'floppy' | 'erect'
  /** Which side each ear is on (+1 left, −1 right), in the anatomy's order. */
  earSides: readonly number[]
  tail: 'flag' | 'curl'
  /** Point the head aims from, in the puppy's frame. */
  look: Vec3
}

export function behaviourRig(
  breed: Breed,
  persona: Persona,
  { look, ears }: Pick<Anatomy, 'look' | 'ears'>,
): BehaviourRig {
  return {
    persona,
    ear: breed.shape.ear,
    earSides: ears.map((e) => e.s),
    tail: breed.shape.tail,
    look: new THREE.Vector3(...look),
  }
}

interface Spring {
  x: number
  v: number
}

interface EarSpring {
  a: number
  v: number
  ta: number
  tv: number
}

export interface BehaviourState {
  yaw: Spring
  pitch: Spring
  roll: Spring
  happy: number
  wag: number
  breath: number
  blinkT: number
  blink: number
  bliss: number
  tilt: number
  tiltT: number
  perk: number
  sniffT: number
  scratch: number
  pant: number
  lean: number
  yawnT: number
  yawnEyes: number
  jaw: number
  /** Zone under the hand at the last stroke; times are in seconds. */
  zone: ZoneId | null
  petLast: number
  petStart: number
  petPoint: Vec3
  stroke: number
  /** Where the pointer last pointed, on a plane through the puppy's look point. */
  pointerLook: Vec3
  pointerAt: number
  idleT: number
  idle: Vec3
  idleCam: boolean
  ears: [EarSpring, EarSpring]
  lastYawV: number
  twitchT: number
  twitch: number
  twitchSide: number
  saccT: number
  sacc: { x: number; y: number }
  /** Rubbed in the bath last frame; seconds left looking away and wriggling; ears back, 0 to 1. */
  bathRubbed: boolean
  lookAwayT: number
  wriggleT: number
  earsBack: number
  /** The body's roll from shaking itself dry. */
  shakeRoll: number
  /** How far into digging the front legs are, 0 to 1. */
  dig: number
  /** Each front leg's dig stroke this frame, written in place rather than built. */
  digLegs: [Rot, Rot]
}

export function createBehaviourState(): BehaviourState {
  const ear = (): EarSpring => ({ a: 0, v: 0, ta: 0, tv: 0 })
  return {
    yaw: { x: 0, v: 0 },
    pitch: { x: 0, v: 0 },
    roll: { x: 0, v: 0 },
    happy: 0.25,
    wag: 0,
    breath: 0,
    blinkT: 2,
    blink: 0,
    bliss: 0,
    tilt: 0,
    tiltT: 0,
    perk: 0,
    sniffT: 0,
    scratch: 0,
    pant: 0,
    lean: 0,
    yawnT: 0,
    yawnEyes: 0,
    jaw: 0,
    zone: null,
    petLast: -1e9,
    petStart: 0,
    petPoint: new THREE.Vector3(),
    stroke: 0,
    pointerLook: new THREE.Vector3(),
    pointerAt: -1e9,
    idleT: 1.5,
    idle: new THREE.Vector3(),
    idleCam: true,
    ears: [ear(), ear()],
    lastYawV: 0,
    twitchT: 4,
    twitch: 0,
    twitchSide: 0,
    saccT: 0,
    // Stryker disable next-line ObjectLiteral: the first frame draws a glance, as its timer starts out
    sacc: { x: 0, y: 0 },
    bathRubbed: false,
    lookAwayT: 0,
    wriggleT: 0,
    earsBack: 0,
    shakeRoll: 0,
    dig: 0,
    // Stryker disable ArrayDeclaration: the first frame writes every stroke
    digLegs: [
      [0, 0, 0],
      [0, 0, 0],
    ],
    // Stryker restore ArrayDeclaration
  }
}

/** The back and the belly are one caress: moving between them keeps the scratch count. */
const caressGroup = (z: ZoneId | null) => (z === 'belly' ? 'back' : z)

/** The hand lands on the puppy. */
export function startPet(s: BehaviourState, zone: ZoneId, point: Vec3, now: number): void {
  s.petStart = now
  s.petLast = now
  s.zone = zone
  s.petPoint.copy(point)
}

/** A stroke of `px` screen pixels over `zone`; returns true when it earns a heart. */
export function movePet(
  s: BehaviourState,
  zone: ZoneId,
  point: Vec3,
  now: number,
  px: number,
): boolean {
  if (caressGroup(zone) !== caressGroup(s.zone)) s.petStart = now
  s.zone = zone
  s.petLast = now
  s.petPoint.copy(point)
  s.happy = Math.min(1, s.happy + px * 0.0009)
  s.stroke += px
  if (s.stroke <= 70) return false
  s.stroke = 0
  return true
}

export function endPet(s: BehaviourState): void {
  s.zone = null
}

export function yawn(s: BehaviourState): void {
  s.yawnT = YAWN
}

/** A tap the puppy cannot act on: it tilts its head, curious. */
export function puzzle(s: BehaviourState, random: () => number = Math.random): void {
  s.tilt = random() < 0.5 ? 0.38 : -0.38
  s.tiltT = 1.4
  s.perk = 1
}

export interface BehaviourInput {
  /** Seconds, on the same clock as startPet and movePet. */
  now: number
  /** The finger is down and stroking the puppy. */
  petting: boolean
  /** X of the stroke point in the head bone's frame: the puppy leans into the hand. */
  petHeadX: number
  motion: MotionState
  body: BodyPose
  fetch: FetchState
  ball: BallState
  camera: Vec3
  /** What its own routine has it doing: eating and asking for food move the head and jaw. */
  routine?: Routine
  /** Its bath, if any: the phase, seconds in it, and whether the finger is at work on it. */
  bath?: { phase: BathPhase; t: number; touched: boolean }
  /** How wet its coat is, 0 to 1: wet, it trembles. */
  wet?: number
  /** Being brushed: whether it feels a stroke now, and on which side, +1 its left. */
  brush?: { touched: boolean; side: number }
  random?: () => number
}

type Rot = [number, number, number]

/** Bone rotations (YXZ Euler) and offsets for one frame. */
export interface BehaviourPose {
  /** World point the head and eyes turn to. */
  target: Vec3
  zone: ZoneId | null
  neck: Rot
  head: Rot
  spine: Rot
  spineDy: number
  chestDy: number
  pelvis: Rot
  scratch: number
  tail: [Rot, Rot, Rot]
  ears: { base: Rot; tip: Rot }[]
  jaw: number
  tongue: number
  lid: number
  lowLid: number
  sacc: { x: number; y: number }
  /** Digging: how much its front legs dig, and each one's [upper, middle, paw] rotations. */
  dig: number
  digLegs: [Rot, Rot]
}

const spring = (s: Spring, target: number, k: number, c: number, dt: number) => {
  s.v += ((target - s.x) * k - s.v * c) * dt
  s.x += s.v * dt
}

const tmp = new THREE.Vector3()

type BathInput = NonNullable<BehaviourInput['bath']>
type Gaze = [yaw: number, pitch: number]

/** What this frame's input means for the puppy, worked out once. */
interface Frame {
  now: number
  dt: number
  t: number
  persona: Persona
  motion: MotionState
  task: FetchState['task']
  petting: boolean
  zone: ZoneId | null
  petHead: boolean
  asleep: boolean
  /** How asleep it is, 0 to 1, and how awake. */
  sw: number
  aw: number
  eating: boolean
  begging: boolean
  splashing: boolean
  greeting: boolean
  bath: BathInput | null
  dislikesBath: boolean
  hatesBath: boolean
  rubbed: boolean
  brushed: boolean
}

function readFrame(
  rig: BehaviourRig,
  s: BehaviourState,
  input: BehaviourInput,
  dt: number,
  t: number,
): Frame {
  const { now, motion } = input
  const persona = rig.persona
  const petting = input.petting && now - s.petLast < PET_GRACE
  const zone = petting ? s.zone : null
  const sw = motion.sleepW
  const bath = input.bath && input.bath.phase !== 'off' ? input.bath : null
  return {
    now,
    dt,
    t,
    persona,
    motion,
    task: input.fetch.task,
    petting,
    zone,
    petHead: zone === 'head' || zone === 'ears',
    asleep: motion.pose === 'sleep',
    sw,
    aw: 1 - sw,
    eating: input.routine === 'eating',
    begging: input.routine === 'begging',
    splashing: input.routine === 'splashing',
    greeting: input.routine === 'greeting' || input.routine === 'greeted',
    bath,
    dislikesBath: persona.bath < BATH_DISLIKE,
    hatesBath: persona.bath < BATH_HATE,
    rubbed: !!bath?.touched,
    brushed: !!input.brush?.touched,
  }
}

/** Being rubbed in a bath it dislikes makes it look away, and one it hates, wriggle. */
function reactToBath(s: BehaviourState, f: Frame): void {
  if (f.rubbed && !s.bathRubbed && f.dislikesBath) s.lookAwayT = LOOK_AWAY
  if (f.rubbed && !s.bathRubbed && f.hatesBath) s.wriggleT = WRIGGLE
  s.bathRubbed = f.rubbed
  s.lookAwayT = Math.max(0, s.lookAwayT - f.dt)
  s.wriggleT = Math.max(0, s.wriggleT - f.dt)
  s.earsBack = damp(s.earsBack, f.bath && f.dislikesBath ? 1 : 0, 6, f.dt)
}

/** A happy puppy lying down turns over for a rub on its back or belly. */
function rollOverForRub(s: BehaviourState, f: Frame): void {
  const M = f.motion
  if ((f.zone === 'belly' || f.zone === 'back') && M.pose === 'lie' && s.happy > 0.4)
    setPose(M, 'belly')
  if (M.pose === 'belly' && f.zone) M.poseT = Math.min(M.poseT, 1)
}

/** A point `reach` metres ahead of the puppy at height `y`. */
function ahead(target: THREE.Vector3, M: MotionState, reach: number, y: number): THREE.Vector3 {
  return target.set(M.pos.x + Math.sin(M.heading) * reach, y, M.pos.z + Math.cos(M.heading) * reach)
}

/** Nothing to look at: now and then it picks the camera or a spot nearby, and may sit, yawn, sniff or tilt. */
function idleGaze(
  target: THREE.Vector3,
  s: BehaviourState,
  f: Frame,
  camera: Vec3,
  random: () => number,
): THREE.Vector3 {
  const M = f.motion,
    P = f.persona
  s.idleT -= f.dt
  if (s.idleT <= 0 && !f.asleep) {
    const r = random()
    s.idleT = 1.8 + random() * 2.8
    s.idleCam = r < 0.5
    if (!s.idleCam)
      s.idle.set(
        M.pos.x + (random() - 0.5) * 2.4,
        0.25 + random() * 0.8,
        M.pos.z + 1 + random() * 0.6,
      )
    // Before lying down from boredom it sits for a while
    if (M.pose === 'stand' && random() < 0.12 * P.cuddly)
      setPose(M, 'sit', 2.5 + random() * 3, { pose: 'lie', dur: 6 + random() * 6 })
    if (random() < 0.06) s.yawnT = YAWN
    if (r >= 0.92) {
      s.tilt = random() < 0.5 ? 0.36 : -0.36
      s.tiltT = 1.3
      s.perk = 1
    } else if (r > 0.82 - 0.1 * P.curious) s.sniffT = 2.2
  }
  return target.copy(s.idleCam ? camera : s.idle)
}

/** The world point it looks at, by what it is busy with. */
function lookTarget(
  s: BehaviourState,
  f: Frame,
  input: BehaviourInput,
  random: () => number,
): THREE.Vector3 {
  const { motion: M, task } = f
  const { fetch, ball } = input
  const target = new THREE.Vector3()
  if (f.eating || f.splashing) return ahead(target, M, 0.45, 0.05)
  // Nose to the other's nose, ahead at its own height
  if (f.greeting) return ahead(target, M, 1.2, 0.3)
  if (f.begging || f.bath || input.brush) return target.copy(input.camera)
  if (task === 'wait' || task === 'chase' || fetch.watch) return target.copy(ball.pos)
  if (task === 'present' || (f.petting && f.petHead)) return target.copy(input.camera)
  if (f.petting) return target.copy(s.petPoint)
  const sincePointer = f.now - s.pointerAt
  if (task === 'return' || (M.speed > 0.1 && sincePointer > POINTER_ATTENTION))
    return ahead(target, M, 1.2, 0.3)
  if (sincePointer < POINTER_ATTENTION) return target.copy(s.pointerLook)
  return idleGaze(target, s, f, input.camera, random)
}

/** Yaw and pitch of the head towards `target` in the puppy's frame; the body only turns about Y. */
function gazeToward(rig: BehaviourRig, M: MotionState, target: THREE.Vector3): Gaze {
  const dx = target.x - M.pos.x,
    dz = target.z - M.pos.z,
    c = Math.cos(M.heading),
    sn = Math.sin(M.heading)
  tmp.set(dx * c - dz * sn, target.y, dx * sn + dz * c).sub(rig.look)
  return [
    clamp(Math.atan2(tmp.x, tmp.z), -1.1, 1.1),
    clamp(-Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), -0.55, 0.7),
  ]
}

/** What it is doing bends the way it holds its head: sniffing, being petted, grabbing, eating, digging. */
function gazeForActivity(s: BehaviourState, f: Frame, [yaw, pitch]: Gaze): Gaze {
  const M = f.motion
  s.sniffT = Math.max(0, s.sniffT - f.dt)
  if (s.sniffT > 0 && f.task === 'free' && !M.active) {
    pitch = 0.62
    yaw *= 0.4
  }
  if (f.zone === 'chest') pitch -= 0.4
  if (f.zone === 'muzzle') pitch = Math.max(pitch, 0.15)
  if (f.task === 'grab') {
    pitch = 1.35
    yaw = 0
  }
  if (f.eating) {
    pitch = EAT_PITCH + EAT_BOB.amp * Math.sin(f.t * 2 * Math.PI * EAT_BOB.hz)
    yaw = 0
  }
  if (f.splashing) {
    pitch = MUD_PITCH + MUD_NOD.amp * Math.sin(f.t * 2 * Math.PI * MUD_NOD.hz)
    yaw *= 0.3
  }
  if (M.pose === 'dig') {
    pitch = DIG.pitch
    yaw = 0
  }
  if (s.lookAwayT > 0) yaw = -Math.sign(yaw || 1)
  return [yaw, pitch]
}

/** Springs the head to the gaze; returns how hard the head is turning, which swings the ears. */
function turnHead(s: BehaviourState, [yaw, pitch]: Gaze, dt: number): number {
  spring(s.yaw, yaw, 55, 12, dt)
  spring(s.pitch, pitch, 55, 12, dt)
  const yawAcc = (s.yaw.v - s.lastYawV) / Math.max(dt, 1e-3)
  s.lastYawV = s.yaw.v
  return yawAcc
}

/** The head tips (begging, curious) and leans into a caress or a brush. */
function tiltHead(s: BehaviourState, f: Frame, input: BehaviourInput): void {
  if (f.begging) {
    s.tilt = Math.sin(f.t * 1.3) >= 0 ? BEG_TILT : -BEG_TILT
    s.tiltT = Math.max(s.tiltT, 0.2)
    s.perk = Math.max(s.perk, 0.5)
  }
  s.tiltT = Math.max(0, s.tiltT - f.dt)
  if (s.tiltT === 0) s.tilt = 0
  const leanT = f.petHead
    ? clamp(input.petHeadX * 4, -0.3, 0.3)
    : f.brushed
      ? // Stryker disable next-line ArithmeticOperator: side is +1 or -1, so dividing by it is multiplying
        BRUSH_LEAN * f.persona.cuddly * input.brush!.side
      : 0
  s.lean = damp(s.lean, leanT, 4, f.dt)
  spring(s.roll, s.tilt + s.lean, 40, 10, f.dt)
  s.perk = Math.max(0, s.perk - f.dt * 0.8)
}

/** Mood drifts down when left alone and rises with a rub in the bath or a brush. */
function stepHappy(s: BehaviourState, f: Frame): void {
  const { dt, persona: P } = f
  s.happy = Math.max(0.12, s.happy - dt * (f.petting || f.task !== 'free' ? 0 : 0.012))
  if (f.rubbed) s.happy = Math.min(1, s.happy + dt * BATH_JOY * Math.max(0, (P.bath - 0.5) * 2))
  if (f.brushed) s.happy = Math.min(1, s.happy + dt * (BRUSH_JOY + BRUSH_FONDNESS * P.cuddly))
}

/** Panting, breathing and the wag clock; returns the breath's sine. */
function stepBreath(s: BehaviourState, f: Frame, body: BodyPose): number {
  const { dt, sw } = f
  s.pant = damp(s.pant, !f.asleep && (s.happy > 0.62 || body.k > 0.5) ? 1 : 0, 2, dt)
  s.breath += dt * (1.6 + s.pant * 6.5 + (SLEEP.breath - 1.6 - s.pant * 6.5) * sw)
  s.wag += dt * (4.5 + 11 * s.happy) * (0.7 + 0.5 * f.persona.energy)
  return Math.sin(s.breath)
}

/** How far the tail wags: a happy puppy wags wide. */
const wagAmp = (s: BehaviourState) => 0.1 + 0.62 * s.happy

/** Blinks, bliss and darting glances; returns the lids. */
function stepEyes(
  s: BehaviourState,
  f: Frame,
  random: () => number,
): { lid: number; lowLid: number } {
  const { dt } = f
  s.blinkT -= dt
  if (s.blinkT <= 0) {
    s.blink = BLINK
    s.blinkT = 1.8 + random() * 4.5
  }
  s.blink = Math.max(0, s.blink - dt)
  // Stryker disable next-line ConditionalExpression,EqualityOperator: at blink 0 the sine is 0 to within 1e-16
  const blinkLid = s.blink > 0 ? Math.sin((1 - s.blink / BLINK) * Math.PI) : 0
  s.bliss = damp(s.bliss, f.petHead ? 0.6 : 0, 5, dt)
  const shut = Math.max(blinkLid, s.bliss)
  s.saccT -= dt
  if (s.saccT <= 0) {
    s.saccT = 0.4 + random() * 1.2
    s.sacc = { x: (random() - 0.5) * 0.06, y: (random() - 0.5) * 0.04 }
  }
  return {
    lid: LID_OPEN + (LID_SHUT - LID_OPEN) * Math.max(shut, s.yawnEyes, f.sw),
    lowLid: LOW_LID - 0.14 * s.bliss,
  }
}

const sniffNod = (s: BehaviourState, M: MotionState, t: number) =>
  s.sniffT > 0 && !M.active ? Math.sin(t * 15) * 0.025 : 0

function neckRot(s: BehaviourState, f: Frame, body: BodyPose, br: number): Rot {
  const { sw, aw } = f
  const M = f.motion
  const bw = M.bellyW
  return [
    (s.pitch.x * 0.4 - body.pitch * NECK_LEVEL) * aw + br * 0.01 + 1.05 * bw + SLEEP.neck[0] * sw,
    // Stryker disable next-line ArithmeticOperator: sleepSide is -1 or +1
    s.yaw.x * 0.35 * (1 - bw) * aw + SLEEP.neck[1] * M.sleepSide * sw,
    s.roll.x * 0.3 * aw,
  ]
}

function headRot(s: BehaviourState, f: Frame, body: BodyPose): Rot {
  const { sw, aw } = f
  const M = f.motion
  const bw = M.bellyW
  return [
    (s.pitch.x * 0.6 * (1 - bw) + sniffNod(s, M, f.t) - body.pitch * HEAD_LEVEL) * aw +
      SLEEP.head[0] * sw,
    // Stryker disable next-line ArithmeticOperator: sleepSide is -1 or +1
    (s.yaw.x * 0.6 * (1 - bw) + 0.55 * bw) * aw + SLEEP.head[1] * M.sleepSide * sw,
    s.roll.x * 0.7 * aw,
  ]
}

const shakeTimeOf = (bath: BathInput | null) => (bath?.phase === 'shake' ? bath.t : -1)

/** The roll of shaking itself dry; cut short, it settles back rather than snapping upright. */
function stepShakeRoll(s: BehaviourState, shakeT: number, dt: number): number {
  s.shakeRoll =
    shakeT >= 0
      ? SHAKE_ROLL *
        Math.sin(shakeT * 2 * Math.PI * SHAKE_HZ) *
        sm(0, SHAKE_EASE, shakeT) *
        (1 - sm(SHAKE_TIME - SHAKE_EASE, SHAKE_TIME, shakeT))
      : damp(s.shakeRoll, 0, SHAKE_SETTLE, dt)
  return s.shakeRoll
}

/** Wet, it trembles; more if it hates the bath, and not while it shakes. */
function trembleRoll(f: Frame, shakeT: number, wet: number): number {
  if (shakeT >= 0) return 0
  return (
    TREMBLE *
    (f.hatesBath ? HATE_TREMBLE : 1) *
    sm(DAMP, 0.6, wet) *
    f.aw *
    Math.sin(f.t * 2 * Math.PI * TREMBLE_HZ)
  )
}

const wriggleRoll = (s: BehaviourState, t: number) =>
  WRIGGLE_ROLL * (s.wriggleT / WRIGGLE) * Math.sin(t * 2 * Math.PI * WRIGGLE_HZ)

/** On its side from the start of the roll, then wriggling towards its back and down again. */
const rollingRoll = (M: MotionState) =>
  M.rollW * (ROLL.side + ROLL.wriggle * (0.5 - 0.5 * Math.cos(M.poseT * 2 * Math.PI * ROLL.hz)))

function spineRot(s: BehaviourState, f: Frame, body: BodyPose, extraRoll: number): Rot {
  const M = f.motion
  return [
    body.pitch * (1 - M.fk),
    s.yaw.x * 0.08 * (1 - M.fk),
    body.roll * (1 - M.fk) + M.bellyW * 2.7 + extraRoll,
  ]
}

/** The front legs scrape in turn while it digs, written in place. */
function stepDig(s: BehaviourState, f: Frame): void {
  s.dig = damp(s.dig, f.motion.pose === 'dig' ? 1 : 0, 8, f.dt)
  for (let i = 0; i < 2; i++) {
    // 1 at the reach, 0 at the pull; the other paw half a stroke behind
    // Stryker disable next-line ArithmeticOperator: cosine repeats every turn, so a half turn either way is the same phase
    const k = 0.5 + 0.5 * Math.cos(f.t * 2 * Math.PI * DIG.hz + i * Math.PI),
      leg = s.digLegs[i]!
    for (let j = 0; j < 3; j++) leg[j] = DIG.pull[j]! + (DIG.reach[j]! - DIG.pull[j]!) * k
  }
}

/** The scratch reflex: after a steady caress on the back the hind leg moves on its own. */
function stepScratch(s: BehaviourState, f: Frame): void {
  s.scratch = damp(
    s.scratch,
    (f.zone === 'back' || f.zone === 'belly') &&
      f.now - s.petStart > SCRATCH_AFTER &&
      !f.motion.active
      ? 1
      : 0,
    6,
    f.dt,
  )
}

/** Rump wiggle with the tail, and the scratch. */
function pelvisRot(s: BehaviourState, f: Frame, body: BodyPose, amp: number): Rot {
  return [
    0,
    -amp * 0.1 * Math.sin(s.wag) * (1 - body.k),
    Math.sin(f.t * 0.5) * 0.012 + s.scratch * 0.06,
  ]
}

/** Higher when running, resting on the floor when sitting, wrapped round the body asleep. */
function tailRot(
  rig: BehaviourRig,
  s: BehaviourState,
  f: Frame,
  body: BodyPose,
  amp: number,
): [Rot, Rot, Rot] {
  const { sw, aw } = f
  const M = f.motion
  const curl = rig.tail === 'curl' ? 0.45 : 1
  const [tx, ty0, ty1, ty2] = SLEEP.tail
  return [
    [
      (-0.1 * s.happy - 0.3 * body.k + 0.5 * (M.sit + 0.8 * M.fk) * curl) * aw + tx * sw,
      amp * curl * Math.sin(s.wag) * aw + ty0 * sw,
      0,
    ],
    [0, amp * curl * 0.7 * Math.sin(s.wag - 0.7) * aw + ty1 * sw, 0],
    [0, amp * curl * 0.5 * Math.sin(s.wag - 1.4) * aw + ty2 * sw, 0],
  ]
}

/** Now and then one ear twitches. */
function stepTwitch(s: BehaviourState, dt: number, random: () => number): void {
  s.twitchT -= dt
  if (s.twitchT <= 0) {
    s.twitchT = 3 + random() * 5
    s.twitch = 0.25
    s.twitchSide = random() < 0.5 ? 0 : 1
  }
  s.twitch = Math.max(0, s.twitch - dt)
}

/** What swings the ears this frame. */
interface EarDrive {
  yawAcc: number
  br: number
  shakeRoll: number
}

type EarPose = { base: Rot; tip: Rot }

/** A floppy ear: the base follows the head with some lag; the tip trails, folds and settles back. */
function floppyEar(
  s: BehaviourState,
  f: Frame,
  body: BodyPose,
  drive: EarDrive,
  side: number,
  st: EarSpring,
  tw: number,
): EarPose {
  const { dt } = f
  const M = f.motion
  const tgt =
    s.perk * 0.14 +
    (f.petHead ? 0.06 : 0) +
    tw * 0.08 +
    body.k * 0.08 +
    Math.abs(drive.shakeRoll) * 0.5
  st.v += ((tgt - st.a) * 70 - st.v * 9 - side * drive.yawAcc * 0.004 - M.bobAcc * 0.003) * dt
  st.a += st.v * dt
  st.tv +=
    ((0 - st.ta) * 45 - st.tv * 5 - st.v * 0.9 - side * drive.yawAcc * 0.005 - M.bobAcc * 0.006) *
    dt
  st.ta += st.tv * dt
  st.ta = clamp(st.ta, -0.6, 0.6)
  return {
    base: [-s.perk * 0.06 + drive.br * 0.006 - body.k * 0.1 - 0.35 * s.earsBack, 0, side * st.a],
    tip: [-body.k * 0.15 - Math.abs(st.ta) * 0.3, 0, side * st.ta],
  }
}

/** An erect ear: up and alert, flat back when the puppy minds the bath, pinned while it is stroked. */
function erectEar(
  s: BehaviourState,
  f: Frame,
  body: BodyPose,
  drive: EarDrive,
  side: number,
  st: EarSpring,
  tw: number,
): EarPose {
  const up = f.petHead ? -0.6 : s.perk * 0.12 + tw * 0.2 - body.k * 0.35
  const tgt = up + (-0.6 - up) * s.earsBack
  st.v += ((tgt - st.a) * 120 - st.v * 11 - side * drive.yawAcc * 0.004) * f.dt
  st.a += st.v * f.dt
  return { base: [st.a, 0, side * (f.petHead ? 0.18 : 0)], tip: [0, 0, 0] }
}

/** Sprung ears: they swing when the head turns and bounce when running. */
function earPoses(
  rig: BehaviourRig,
  s: BehaviourState,
  f: Frame,
  body: BodyPose,
  drive: EarDrive,
): EarPose[] {
  const ear = rig.ear === 'floppy' ? floppyEar : erectEar
  return rig.earSides.map((side, i) => {
    const tw = s.twitchSide === i ? Math.sin((s.twitch / 0.25) * Math.PI) : 0
    return ear(s, f, body, drive, side, s.ears[i]!, tw)
  })
}

/** Pants with the mouth open; closed on the ball or the food. */
const tongueOut = (s: BehaviourState, f: Frame, fetch: FetchState) =>
  fetch.holding || f.eating ? 0 : sm(0.3, 0.8, s.pant) * (0.88 + 0.12 * Math.sin(s.breath))

/** Yawn: opens wide slowly, shuts the eyes and comes back; returns how wide. */
function stepYawn(s: BehaviourState, dt: number): number {
  s.yawnT = Math.max(0, s.yawnT - dt)
  const yawn = Math.sin((s.yawnT / YAWN) * Math.PI) ** 2
  s.yawnEyes = yawn * 0.85
  return yawn
}

/** Chewing is quick, so the jaw follows it closely; waiting for the ball it chatters. */
function stepJaw(s: BehaviourState, f: Frame, fetch: FetchState, yawn: number, br: number): number {
  const chatter = f.task === 'wait' ? 0.04 * Math.max(0, Math.sin(f.t * 7)) : 0
  const jawT = f.eating
    ? (CHEW / 2) * (1 - Math.cos(f.t * 2 * Math.PI * CHEW_HZ))
    : fetch.holding || f.task === 'grab'
      ? 0.12
      : Math.max(s.pant * (0.04 + 0.01 * br), yawn * 0.2, chatter)
  s.jaw = damp(s.jaw, jawT, f.eating ? 60 : 10, f.dt)
  return s.jaw
}

/** One frame of the puppy's character: gaze, mood, blinking, ears, tail, mouth and the scratch reflex. */
export function stepBehaviour(
  rig: BehaviourRig,
  s: BehaviourState,
  input: BehaviourInput,
  dt: number,
  t: number,
): BehaviourPose {
  const { motion: M, body, fetch } = input
  const random = input.random ?? Math.random
  const f = readFrame(rig, s, input, dt, t)
  reactToBath(s, f)
  rollOverForRub(s, f)

  const target = lookTarget(s, f, input, random)
  const yawAcc = turnHead(s, gazeForActivity(s, f, gazeToward(rig, M, target)), dt)
  tiltHead(s, f, input)

  stepHappy(s, f)
  const br = stepBreath(s, f, body)
  const amp = wagAmp(s)
  const { lid, lowLid } = stepEyes(s, f, random)

  const shakeT = shakeTimeOf(f.bath)
  const shakeRoll = stepShakeRoll(s, shakeT, dt)
  const spine = spineRot(
    s,
    f,
    body,
    rollingRoll(M) + shakeRoll + trembleRoll(f, shakeT, input.wet ?? 0) + wriggleRoll(s, t),
  )
  stepDig(s, f)
  stepScratch(s, f)
  stepTwitch(s, dt, random)
  const yawn = stepYawn(s, dt)
  const jaw = stepJaw(s, f, fetch, yawn, br)

  return {
    target,
    zone: f.zone,
    neck: neckRot(s, f, body, br),
    head: headRot(s, f, body),
    spine,
    spineDy: body.y * (1 - M.fk) + M.poseY * M.fk,
    chestDy: br * (0.0035 - s.pant * 0.0015),
    pelvis: pelvisRot(s, f, body, amp),
    scratch: s.scratch,
    tail: tailRot(rig, s, f, body, amp),
    ears: earPoses(rig, s, f, body, { yawAcc, br, shakeRoll }),
    jaw,
    tongue: tongueOut(s, f, fetch),
    lid,
    lowLid,
    sacc: s.sacc,
    dig: s.dig,
    digLegs: s.digLegs,
  }
}

export type HintKey =
  | ZoneId
  | 'idle'
  | 'scratch'
  | 'sit'
  | 'lie'
  | 'sleep'
  | 'belly-up'
  | 'wait'
  | 'chase'
  | 'bringing'
  | 'done'

/** The hint to show this frame; keeps `prev` when nothing new is going on. */
export function pickHint(
  prev: HintKey,
  p: {
    fetch: FetchState
    motion: MotionState
    zone: ZoneId | null
    scratch: number
    sincePet: number
  },
): HintKey {
  const task = p.fetch.task,
    pose = p.motion.pose
  if (task === 'wait') return 'wait'
  // Rolling and digging in the mud are its own doing, not a pose to explain
  if (pose !== 'stand' && pose !== 'roll' && pose !== 'dig' && !p.zone)
    return pose === 'belly' ? 'belly-up' : pose
  if (task === 'chase' || task === 'grab' || task === 'pursue') return 'chase'
  if (task === 'return' || (task === 'present' && p.fetch.holding)) return 'bringing'
  if (task === 'present') return 'done'
  if (p.zone === 'back' && p.scratch > 0.5) return 'scratch'
  if (p.zone) return p.zone
  if (p.sincePet > 2.5 && prev !== 'done') return 'idle'
  return prev
}
