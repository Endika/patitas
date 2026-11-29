// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { BREEDS, type Persona } from '@/domain/breeds'
import { createFetchState, type FetchTask } from '@/engine/motion/fetch'
import { createMotionState, type BodyPose, type MotionState } from '@/engine/motion/locomotion'
import { POSE_TIME, setPose, stepPoses } from '@/engine/motion/poses'
import { anatomy, type ZoneId } from '@/engine/puppy/anatomy'
import { sm } from '@/engine/puppy/sdf'
import {
  behaviourRig,
  createBehaviourState,
  DIG,
  endPet,
  HEAD_LEVEL,
  LID_OPEN,
  LID_SHUT,
  LOW_LID,
  NECK_LEVEL,
  type HintKey,
  pickHint,
  POINTER_ATTENTION,
  movePet,
  puzzle,
  SLEEP,
  startPet,
  stepBehaviour,
  yawn,
  type BehaviourInput,
  type BehaviourPose,
  type BehaviourState,
} from '@/engine/puppy/behaviour'
import { createBall } from '@/engine/room/ball'
import { SHAKE_TIME } from '@/engine/room/bath'

const DT = 1 / 60
const STILL: BodyPose = { y: 0, pitch: 0, roll: 0, k: 0 }

function world(
  persona: Persona = BREEDS.dorado.defaultPersona,
  task: FetchTask = 'free',
  breed: keyof typeof BREEDS = 'dorado',
  look: [number, number, number] = [0, 0.62, 0.43],
) {
  const rig = behaviourRig(BREEDS[breed], persona, { look, ears: anatomy(BREEDS[breed]).ears })
  const s = createBehaviourState()
  const fetch = createFetchState()
  fetch.task = task
  const input: BehaviourInput = {
    now: 0,
    petting: false,
    petHeadX: 0,
    motion: createMotionState(),
    body: STILL,
    fetch,
    ball: createBall(),
    camera: new THREE.Vector3(0.9, 0.9, 2.2),
    random: () => 0.5,
  }
  return { rig, s, input }
}

/** Strokes the puppy every frame for `secs`, switching zone every 100 ms through `zones`. */
function caress(zones: ZoneId[], secs: number): BehaviourState {
  const { rig, s, input } = world()
  const point = new THREE.Vector3(0, 0.5, 0)
  startPet(s, zones[0]!, point, 0)
  input.petting = true
  for (let f = 1; f * DT <= secs; f++) {
    input.now = f * DT
    const zone = zones[Math.floor(input.now / 0.1) % zones.length]!
    movePet(s, zone, point, input.now, 4)
    stepBehaviour(rig, s, input, DT, input.now)
  }
  return s
}

describe('stepBehaviour', () => {
  it('starts the hind-leg scratch after a steady caress on the back', () => {
    expect(caress(['back'], 0.9).scratch).toBeGreaterThan(0.5)
  })

  it('treats back and belly as one caress, so alternating them keeps the scratch count', () => {
    expect(caress(['back', 'belly'], 0.9).scratch).toBeGreaterThan(0.5)
  })

  it('restarts the scratch count when the hand moves to another zone', () => {
    expect(caress(['back', 'chest'], 0.9).scratch).toBeLessThan(0.05)
  })

  it('wags faster with more energy', () => {
    const wagAfter = (energy: number) => {
      const { rig, s, input } = world({ energy, cuddly: 0.5, curious: 0.5, bath: 0.5, social: 0.5 })
      for (let f = 1; f <= 60; f++) {
        input.now = f * DT
        stepBehaviour(rig, s, input, DT, input.now)
      }
      return s.wag
    }
    const calm = wagAfter(0),
      lively = wagAfter(1)
    expect(lively).toBeGreaterThan(calm * 1.5)
  })

  it.each([
    [0.05, 1],
    [-0.05, -1],
  ])('keeps the head yaw within ±1.1 rad when the target is behind (x %f)', (x, sign) => {
    const { rig, s, input } = world(undefined, 'wait')
    input.ball.state = 'hand'
    input.ball.pos.set(x, 0.3, -2)
    let most = 0
    for (let f = 1; f <= 180; f++) {
      input.now = f * DT
      stepBehaviour(rig, s, input, DT, input.now)
      most = Math.max(most, Math.abs(s.yaw.x))
    }
    expect(s.yaw.x * sign).toBeCloseTo(1.1, 2)
    expect(most).toBeLessThan(1.1 * 1.02)
  })

  it('sleeps curled up: lids shut, head turned onto the paws, tail round the body, slow breath', () => {
    const run = (sleep: boolean) => {
      const { rig, s, input } = world()
      if (sleep) setPose(input.motion, 'sleep')
      input.motion.sleepW = sleep ? 1 : 0
      input.motion.fk = sleep ? 1 : 0
      let lid = -Infinity
      let pose = stepBehaviour(rig, s, input, DT, 0)
      for (let f = 1; f <= 600; f++) {
        input.now = f * DT
        pose = stepBehaviour(rig, s, input, DT, input.now)
        lid = Math.max(lid, pose.lid)
      }
      return { s, pose, lid }
    }
    const awake = run(false),
      asleep = run(true)
    expect(asleep.pose.lid).toBeCloseTo(LID_SHUT, 5)
    expect(asleep.pose.jaw).toBeLessThan(0.01)
    expect(asleep.pose.head[1] + asleep.pose.neck[1]).toBeGreaterThan(0.4)
    expect(asleep.pose.head[0] + asleep.pose.neck[0]).toBeGreaterThan(0.3)
    expect(asleep.pose.tail[0][1]).toBeGreaterThan(0.8)
    expect(asleep.s.breath).toBeLessThan(awake.s.breath * 0.5)
    expect(asleep.s.breath / 10).toBeCloseTo(0.7, 1)
  })

  it('eats with the head down, chewing at 3 Hz with the jaw up to 0.12', () => {
    const { rig, s, input } = world()
    input.routine = 'eating'
    let lo = Infinity,
      hi = -Infinity,
      opens = 0,
      was = 0,
      down = Infinity
    for (let f = 1; f <= 240; f++) {
      input.now = f * DT
      const pose = stepBehaviour(rig, s, input, DT, input.now)
      if (f < 60) continue
      lo = Math.min(lo, pose.jaw)
      hi = Math.max(hi, pose.jaw)
      if (pose.jaw > 0.06 && was <= 0.06) opens++
      was = pose.jaw
      down = Math.min(down, pose.head[0] + pose.neck[0])
    }
    expect(lo).toBeLessThan(0.015)
    expect(hi).toBeGreaterThan(0.1)
    expect(hi).toBeLessThanOrEqual(0.12)
    // Three seconds of chewing at 3 Hz
    expect(opens).toBeGreaterThanOrEqual(8)
    expect(opens).toBeLessThanOrEqual(10)
    expect(down).toBeGreaterThan(0.75)
  })

  it('begs looking at the camera with its head tilted', () => {
    const { rig, s, input } = world()
    input.routine = 'begging'
    let tilt = 0,
      pose = stepBehaviour(rig, s, input, DT, 0)
    for (let f = 1; f <= 120; f++) {
      input.now = f * DT
      pose = stepBehaviour(rig, s, input, DT, input.now)
      tilt = Math.max(tilt, Math.abs(s.roll.x))
    }
    expect(pose.target.distanceTo(input.camera)).toBeLessThan(1e-9)
    expect(tilt).toBeGreaterThan(0.15)
  })

  it('in the puddle it looks down at the mud in front of its paws', () => {
    const { rig, s, input } = world()
    input.routine = 'splashing'
    let pose = stepBehaviour(rig, s, input, DT, 0)
    for (let f = 1; f <= 120; f++) {
      input.now = f * DT
      pose = stepBehaviour(rig, s, input, DT, input.now)
    }
    expect(pose.target.y).toBeLessThan(0.1)
    expect(pose.head[0] + pose.neck[0]).toBeGreaterThan(0.4)
  })

  it('rolling in it, it lies on its side and wriggles towards its back and down again', () => {
    const { rig, s, input } = world()
    input.routine = 'splashing'
    const M = input.motion
    setPose(M, 'roll')
    const turns: number[] = []
    for (let f = 1; f * DT <= POSE_TIME.roll; f++) {
      input.now = f * DT
      stepPoses(M, DT)
      turns.push(stepBehaviour(rig, s, input, DT, input.now).spine[2])
    }
    const settled = turns.slice(Math.round(0.6 / DT))
    // On its side (a quarter turn) at least, never belly up as a trick shows it (2.7)
    expect(Math.min(...settled)).toBeGreaterThan(1.2)
    expect(Math.max(...settled)).toBeLessThan(2.4)
    expect(Math.max(...settled) - Math.min(...settled)).toBeGreaterThan(0.5)
  })

  it('digging, it looks down and its front paws scrape in turn', () => {
    const { rig, s, input } = world()
    input.routine = 'splashing'
    setPose(input.motion, 'dig')
    let pose = stepBehaviour(rig, s, input, DT, 0)
    const left: number[] = [],
      right: number[] = []
    for (let f = 1; f * DT <= POSE_TIME.dig; f++) {
      input.now = f * DT
      pose = stepBehaviour(rig, s, input, DT, input.now)
      left.push(pose.digLegs[0][0])
      right.push(pose.digLegs[1][0])
    }
    expect(pose.dig).toBeGreaterThan(0.95)
    expect(pose.head[0] + pose.neck[0]).toBeGreaterThan(0.45)
    // Each paw reaches forward and pulls back several times, one while the other pulls
    const strokes = (xs: number[]) =>
      xs.filter((x, i) => i > 0 && x < -0.2 && xs[i - 1]! >= -0.2).length
    expect(strokes(left)).toBeGreaterThanOrEqual(3)
    left.forEach((l, i) => expect(l + right[i]!).toBeCloseTo(DIG.reach[0] + DIG.pull[0], 9))
    // Standing again, the legs are its own
    setPose(input.motion, 'stand')
    for (let f = 0; f < 60; f++) pose = stepBehaviour(rig, s, input, DT, 3 + f * DT)
    expect(pose.dig).toBeLessThan(0.01)
  })

  it('writes the dig strokes into the same two arrays every frame', () => {
    const { rig, s, input } = world()
    const first = stepBehaviour(rig, s, input, DT, 0).digLegs
    const next = stepBehaviour(rig, s, input, DT, DT).digLegs
    expect(next).toBe(first)
    expect(next[0]).toBe(first[0])
    expect(next[1]).toBe(first[1])
  })
})

describe('bath', () => {
  /** Rolls of the spine each frame for `secs`, with `set` changing the input first. */
  const rolls = (
    secs: number,
    set: (input: BehaviourInput, t: number) => void,
    persona?: Persona,
  ) => {
    const { rig, s, input } = world(persona)
    const out: number[] = []
    for (let f = 1; f * DT <= secs; f++) {
      input.now = f * DT
      set(input, input.now)
      out.push(stepBehaviour(rig, s, input, DT, input.now).spine[2])
    }
    return out
  }
  const crossings = (xs: number[]) =>
    xs.filter((x, i) => i > 0 && Math.sign(x) !== Math.sign(xs[i - 1]!)).length
  const most = (xs: number[]) => Math.max(...xs.map(Math.abs))

  it('shakes its body ±0.5 rad at 9 Hz for 1.2 s', () => {
    const shake = rolls(SHAKE_TIME, (input, t) => {
      input.routine = 'bathing'
      input.bath = { phase: 'shake', t, touched: false }
    })
    expect(most(shake)).toBeGreaterThan(0.45)
    expect(most(shake)).toBeLessThanOrEqual(0.5 + 1e-9)
    expect(crossings(shake)).toBeGreaterThanOrEqual(19)
    expect(crossings(shake)).toBeLessThanOrEqual(22)
  })

  it('ended mid-shake, the body eases back instead of snapping upright', () => {
    const roll = rolls(SHAKE_TIME, (input, t) => {
      input.routine = t < 0.325 ? 'bathing' : undefined
      input.bath = { phase: t < 0.325 ? 'shake' : 'off', t, touched: false }
    })
    // From the last frame of the shake on, frame 19, well into a swing
    const after = roll.slice(18)
    expect(Math.abs(after[0]!)).toBeGreaterThan(0.2)
    const jumps = after.slice(1).map((r, i) => Math.abs(r - after[i]!))
    expect(Math.max(...jumps)).toBeLessThan(0.15)
    expect(Math.abs(roll.at(-1)!)).toBeLessThan(0.01)
  })

  it('trembles a little at 12 Hz while wet, and not at all once dry', () => {
    const wet = rolls(1, (input) => (input.wet = 1))
    expect(most(wet)).toBeGreaterThan(0.005)
    expect(most(wet)).toBeLessThan(0.05)
    expect(crossings(wet)).toBeGreaterThanOrEqual(22)
    expect(crossings(wet)).toBeLessThanOrEqual(25)
    expect(most(rolls(1, (input) => (input.wet = 0)))).toBe(0)
    // Damp is not wet: it stops trembling well before it is dry
    expect(most(rolls(1, (input) => (input.wet = 0.28)))).toBe(0)
  })

  it('wet, one who hates the bath trembles more', () => {
    const wet = (input: BehaviourInput) => (input.wet = 1)
    const calm = most(rolls(1, wet, { ...BREEDS.dorado.defaultPersona, bath: 0.5 })),
      hates = most(rolls(1, wet, { ...BREEDS.dorado.defaultPersona, bath: 0.1 }))
    expect(hates).toBeGreaterThan(calm * 1.5)
  })

  /** Rubbed in the bath for `secs` with `persona`: its mood, ears and gaze. */
  const bathed = (persona: Persona, secs: number, touched = true) => {
    const { rig, s, input } = world(persona)
    input.routine = 'bathing'
    const happy = s.happy
    let pose = stepBehaviour(rig, s, input, DT, 0)
    const yaws: number[] = [],
      rolls: number[] = []
    for (let f = 1; f * DT <= secs; f++) {
      input.now = f * DT
      input.bath = { phase: 'scrub', t: input.now, touched }
      pose = stepBehaviour(rig, s, input, DT, input.now)
      yaws.push(s.yaw.x)
      rolls.push(pose.spine[2])
    }
    return { gain: s.happy - happy, pose, yaws, rolls }
  }
  const withBath = (bath: number) => ({ energy: 0.5, cuddly: 0.5, curious: 0.5, bath, social: 0.5 })
  const LIKES = withBath(0.9),
    DISLIKES = withBath(0.3),
    NEUTRAL = withBath(0.5),
    HATES = withBath(0.1)

  it('a puppy who likes the bath wags; one who does not puts its ears back and looks away', () => {
    const likes = bathed(LIKES, 3),
      dislikes = bathed(DISLIKES, 3),
      untouched = bathed(LIKES, 3, false)
    expect(likes.gain).toBeGreaterThan(untouched.gain + 0.1)
    expect(dislikes.gain).toBeLessThanOrEqual(untouched.gain + 1e-9)
    for (const ear of dislikes.pose.ears) expect(ear.base[0]).toBeLessThan(-0.2)
    for (const ear of likes.pose.ears) expect(ear.base[0]).toBeGreaterThan(-0.1)
    // A brief look away when the rubbing starts, then back
    const away = (r: ReturnType<typeof bathed>) => Math.max(...r.yaws.slice(0, 50).map(Math.abs))
    expect(away(dislikes)).toBeGreaterThan(away(likes) + 0.3)
    expect(Math.abs(dislikes.yaws.at(-1)! - likes.yaws.at(-1)!)).toBeLessThan(0.05)
  })

  it('the fonder of the bath, the gladder rubbing it makes it', () => {
    const gains = [0.6, 0.8, 1].map((bath) => bathed(withBath(bath), 3).gain)
    expect(gains[1]!).toBeGreaterThan(gains[0]! + 0.02)
    expect(gains[2]!).toBeGreaterThan(gains[1]! + 0.02)
  })

  it('one half fond of the bath is neither glad nor put out by it', () => {
    const neutral = bathed(NEUTRAL, 3),
      untouched = bathed(NEUTRAL, 3, false)
    expect(Math.abs(neutral.gain - untouched.gain)).toBeLessThan(1e-9)
    for (const ear of neutral.pose.ears) expect(ear.base[0]).toBeGreaterThan(-0.1)
  })

  it('one who hates the bath wriggles when the rubbing starts, and never minds it more for it', () => {
    const hates = bathed(HATES, 3),
      dislikes = bathed(DISLIKES, 3),
      untouched = bathed(HATES, 3, false)
    expect(hates.gain).toBeCloseTo(untouched.gain, 9)
    const swing = (r: ReturnType<typeof bathed>, from: number, to: number) => {
      const part = r.rolls.slice(from, to)
      return Math.max(...part) - Math.min(...part)
    }
    expect(swing(hates, 0, 40)).toBeGreaterThan(swing(dislikes, 0, 40) + 0.05)
    // Settled again once the wriggle is over
    expect(swing(hates, 120, 180)).toBeLessThan(0.01)
  })
})

describe('brushing', () => {
  /** Brushed for `secs` with `persona` on `side`: how much happier, and how far the head leans. */
  const brushed = (persona: Persona, secs: number, touched = true, side = 1) => {
    const { rig, s, input } = world(persona)
    input.routine = 'brushing'
    const happy = s.happy
    for (let f = 1; f * DT <= secs; f++) {
      input.now = f * DT
      input.brush = { touched, side }
      stepBehaviour(rig, s, input, DT, input.now)
    }
    return { gain: s.happy - happy, lean: s.lean }
  }
  const FOND = { energy: 0.5, cuddly: 0.9, curious: 0.5, bath: 0.5, social: 0.5 },
    SHY = { energy: 0.5, cuddly: 0.1, curious: 0.5, bath: 0.5, social: 0.5 }

  it('every puppy enjoys it, a cuddly one more, and leans into the brush', () => {
    const fond = brushed(FOND, 3),
      shy = brushed(SHY, 3),
      untouched = brushed(FOND, 3, false)
    expect(shy.gain).toBeGreaterThan(untouched.gain + 0.03)
    expect(fond.gain).toBeGreaterThan(shy.gain + 0.05)
    expect(fond.lean).toBeGreaterThan(0.1)
    expect(brushed(FOND, 3, true, -1).lean).toBeLessThan(-0.1)
    expect(Math.abs(shy.lean)).toBeLessThan(fond.lean / 3)
    expect(untouched.lean).toBeCloseTo(0, 3)
  })
})

type World = ReturnType<typeof world>

/** The values a scripted dice returns in order, then `rest`. */
const scripted = (values: number[], rest = 0.5) => {
  let i = 0
  return () => (i < values.length ? values[i++]! : rest)
}

/** Steps `frames` frames of `dt` from where the clock stands, `before` setting the input each. */
function run(w: World, frames: number, dt = DT, before?: (now: number) => void): BehaviourPose {
  let pose!: BehaviourPose
  for (let f = 1; f <= frames; f++) {
    w.input.now += dt
    before?.(w.input.now)
    pose = stepBehaviour(w.rig, w.s, w.input, dt, w.input.now)
  }
  return pose
}

/** One frame at `now`, the clock jumping there. */
function stepAt(w: World, now: number, dt = DT): BehaviourPose {
  w.input.now = now
  return stepBehaviour(w.rig, w.s, w.input, dt, now)
}

/** A puppy that does not start looking about on its own. */
function calm(...args: Parameters<typeof world>): World {
  const w = world(...args)
  w.s.idleT = Infinity
  return w
}

const near = (v: THREE.Vector3, x: number, y: number, z: number) => {
  expect(v.x).toBeCloseTo(x, 6)
  expect(v.y).toBeCloseTo(y, 6)
  expect(v.z).toBeCloseTo(z, 6)
}

describe('petting', () => {
  const POINT = new THREE.Vector3(0.5, 0.3, 1.5)

  it.each([
    ['inside the grace', true, 0.34, 'chest'],
    ['at the end of the grace', true, 0.35, null],
    ['with the finger up', false, 0.1, null],
  ] as const)('%s, the zone reported is %s', (_, petting, secs, expected) => {
    const w = calm()
    startPet(w.s, 'chest', POINT, 0)
    w.input.petting = petting
    expect(stepAt(w, secs).zone).toBe(expected)
  })

  it('looks at the point the hand last touched', () => {
    const w = calm()
    startPet(w.s, 'chest', new THREE.Vector3(2, 0.1, 2), 1)
    movePet(w.s, 'chest', POINT, 1, 0)
    w.input.petting = true
    near(stepAt(w, 1).target, 0.5, 0.3, 1.5)
  })

  it('looks at the point where the hand landed', () => {
    const w = calm()
    startPet(w.s, 'chest', POINT, 1)
    w.input.petting = true
    near(stepAt(w, 1).target, 0.5, 0.3, 1.5)
  })

  it('is not petted by a finger that never landed', () => {
    const w = calm()
    w.input.petting = true
    near(stepAt(w, 1).target, 0.9, 0.9, 2.2)
  })

  it('stops being petted when the hand lifts', () => {
    const w = calm()
    startPet(w.s, 'chest', POINT, 0)
    endPet(w.s)
    w.input.petting = true
    expect(stepAt(w, 0.1).zone).toBeNull()
  })

  it('earns a heart for each 70 px of stroking, and its mood rises with it', () => {
    const { s } = world()
    s.happy = 0.25
    expect(movePet(s, 'back', POINT, 0, 70)).toBe(false)
    expect(s.happy).toBeCloseTo(0.25 + 70 * 0.0009, 9)
    expect(movePet(s, 'back', POINT, 0, 1)).toBe(true)
    expect(s.stroke).toBe(0)
    expect(movePet(s, 'back', POINT, 0, 35)).toBe(false)
    expect(movePet(s, 'back', POINT, 0, 36)).toBe(true)
    s.happy = 0.99
    movePet(s, 'back', POINT, 0, 100)
    expect(s.happy).toBe(1)
  })

  it.each([
    ['head', 0.05, 0.2],
    ['ears', 0.05, 0.2],
    ['head', 1, 0.3],
    ['head', -1, -0.3],
    ['chest', 0.05, 0],
  ] as const)('stroked on the %s with the hand at %f, it leans %f into it', (zone, x, lean) => {
    const w = calm()
    w.input.petHeadX = x
    startPet(w.s, zone, POINT, 0)
    run(w, 180, DT, (now) => {
      w.input.petting = true
      movePet(w.s, zone, POINT, now, 0)
    })
    expect(w.s.lean).toBeCloseTo(lean, 2)
  })

  it('shuts its eyes in bliss when its head is stroked, and not for its chest', () => {
    const bliss = (zone: ZoneId) => {
      const w = calm()
      startPet(w.s, zone, POINT, 0)
      return run(w, 100, DT, (now) => {
        w.input.petting = true
        movePet(w.s, zone, POINT, now, 0)
      })
    }
    const head = bliss('head'),
      chest = bliss('chest')
    expect(head.lid).toBeCloseTo(LID_OPEN + (LID_SHUT - LID_OPEN) * 0.6, 2)
    expect(head.lowLid).toBeCloseTo(LOW_LID - 0.14 * 0.6, 2)
    expect(chest.lid).toBeCloseTo(LID_OPEN, 2)
    expect(chest.lowLid).toBeCloseTo(LOW_LID, 5)
  })

  it.each([
    ['back', 'lie', 0.5, 'belly'],
    ['belly', 'lie', 0.5, 'belly'],
    ['chest', 'lie', 0.5, 'lie'],
    ['back', 'stand', 0.5, 'stand'],
    ['back', 'lie', 0.4, 'lie'],
    ['back', 'lie', 0.41, 'belly'],
  ] as const)(
    'stroked on the %s lying (%s) at mood %f, it ends up %s',
    (zone, pose, happy, end) => {
      const w = calm()
      setPose(w.input.motion, pose)
      w.s.happy = happy
      startPet(w.s, zone, POINT, 0)
      w.input.petting = true
      stepAt(w, 0.1)
      expect(w.input.motion.pose).toBe(end)
    },
  )

  it.each([
    ['belly', 'back', 5, 1],
    ['belly', 'back', 0.5, 0.5],
    ['belly', null, 5, 5],
    ['stand', 'back', 5, 5],
  ] as const)(
    'on its %s stroked on %s, the pose clock %f is cut to %f',
    (pose, zone, poseT, end) => {
      const w = calm()
      setPose(w.input.motion, pose)
      w.input.motion.poseT = poseT
      w.input.motion.poseDur = 99
      if (zone) startPet(w.s, zone, POINT, 0)
      w.input.petting = zone !== null
      stepAt(w, 0.1)
      expect(w.input.motion.poseT).toBeCloseTo(end, 9)
    },
  )

  it.each([
    [0.7, 0],
    [0.71, 1],
  ])('scratches only once the caress has lasted over 0.7 s (%f s)', (secs, on) => {
    const w = calm()
    startPet(w.s, 'back', POINT, 0)
    w.input.petting = true
    movePet(w.s, 'back', POINT, secs - 0.01, 0)
    w.s.petStart = 0
    stepAt(w, secs)
    expect(w.s.scratch > 0 ? 1 : 0).toBe(on)
  })

  it('does not scratch while it moves, nor stroked elsewhere', () => {
    const scratch = (zone: ZoneId, active: boolean) => {
      const w = calm()
      w.input.motion.active = active
      startPet(w.s, zone, POINT, 0)
      w.input.petting = true
      movePet(w.s, zone, POINT, 1, 0)
      w.s.petStart = 0
      stepAt(w, 1)
      return w.s.scratch
    }
    expect(scratch('back', false)).toBeGreaterThan(0)
    expect(scratch('belly', false)).toBeGreaterThan(0)
    expect(scratch('back', true)).toBe(0)
    expect(scratch('chest', false)).toBe(0)
  })

  it('wiggles its rump with the scratch', () => {
    const w = calm()
    w.s.scratch = 1
    const pose = stepAt(w, 0.5)
    expect(pose.pelvis[2]).toBeCloseTo(Math.sin(0.5 * 0.5) * 0.012 + w.s.scratch * 0.06, 9)
  })
})

describe('where it looks', () => {
  const CAMERA = new THREE.Vector3(0.9, 0.9, 2.2),
    IDLE = new THREE.Vector3(-1, 0.5, 3),
    POINTER = new THREE.Vector3(2, 0.4, 1),
    PET = new THREE.Vector3(0.5, 0.3, 1.5),
    BALL = new THREE.Vector3(-1.5, 0.1, 1)
  const HEADING = 0.7,
    AT = new THREE.Vector3(1, 0, -1)
  const ahead = (reach: number, y: number) =>
    new THREE.Vector3(AT.x + Math.sin(HEADING) * reach, y, AT.z + Math.cos(HEADING) * reach)

  const lookWorld = () => {
    const w = calm()
    const { s, input } = w
    input.motion.pos.copy(AT)
    input.motion.heading = HEADING
    s.idleCam = false
    s.idle.copy(IDLE)
    s.pointerLook.copy(POINTER)
    s.pointerAt = -100
    s.petPoint.copy(PET)
    input.ball.pos.copy(BALL)
    input.now = 10
    return w
  }
  const petting = (zone: ZoneId) => (w: World) => {
    startPet(w.s, zone, PET, 10)
    w.input.petting = true
  }

  it.each<[string, (w: World) => void, THREE.Vector3]>([
    ['nothing in particular: its idle spot', () => {}, IDLE],
    ['eating: just in front of its mouth', (w) => (w.input.routine = 'eating'), ahead(0.45, 0.05)],
    [
      'splashing: just in front of its paws',
      (w) => (w.input.routine = 'splashing'),
      ahead(0.45, 0.05),
    ],
    ['greeting: nose to nose', (w) => (w.input.routine = 'greeting'), ahead(1.2, 0.3)],
    ['greeted: nose to nose', (w) => (w.input.routine = 'greeted'), ahead(1.2, 0.3)],
    ['begging: at you', (w) => (w.input.routine = 'begging'), CAMERA],
    ['bathed: at you', (w) => (w.input.bath = { phase: 'scrub', t: 0, touched: false }), CAMERA],
    [
      'bath over: back to its idle spot',
      (w) => (w.input.bath = { phase: 'off', t: 0, touched: false }),
      IDLE,
    ],
    ['brushed: at you', (w) => (w.input.brush = { touched: false, side: 1 }), CAMERA],
    ['waiting for the ball: at it', (w) => (w.input.fetch.task = 'wait'), BALL],
    ['chasing the ball: at it', (w) => (w.input.fetch.task = 'chase'), BALL],
    ['watching the ball: at it', (w) => (w.input.fetch.watch = true), BALL],
    ['presenting the ball: at you', (w) => (w.input.fetch.task = 'present'), CAMERA],
    ['petted on the head: at you', petting('head'), CAMERA],
    ['petted on the ears: at you', petting('ears'), CAMERA],
    ['petted on the chest: at the hand', petting('chest'), PET],
    ['bringing the ball: ahead', (w) => (w.input.fetch.task = 'return'), ahead(1.2, 0.3)],
    ['walking, pointer long gone: ahead', (w) => (w.input.motion.speed = 0.5), ahead(1.2, 0.3)],
    [
      'walking, pointer just seen: at it',
      (w) => {
        w.input.motion.speed = 0.5
        w.s.pointerAt = 9.5
      },
      POINTER,
    ],
    ['standing, pointer just seen: at it', (w) => (w.s.pointerAt = 9.5), POINTER],
    [
      'walking, pointer seen exactly its attention ago: its idle spot',
      (w) => {
        w.input.motion.speed = 0.5
        w.input.now = POINTER_ATTENTION
        w.s.pointerAt = 0
      },
      IDLE,
    ],
    ['walking at 0.1: not yet going anywhere', (w) => (w.input.motion.speed = 0.1), IDLE],
  ])('%s', (_, set, expected) => {
    const w = lookWorld()
    set(w)
    near(stepAt(w, w.input.now).target, expected.x, expected.y, expected.z)
  })

  it('starts by looking at the camera, and never at a pointer it has not seen', () => {
    const w = world()
    near(stepAt(w, 0.1).target, 0.9, 0.9, 2.2)
  })

  it('looks at the camera when its idle choice is the camera', () => {
    const w = lookWorld()
    w.s.idleCam = true
    near(stepAt(w, 10).target, 0.9, 0.9, 2.2)
  })
})

describe('idle gaze', () => {
  const idleWorld = (persona?: Partial<Persona>, draws: number[] = []) => {
    const w = world({ ...BREEDS.dorado.defaultPersona, ...persona })
    w.s.idleT = 0
    w.input.random = scripted(draws)
    w.input.motion.pos.set(1, 0, 2)
    return w
  }
  /** The dice of one choice: `r` picks, then the timer, a spot if not the camera, sit, yawn and tilt. */
  const dice = (r: number, sign: number) => [
    r,
    0.5,
    ...(r < 0.5 ? [] : [0.5, 0.5, 0.5]),
    0.9,
    0.9,
    sign,
  ]

  it('picks a spot nearby when the dice say so', () => {
    const w = idleWorld({}, [0.7, 0.25, 0.75, 0.5, 0.5])
    const { target } = stepAt(w, DT)
    expect(w.s.idleCam).toBe(false)
    expect(w.s.idleT).toBeCloseTo(1.8 + 0.25 * 2.8, 9)
    near(w.s.idle, 1 + (0.75 - 0.5) * 2.4, 0.25 + 0.5 * 0.8, 2 + 1 + 0.5 * 0.6)
    near(target, w.s.idle.x, w.s.idle.y, w.s.idle.z)
  })

  it('picks the camera when the dice say so, without drawing a spot', () => {
    const w = idleWorld({}, [0.3, 0.25, 0.1])
    w.s.idleCam = false
    stepAt(w, DT)
    expect(w.s.idleCam).toBe(true)
    expect(w.s.idleT).toBeCloseTo(1.8 + 0.25 * 2.8, 9)
    expect(w.s.idle.length()).toBe(0)
  })

  it('waits while its timer runs, and picks again as it runs out', () => {
    const w = idleWorld({}, [0.7, 0.25, 0.5, 0.5, 0.5])
    w.s.idleT = 2 * DT
    stepAt(w, DT)
    expect(w.s.idleCam).toBe(true)
    stepAt(w, 2 * DT)
    expect(w.s.idleCam).toBe(false)
  })

  it('does not look about asleep', () => {
    const w = idleWorld({}, [0.7])
    setPose(w.input.motion, 'sleep')
    stepAt(w, DT)
    expect(w.s.idleCam).toBe(true)
  })

  it.each([
    [1, 0.11, 'sit'],
    [1, 0.12, 'stand'],
    [0.5, 0.05, 'sit'],
    [0.5, 0.06, 'stand'],
  ])('a puppy %f cuddly sits down when the dice give %f: %s', (cuddly, roll, pose) => {
    const w = idleWorld({ cuddly }, [0.3, 0.5, roll, 0.5, 0.5])
    stepAt(w, DT)
    expect(w.input.motion.pose).toBe(pose)
  })

  it('sits for 2.5 to 5.5 s, then lies down for 6 to 12', () => {
    const w = idleWorld({ cuddly: 1 }, [0.3, 0.5, 0, 0.5, 0.25, 0.5])
    stepAt(w, DT)
    expect(w.input.motion.poseDur).toBeCloseTo(2.5 + 0.5 * 3, 9)
    expect(w.input.motion.then).toEqual({ pose: 'lie', dur: 6 + 0.25 * 6 })
  })

  it('does not sit down mid-stride', () => {
    const w = idleWorld({ cuddly: 1 }, [0.3, 0.5, 0, 0.5, 0.25, 0.5])
    setPose(w.input.motion, 'lie')
    stepAt(w, DT)
    expect(w.input.motion.pose).toBe('lie')
  })

  it.each([
    [0.059, true],
    [0.06, false],
  ])('yawns when the dice give %f: %s', (roll, yawns) => {
    const w = idleWorld({}, [0.3, 0.5, 0.9, roll])
    stepAt(w, DT)
    expect(w.s.yawnT > 0).toBe(yawns)
    if (yawns) expect(w.s.yawnT).toBeCloseTo(1.8 - DT, 9)
  })

  it.each([
    [0, 0.82, 'nothing'],
    [0, 0.83, 'sniff'],
    [0, 0.919, 'sniff'],
    [0, 0.92, 'tilt'],
    [1, 0.73, 'sniff'],
    [1, 0.72, 'nothing'],
    [1, 0.86, 'sniff'],
    [1, 0.92, 'tilt'],
    [1, 0.95, 'tilt'],
    [0.5, 0.7, 'nothing'],
    [0.5, 0.5, 'nothing'],
  ])('with curiosity %f, the dice %f make it: %s', (curious, r, what) => {
    const w = idleWorld({ curious }, dice(r, 0.3))
    stepAt(w, DT)
    expect(w.s.sniffT > 0).toBe(what === 'sniff')
    expect(w.s.tiltT > 0).toBe(what === 'tilt')
    if (what === 'sniff') expect(w.s.sniffT).toBeCloseTo(2.2 - DT, 9)
    if (what === 'tilt') {
      expect(w.s.tiltT).toBeCloseTo(1.3 - DT, 9)
      expect(w.s.tilt).toBe(0.36)
      expect(w.s.perk).toBeCloseTo(1 - 0.8 * DT, 9)
    }
  })

  it.each([
    [0.49, 0.36],
    [0.5, -0.36],
  ])('tilts its head curious one way or the other (dice %f)', (sign, tilt) => {
    const w = idleWorld({ curious: 0 }, dice(0.95, sign))
    stepAt(w, DT)
    expect(w.s.tilt).toBe(tilt)
  })

  it('falls back on Math.random without dice of its own', () => {
    const w = idleWorld()
    delete w.input.random
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.7)
    try {
      stepAt(w, DT)
    } finally {
      spy.mockRestore()
    }
    expect(w.s.idleCam).toBe(false)
  })
})

describe('the head turns to its gaze', () => {
  /** A puppy at (1,0,-1) turned 0.5 rad, with the chase target `local` in its own frame. */
  const gazing = (local: [number, number, number], persona?: Persona) => {
    const w = calm(persona, 'chase')
    const h = 0.5
    w.input.motion.pos.set(1, 0, -1)
    w.input.motion.heading = h
    const [lx, ly, lz] = local
    w.input.ball.pos.set(
      1 + lx * Math.cos(h) + lz * Math.sin(h),
      ly,
      -1 - lx * Math.sin(h) + lz * Math.cos(h),
    )
    return w
  }

  it('turns to where the target is in its own frame, whichever way it faces', () => {
    const w = gazing([1, 0.62, 1.43])
    run(w, 240)
    expect(w.s.yaw.x).toBeCloseTo(Math.PI / 4, 2)
    expect(w.s.pitch.x).toBeCloseTo(0, 2)
  })

  it.each([
    [[0, 5, 1.43], -0.55],
    [[0, -5, 1.43], 0.7],
    [[0, 1.12, 1.43], -Math.atan2(0.5, 1)],
  ])('lifts or lowers its head to a target %j: pitch %f', (local, pitch) => {
    const w = gazing(local as [number, number, number])
    run(w, 240)
    expect(w.s.pitch.x).toBeCloseTo(pitch, 2)
  })

  it('springs: a first step of the stiffness, then pulled back by the damping', () => {
    const w = gazing([1, 0.62, 1.43])
    run(w, 1)
    const yaw = Math.PI / 4
    expect(w.s.yaw.v).toBeCloseTo(yaw * 55 * DT, 6)
    expect(w.s.yaw.x).toBeCloseTo(w.s.yaw.v * DT, 9)
    const x = w.s.yaw.x,
      v = w.s.yaw.v
    run(w, 1)
    expect(w.s.yaw.v).toBeCloseTo(v + ((yaw - x) * 55 - v * 12) * DT, 6)
    expect(w.s.lastYawV).toBe(w.s.yaw.v)
  })

  it('rolls its head with the tilt and the lean, springing slower than the gaze', () => {
    const w = calm()
    w.s.tilt = 0.3
    w.s.tiltT = 100
    w.s.lean = 0.1
    run(w, 1)
    expect(w.s.roll.v).toBeCloseTo((0.3 + w.s.lean) * 40 * DT, 6)
    const x = w.s.roll.x,
      v = w.s.roll.v
    run(w, 1)
    expect(w.s.roll.v).toBeCloseTo(v + ((0.3 + w.s.lean - x) * 40 - v * 10) * DT, 6)
  })

  it('swings the ears with the head turning, however short the frame', () => {
    const w = gazing([1, 0.62, 1.43])
    const dt = 0.0005
    run(w, 1, dt)
    const side = w.rig.earSides[0]!
    const yawAcc = w.s.yaw.v / 1e-3
    expect(w.s.ears[0]!.v).toBeCloseTo(-side * yawAcc * 0.004 * dt, 9)
  })

  it('swings the ears by how the head turning changes', () => {
    const w = calm()
    w.input.camera.set(0, 0.62, 3)
    w.s.lastYawV = 1
    run(w, 1)
    const side = w.rig.earSides[0]!
    expect(w.s.ears[0]!.v).toBeCloseTo(-side * ((0 - 1) / DT) * 0.004 * DT, 9)
  })

  describe('bending its head to what it does', () => {
    const final = (set: (w: World) => void, look?: [number, number, number]) => {
      const w = calm(undefined, 'free', 'dorado', look)
      w.s.sniffT = 0
      w.input.motion.pos.set(0, 0, 0)
      w.input.camera.set(0.4, 0.62, 1.43)
      set(w)
      run(w, 240)
      return w.s
    }
    const petAt = (zone: ZoneId, point: [number, number, number]) => (w: World) => {
      w.s.petPoint.set(...point)
      startPet(w.s, zone, w.s.petPoint, 0)
      w.input.petting = true
      w.s.petLast = 1e9
    }

    it('sniffs with its nose down and its head half turned, while idle and still', () => {
      const s = final((w) => (w.s.sniffT = 10))
      expect(s.pitch.x).toBeCloseTo(0.62, 2)
      expect(s.yaw.x).toBeCloseTo(Math.atan2(0.4, 1) * 0.4, 2)
    })

    it.each([
      ['moving', (w: World) => (w.input.motion.active = true)],
      ['busy', (w: World) => (w.input.fetch.task = 'wait')],
    ])('does not sniff while %s', (_, set) => {
      const s = final((w) => {
        w.s.sniffT = 10
        set(w)
      })
      expect(s.pitch.x).not.toBeCloseTo(0.62, 1)
    })

    it('lowers its head into a stroke on its chest, and lifts its muzzle', () => {
      expect(final(petAt('chest', [0, 0.62, 2])).pitch.x).toBeCloseTo(-0.4, 2)
      expect(final(petAt('muzzle', [0, 0.62, 2])).pitch.x).toBeCloseTo(0.15, 2)
      expect(final(petAt('muzzle', [0, -2, 2])).pitch.x).toBeGreaterThan(0.3)
    })

    it('puts its nose down and straight to grab the ball', () => {
      const s = final((w) => (w.input.fetch.task = 'grab'))
      expect(s.pitch.x).toBeCloseTo(1.35, 2)
      expect(s.yaw.x).toBeCloseTo(0, 2)
    })

    it('eats straight ahead with its head bobbing about 0.9', () => {
      const s = final((w) => (w.input.routine = 'eating'), [0.2, 0.62, 0.43])
      expect(s.yaw.x).toBeCloseTo(0, 2)
      expect(s.pitch.x).toBeGreaterThan(0.8)
    })

    it('splashes with a muddy nod, the head less turned than it is', () => {
      const s = final((w) => (w.input.routine = 'splashing'), [0.2, 0.62, 0.43])
      expect(s.pitch.x).toBeGreaterThan(0.65)
      expect(s.yaw.x).toBeCloseTo(-1.1 * 0.3, 2)
    })

    it.each([
      ['eating', 0.9, 0.07, 1.3],
      ['splashing', 0.75, 0.08, 2.2],
    ] as const)('%s, its head dips %f and bobs by %f at %f Hz', (routine, pitch, amp, hz) => {
      const first = (t: number) => {
        const w = calm()
        w.input.routine = routine
        stepAt(w, t)
        return w.s.pitch.v / (55 * DT)
      }
      expect(first(1 / (4 * hz))).toBeCloseTo(pitch + amp, 6)
      expect(first(3 / (4 * hz))).toBeCloseTo(pitch - amp, 6)
      expect(first(1 / (8 * hz))).toBeCloseTo(pitch + amp * Math.SQRT1_2, 6)
    })

    it('digs with its head down at the hole', () => {
      const s = final((w) => setPose(w.input.motion, 'dig'))
      expect(s.pitch.x).toBeCloseTo(DIG.pitch, 2)
      expect(s.yaw.x).toBeCloseTo(0, 2)
    })

    it.each([
      [0.4, -1],
      [-0.4, 1],
      [0, -1],
    ])('looks away from where it would look (%f) when it minds the rubbing', (cx, yaw) => {
      const s = final((w) => {
        w.input.camera.set(cx, 0.62, 1.43)
        w.s.lookAwayT = 100
      })
      expect(s.yaw.x).toBeCloseTo(yaw, 2)
    })
  })
})

describe('bath reactions', () => {
  const scrub = (touched: boolean): BehaviourInput['bath'] => ({ phase: 'scrub', t: 0, touched })
  const withBath = (bath: number): Persona => ({ ...BREEDS.dorado.defaultPersona, bath })

  it('starts out not having been rubbed, so the first rub is the start of one', () => {
    const w = calm(withBath(0.1))
    w.input.bath = scrub(true)
    run(w, 1)
    expect(w.s.lookAwayT).toBeCloseTo(0.9 - DT, 9)
    expect(w.s.bathRubbed).toBe(true)
  })

  it.each([
    [0.4, false, false],
    [0.39, true, false],
    [0.25, true, false],
    [0.24, true, true],
  ])('a puppy %f fond of the bath looks away: %s, wriggles: %s', (bath, away, wriggles) => {
    const w = calm(withBath(bath))
    w.input.bath = scrub(true)
    run(w, 1)
    expect(w.s.lookAwayT > 0).toBe(away)
    expect(w.s.wriggleT > 0).toBe(wriggles)
    if (wriggles) expect(w.s.wriggleT).toBeCloseTo(0.8 - DT, 9)
  })

  it('only the start of the rubbing makes it look away, not the rest of it', () => {
    const w = calm(withBath(0.1))
    w.input.bath = scrub(true)
    run(w, 90)
    expect(w.s.lookAwayT).toBe(0)
    expect(w.s.wriggleT).toBe(0)
    w.input.bath = scrub(false)
    run(w, 1)
    w.input.bath = scrub(true)
    run(w, 1)
    expect(w.s.lookAwayT).toBeGreaterThan(0.8)
  })

  it('does not mind being rubbed once the bath is over', () => {
    const w = calm(withBath(0.1))
    w.input.bath = { phase: 'off', t: 0, touched: true }
    run(w, 30)
    expect(w.s.lookAwayT).toBe(0)
    expect(w.s.earsBack).toBe(0)
  })

  it.each([
    [0.39, 1],
    [0.4, 0],
  ])('in the bath, a puppy %f fond of it puts its ears back: %f', (bath, back) => {
    const w = calm(withBath(bath))
    w.input.bath = scrub(false)
    run(w, 120)
    expect(w.s.earsBack).toBeCloseTo(back, 2)
  })

  it('pins its ears back at the rate of 6 a second and lets them up again', () => {
    const w = calm(withBath(0))
    w.input.bath = scrub(false)
    run(w, 10)
    expect(w.s.earsBack).toBeCloseTo(1 - Math.exp(-6 * 10 * DT), 9)
    w.input.bath = undefined
    run(w, 120)
    expect(w.s.earsBack).toBeCloseTo(0, 2)
  })

  it('wriggles its body at 4 Hz, fading over 0.8 s', () => {
    const roll = (left: number) => {
      const w = calm(withBath(0.5))
      w.s.wriggleT = left + DT
      return stepAt(w, 1 / 32).spine[2]
    }
    expect(roll(0.8)).toBeCloseTo(0.07 * Math.SQRT1_2, 5)
    expect(roll(0.4)).toBeCloseTo(0.035 * Math.SQRT1_2, 5)
    expect(roll(0)).toBe(0)
  })

  it.each([
    [0.5, 1, 0, 0.02],
    [0.1, 1, 0, 0.036],
    [0.25, 1, 0, 0.02],
    [0.24, 1, 0, 0.036],
    [0.5, 0.45, 0, 0.01],
    [0.5, 1, 0.5, 0.01],
    [0.5, 0.3, 0, 0],
  ])(
    'a puppy %f fond of the bath, wet %f, %f asleep: trembles %f at 12 Hz',
    (bath, wet, sleepW, roll) => {
      const w = calm(withBath(bath))
      w.input.wet = wet
      w.input.motion.sleepW = sleepW
      expect(stepAt(w, 1 / 48).spine[2]).toBeCloseTo(roll, 5)
    },
  )

  describe('shaking itself dry', () => {
    const shaking = (t: number) => {
      const w = calm()
      w.input.bath = { phase: 'shake', t, touched: false }
      w.input.wet = 1
      return stepAt(w, t)
    }

    it.each([
      [0.3, -Math.sin(0.4 * Math.PI) * 0.5],
      [1 / 36, 0.5 * sm(0, 0.12, 1 / 36)],
      [1.14, 0.5 * Math.sin(2 * Math.PI * 9 * 1.14) * 0.5],
      [1.2, 0],
    ])('at %f s into the shake it rolls %f', (t, roll) => {
      expect(shaking(t).spine[2]).toBeCloseTo(roll, 6)
    })

    it('does not tremble while it shakes', () => {
      expect(shaking(1 / 18).spine[2]).toBeCloseTo(
        0.5 * Math.sin(2 * Math.PI * 9 * (1 / 18)) * sm(0, 0.12, 1 / 18),
        6,
      )
    })

    it('starts the shake at its first instant, not trembling nor settling', () => {
      const w = calm()
      w.input.bath = { phase: 'shake', t: 0, touched: false }
      w.input.wet = 1
      w.s.shakeRoll = 0.4
      expect(stepAt(w, 1 / 48).spine[2]).toBe(0)
    })

    it('settles back at 10 a second once the shake is cut short', () => {
      const w = calm()
      w.s.shakeRoll = 0.4
      run(w, 3)
      expect(w.s.shakeRoll).toBeCloseTo(0.4 * Math.exp(-10 * 3 * DT), 9)
    })

    it('swings its floppy ears with the shaking', () => {
      const w = calm()
      w.s.shakeRoll = 0.4
      run(w, 1)
      expect(w.s.ears[0]!.v).toBeGreaterThan(0.15)
    })
  })
})

describe('mood, breathing and wagging', () => {
  it.each([
    ['alone', 'free', false, 0.5 - 0.012],
    ['busy with the ball', 'wait', false, 0.5],
    ['being petted', 'free', true, 0.5],
  ] as const)('%s, its mood sinks to %f a second', (_, task, petting, mood) => {
    const w = calm(undefined, task)
    w.s.happy = 0.5
    if (petting) {
      startPet(w.s, 'chest', new THREE.Vector3(), 0)
      w.input.petting = true
    }
    run(w, 60, DT, (now) => petting && movePet(w.s, 'chest', new THREE.Vector3(), now, 0))
    expect(w.s.happy).toBeCloseTo(mood, 6)
  })

  it('never sinks below 0.12', () => {
    const w = calm()
    w.s.happy = 0.12
    run(w, 600)
    expect(w.s.happy).toBe(0.12)
  })

  it('is gladder rubbed in a bath it likes by up to 0.08 a second, and no more than 1', () => {
    const w = calm({ ...BREEDS.dorado.defaultPersona, bath: 1 }, 'wait')
    w.s.happy = 0.5
    w.input.bath = { phase: 'scrub', t: 0, touched: true }
    run(w, 60)
    expect(w.s.happy).toBeCloseTo(0.58, 6)
    w.s.happy = 0.99
    run(w, 60)
    expect(w.s.happy).toBe(1)
  })

  it.each([
    [1, 0.12],
    [0, 0.03],
  ])(
    'is gladder brushed by a puppy %f cuddly by %f a second, and no more than 1',
    (cuddly, gain) => {
      const w = calm({ ...BREEDS.dorado.defaultPersona, cuddly }, 'wait')
      w.s.happy = 0.5
      w.input.brush = { touched: true, side: 1 }
      run(w, 60)
      expect(w.s.happy).toBeCloseTo(0.5 + gain, 6)
      w.s.happy = 0.99
      run(w, 60)
      expect(w.s.happy).toBe(1)
    },
  )

  it.each([
    [0.7, 0, false, 1],
    [0.62, 0, false, 0],
    [0.63, 0, false, 1],
    [0.3, 0.51, false, 1],
    [0.3, 0.5, false, 0],
    [1, 1, true, 0],
  ])('at mood %f and effort %f, asleep %s, it pants: %f', (happy, k, asleep, pants) => {
    const w = calm(undefined, 'wait')
    w.s.happy = happy
    w.input.body = { ...STILL, k }
    if (asleep) setPose(w.input.motion, 'sleep')
    run(w, 1)
    expect(w.s.pant).toBeCloseTo(pants === 1 ? 1 - Math.exp(-2 * DT) : 0, 9)
  })

  it('breathes faster panting and slower asleep', () => {
    const breath = (sleepW: number) => {
      const w = calm()
      w.s.pant = 1
      w.s.happy = 0.9
      w.input.motion.sleepW = sleepW
      run(w, 1)
      return w.s.breath
    }
    expect(breath(0)).toBeCloseTo(DT * (1.6 + 6.5), 9)
    expect(breath(0.5)).toBeCloseTo(DT * (1.6 + 6.5 + (SLEEP.breath - 1.6 - 6.5) * 0.5), 9)
  })

  it.each([0, 1])('rises and falls the chest with the breath, panting %f', (pant) => {
    const w = calm()
    w.s.pant = pant
    w.s.happy = pant ? 0.9 : 0.3
    w.s.breath = 1.2
    const pose = run(w, 1)
    expect(pose.chestDy).toBeCloseTo(Math.sin(w.s.breath) * (0.0035 - w.s.pant * 0.0015), 9)
  })

  it.each([
    [0.5, 0.5, 0.95],
    [0.5, 0, 0.7],
    [0.9, 1, 1.2],
  ])('wags at mood %f and energy %f, %f times its beat', (happy, energy, scale) => {
    const w = calm({ ...BREEDS.dorado.defaultPersona, energy }, 'wait')
    w.s.happy = happy
    run(w, 1)
    expect(w.s.wag).toBeCloseTo(DT * (4.5 + 11 * happy) * scale, 9)
  })
})

describe('tilting its head', () => {
  it.each([
    [0, 0.24],
    [1, 0.24],
    [3, -0.24],
  ])('begging at %f s, it tips its head to %f and perks up', (t, tilt) => {
    const w = calm()
    w.input.routine = 'begging'
    stepAt(w, t)
    expect(w.s.tilt).toBe(tilt)
    expect(w.s.tiltT).toBeCloseTo(0.2 - DT, 9)
    expect(w.s.perk).toBeCloseTo(0.5 - 0.8 * DT, 9)
  })

  it('keeps a longer tilt and a keener perk it already has', () => {
    const w = calm()
    w.input.routine = 'begging'
    w.s.tiltT = 3
    w.s.perk = 1
    stepAt(w, 1)
    expect(w.s.tiltT).toBeCloseTo(3 - DT, 9)
    expect(w.s.perk).toBeCloseTo(1 - 0.8 * DT, 9)
  })

  it('holds a tilt while it lasts and straightens up when it ends', () => {
    const w = calm()
    w.s.tilt = 0.3
    w.s.tiltT = 1.5 * DT
    run(w, 1)
    expect(w.s.tilt).toBe(0.3)
    run(w, 1)
    expect(w.s.tilt).toBe(0)
    expect(w.s.tiltT).toBe(0)
  })

  it('puzzles with a tilt one way or the other, perking up', () => {
    const left = world().s,
      right = world().s
    puzzle(left, () => 0.49)
    puzzle(right, () => 0.5)
    expect(left.tilt).toBe(0.38)
    expect(right.tilt).toBe(-0.38)
    expect(left.tiltT).toBe(1.4)
    expect(left.perk).toBe(1)
  })

  it('tips its head to the roll, more at the head than at the neck, and not asleep', () => {
    const roll = (sleepW: number) => {
      const w = calm()
      w.s.tilt = 0.3
      w.s.tiltT = 100
      w.input.motion.sleepW = sleepW
      return run(w, 180)
    }
    expect(roll(0).neck[2]).toBeCloseTo(0.09, 2)
    expect(roll(0).head[2]).toBeCloseTo(0.21, 2)
    expect(roll(1).neck[2]).toBeCloseTo(0, 5)
    expect(roll(1).head[2]).toBeCloseTo(0, 5)
  })
})

describe('eyes and mouth', () => {
  it.each([
    [0.9 * DT, true],
    [DT, true],
    [1.1 * DT, false],
  ])('blinks when its timer (%f) runs out: %s', (timer, blinks) => {
    const w = calm()
    w.s.blinkT = timer
    w.input.random = scripted([0.5])
    const pose = run(w, 1)
    expect(w.s.blink > 0).toBe(blinks)
    if (blinks) {
      expect(w.s.blink).toBeCloseTo(0.14 - DT, 9)
      expect(w.s.blinkT).toBeCloseTo(1.8 + 0.5 * 4.5, 9)
      expect(pose.lid).toBeCloseTo(
        LID_OPEN + (LID_SHUT - LID_OPEN) * Math.sin(Math.PI * (DT / 0.14)),
        6,
      )
    }
  })

  it('shuts its lids in a blink and opens them again', () => {
    const w = calm()
    w.s.blink = 0.07 + DT
    expect(run(w, 1).lid).toBeCloseTo(LID_SHUT, 5)
    expect(run(calm(), 1).lid).toBeCloseTo(LID_OPEN, 9)
  })

  it('glances about every 0.4 to 1.6 s', () => {
    const w = calm()
    w.input.random = scripted([0.25, 0.75, 0.25])
    const pose = run(w, 1)
    expect(w.s.saccT).toBeCloseTo(0.4 + 0.25 * 1.2, 9)
    expect(pose.sacc.x).toBeCloseTo(0.015, 9)
    expect(pose.sacc.y).toBeCloseTo(-0.01, 9)
  })

  it('glances again as the timer runs out', () => {
    const w = calm()
    w.s.saccT = DT
    w.input.random = scripted([0.25, 0.75, 0.25])
    run(w, 1)
    expect(w.s.sacc.x).toBeCloseTo(0.015, 9)
  })

  it('yawns wide with its eyes shut, then closes its mouth', () => {
    const w = calm()
    yawn(w.s)
    let jaw = 0,
      lid = -Infinity
    for (let f = 0; f < 120; f++) {
      const pose = run(w, 1)
      jaw = Math.max(jaw, pose.jaw)
      lid = Math.max(lid, pose.lid)
    }
    expect(jaw).toBeGreaterThan(0.15)
    expect(jaw).toBeLessThan(0.2)
    expect(lid).toBeCloseTo(LID_OPEN + (LID_SHUT - LID_OPEN) * 0.85, 1)
    expect(w.s.yawnT).toBe(0)
    expect(w.s.yawnEyes).toBe(0)
    expect(run(w, 60).jaw).toBeCloseTo(0, 3)
  })

  it('opens its mouth and shuts its eyes as far as the yawn has come', () => {
    const w = calm()
    w.s.yawnT = 1.62 + DT
    const pose = run(w, 1)
    const wide = Math.sin(0.1 * Math.PI) ** 2
    expect(w.s.yawnEyes).toBeCloseTo(wide * 0.85, 9)
    expect(pose.jaw).toBeCloseTo(wide * 0.2 * (1 - Math.exp(-10 * DT)), 9)
  })

  it.each([
    [1 / 3, 0],
    [1 / 6, 0.12],
  ])('eating at %f s, its jaw is closing on %f', (t, jaw) => {
    const w = calm()
    w.input.routine = 'eating'
    expect(stepAt(w, t).jaw).toBeCloseTo(jaw * (1 - Math.exp(-60 * DT)), 9)
  })

  it('chatters waiting for the ball', () => {
    const jaws = (task: FetchTask) => {
      const w = calm(undefined, task)
      return Array.from({ length: 60 }, () => run(w, 1).jaw)
    }
    expect(Math.max(...jaws('wait'))).toBeGreaterThan(0.025)
    expect(Math.max(...jaws('wait'))).toBeLessThanOrEqual(0.04)
    expect(Math.max(...jaws('free'))).toBe(0)
  })

  it.each([
    ['holding the ball', (w: World) => (w.input.fetch.holding = true)],
    ['grabbing it', (w: World) => (w.input.fetch.task = 'grab')],
  ])('closes its mouth on the toy, %s', (_, set) => {
    const w = calm()
    set(w)
    expect(run(w, 120).jaw).toBeCloseTo(0.12, 2)
  })

  it('pants with its tongue out, not holding the ball or eating', () => {
    const tongue = (set: (w: World) => void) => {
      const w = calm()
      w.s.pant = 0.55
      w.s.happy = 0.9
      set(w)
      const pose = run(w, 1)
      return { pose, pant: w.s.pant, breath: w.s.breath }
    }
    const panting = tongue(() => {})
    expect(panting.pose.tongue).toBeCloseTo(
      sm(0.3, 0.8, panting.pant) * (0.88 + 0.12 * Math.sin(panting.breath)),
      9,
    )
    expect(panting.pose.tongue).toBeGreaterThan(0.3)
    expect(tongue((w) => (w.input.fetch.holding = true)).pose.tongue).toBe(0)
    expect(tongue((w) => (w.input.routine = 'eating')).pose.tongue).toBe(0)
  })

  it('pants its jaw with the breath', () => {
    const w = calm()
    w.s.pant = 1
    w.s.happy = 0.9
    w.s.breath = 1.2
    const pose = run(w, 1)
    const jawT = w.s.pant * (0.04 + 0.01 * Math.sin(w.s.breath))
    expect(pose.jaw).toBeCloseTo(jawT * (1 - Math.exp(-10 * DT)), 6)
  })
})

describe('the body', () => {
  /** A puppy straight at its camera, its body set as `set` says, a frame on. */
  const posed = (set: (w: World) => void, breed: keyof typeof BREEDS = 'dorado') => {
    const w = calm(undefined, 'wait', breed)
    w.input.camera.set(0, 0.62, 3)
    w.input.ball.pos.set(0, 0.62, 3)
    set(w)
    const pose = run(w, 1)
    return { w, pose, br: Math.sin(w.s.breath) }
  }

  it('turns its neck and head with its gaze and levels them against the body pitch', () => {
    const { w, pose, br } = posed((w) => {
      w.input.body = { y: 0, pitch: 0.2, roll: 0, k: 0 }
      w.input.motion.bellyW = 0.3
      w.input.motion.sleepW = 0.4
      w.input.motion.sleepSide = -1
      w.s.pitch.x = 0.5
      w.s.yaw.x = 0.6
      w.s.roll.x = 0.1
    })
    const { s } = w
    const aw = 0.6,
      sw = 0.4,
      bw = 0.3
    expect(pose.neck[0]).toBeCloseTo(
      (s.pitch.x * 0.4 - 0.2 * NECK_LEVEL) * aw + br * 0.01 + 1.05 * bw + SLEEP.neck[0] * sw,
      9,
    )
    expect(pose.neck[1]).toBeCloseTo(s.yaw.x * 0.35 * (1 - bw) * aw + SLEEP.neck[1] * -1 * sw, 9)
    expect(pose.neck[2]).toBeCloseTo(s.roll.x * 0.3 * aw, 9)
    expect(pose.head[0]).toBeCloseTo(
      (s.pitch.x * 0.6 * (1 - bw) - 0.2 * HEAD_LEVEL) * aw + SLEEP.head[0] * sw,
      9,
    )
    expect(pose.head[1]).toBeCloseTo(
      (s.yaw.x * 0.6 * (1 - bw) + 0.55 * bw) * aw + SLEEP.head[1] * -1 * sw,
      9,
    )
    expect(pose.head[2]).toBeCloseTo(s.roll.x * 0.7 * aw, 9)
  })

  it.each([
    [true, false, 0.025],
    [true, true, 0],
    [false, false, 0],
  ])('sniffing %s while moving %s, it nods its head by up to %f', (sniffing, active, nod) => {
    const { pose, w } = posed((w) => {
      w.s.sniffT = sniffing ? 10 : 0
      w.input.motion.active = active
    })
    expect(pose.head[0] - w.s.pitch.x * 0.6).toBeCloseTo(Math.sin(w.input.now * 15) * nod, 9)
  })

  it('sets its spine by the body, the pose and the roll in the mud', () => {
    const { w, pose } = posed((w) => {
      w.input.body = { y: 0.1, pitch: 0.3, roll: 0.2, k: 0 }
      w.input.motion.fk = 0.25
      w.input.motion.bellyW = 0.5
      w.input.motion.poseY = 0.4
      w.s.yaw.x = 0.5
    })
    expect(pose.spine[0]).toBeCloseTo(0.3 * 0.75, 9)
    expect(pose.spine[1]).toBeCloseTo(w.s.yaw.x * 0.08 * 0.75, 9)
    expect(pose.spine[2]).toBeCloseTo(0.2 * 0.75 + 0.5 * 2.7, 9)
    expect(pose.spineDy).toBeCloseTo(0.1 * 0.75 + 0.4 * 0.25, 9)
  })

  it.each([
    [0, 1.45],
    [1 / (2 * 1.4), 1.45 + 0.75],
    [1 / 1.4, 1.45],
  ])('rolling in the mud at %f s it lies %f on its side', (poseT, roll) => {
    const { pose } = posed((w) => {
      w.input.motion.rollW = 1
      w.input.motion.poseT = poseT
    })
    expect(pose.spine[2]).toBeCloseTo(roll, 5)
  })

  it('scrapes its front paws in turn at 3 strokes a second', () => {
    const legs = (t: number) => stepAt(calm(), t).digLegs.map((leg) => [...leg])
    expect(legs(0)).toEqual([[...DIG.reach], [...DIG.pull]])
    const half = legs(1 / 6)
    expect(half[0]![0]).toBeCloseTo(DIG.pull[0], 9)
    expect(half[1]![0]).toBeCloseTo(DIG.reach[0], 9)
    const quarter = legs(1 / 12)
    for (const j of [0, 1, 2]) {
      expect(quarter[0]![j]).toBeCloseTo((DIG.reach[j]! + DIG.pull[j]!) / 2, 9)
    }
  })

  it('wiggles its rump with the wag, less running', () => {
    const { w, pose } = posed((w) => {
      w.input.body = { ...STILL, k: 0.25 }
      w.s.happy = 0.9
      w.s.wag = 1
    })
    const amp = 0.1 + 0.62 * w.s.happy
    expect(pose.pelvis[0]).toBe(0)
    expect(pose.pelvis[1]).toBeCloseTo(-amp * 0.1 * Math.sin(w.s.wag) * 0.75, 9)
    expect(pose.pelvis[2]).toBeCloseTo(Math.sin(w.input.now * 0.5) * 0.012, 9)
  })

  describe('its tail', () => {
    const tail = (breed: keyof typeof BREEDS, sleepW = 0) =>
      posed((w) => {
        w.input.body = { y: 0, pitch: 0, roll: 0, k: 0.4 }
        w.input.motion.sit = 0.5
        w.input.motion.fk = 0.5
        w.input.motion.sleepW = sleepW
        w.s.happy = 0.8
        w.s.wag = 2
      }, breed)

    it.each([
      ['dorado', 1],
      ['shiba', 0.45],
    ] as const)('a %s tail wags and curls by %f', (breed, curl) => {
      const { w, pose } = tail(breed)
      const amp = 0.1 + 0.62 * w.s.happy
      const wag = w.s.wag
      expect(pose.tail[0][0]).toBeCloseTo(
        -0.1 * w.s.happy - 0.3 * 0.4 + 0.5 * (0.5 + 0.8 * 0.5) * curl,
        9,
      )
      expect(pose.tail[0][1]).toBeCloseTo(amp * curl * Math.sin(wag), 9)
      expect(pose.tail[1][1]).toBeCloseTo(amp * curl * 0.7 * Math.sin(wag - 0.7), 9)
      expect(pose.tail[2][1]).toBeCloseTo(amp * curl * 0.5 * Math.sin(wag - 1.4), 9)
      expect(pose.tail[0][2]).toBe(0)
      expect(pose.tail[1][0]).toBe(0)
      expect(pose.tail[2][2]).toBe(0)
    })

    it('wraps round the body asleep, wagging no more', () => {
      const { pose } = tail('dorado', 1)
      expect(pose.tail[0][0]).toBeCloseTo(SLEEP.tail[0], 9)
      expect(pose.tail[0][1]).toBeCloseTo(SLEEP.tail[1], 9)
      expect(pose.tail[1][1]).toBeCloseTo(SLEEP.tail[2], 9)
      expect(pose.tail[2][1]).toBeCloseTo(SLEEP.tail[3], 9)
    })
  })
})

describe('its ears', () => {
  const still = (breed: keyof typeof BREEDS, set?: (w: World) => void) => {
    const w = calm(undefined, 'wait', breed)
    w.input.camera.set(0, 0.62, 3)
    w.input.ball.pos.set(0, 0.62, 3)
    w.input.motion.bobAcc = 2
    w.input.body = { ...STILL, k: 0.5 }
    w.s.saccT = Infinity
    set?.(w)
    return w
  }

  it('twitches one ear now and then', () => {
    const twitch = (timer: number, draws: number[]) => {
      const w = still('dorado')
      w.s.twitchT = timer
      w.input.random = scripted(draws)
      run(w, 1)
      return w.s
    }
    const right = twitch(DT, [0.5, 0.5])
    expect(right.twitch).toBeCloseTo(0.25 - DT, 9)
    expect(right.twitchSide).toBe(1)
    expect(right.twitchT).toBeCloseTo(3 + 0.5 * 5, 9)
    expect(twitch(0.5 * DT, [0.5, 0.49]).twitchSide).toBe(0)
    expect(twitch(1.5 * DT, [0.5, 0.5]).twitch).toBe(0)
  })

  it('lifts only the twitching floppy ear', () => {
    const w = still('dorado')
    w.s.twitch = 0.125 + DT
    w.s.twitchSide = 0
    w.input.body = STILL
    w.input.motion.bobAcc = 0
    run(w, 1)
    expect(w.s.ears[0]!.v).toBeCloseTo(0.08 * 70 * DT, 9)
    expect(w.s.ears[1]!.v).toBe(0)
  })

  it('swings a floppy ear with the run, folding the tip', () => {
    const w = still('dorado')
    run(w, 1)
    const [st] = w.s.ears
    const v = (0.5 * 0.08 * 70 - 2 * 0.003) * DT
    expect(st!.v).toBeCloseTo(v, 9)
    expect(st!.a).toBeCloseTo(v * DT, 9)
    const tv = (-v * 0.9 - 2 * 0.006) * DT
    expect(st!.tv).toBeCloseTo(tv, 9)
    expect(st!.ta).toBeCloseTo(tv * DT, 9)
  })

  it('has a floppy ear fall back by its base and tip', () => {
    const w = still('dorado', (w) => {
      w.s.perk = 0.5 + 0.8 * DT
      w.s.earsBack = 0
      w.s.breath = 1
      w.s.ears[0]!.ta = 0.4
    })
    const pose = run(w, 1)
    const ear = w.s.ears[0]!
    const side = w.rig.earSides[0]!
    expect(pose.ears[0]!.base[0]).toBeCloseTo(
      -0.5 * 0.06 + Math.sin(w.s.breath) * 0.006 - 0.5 * 0.1,
      9,
    )
    expect(pose.ears[0]!.base[2]).toBeCloseTo(side * ear.a, 9)
    expect(pose.ears[0]!.tip[0]).toBeCloseTo(-0.5 * 0.15 - Math.abs(ear.ta) * 0.3, 9)
    expect(pose.ears[0]!.tip[2]).toBeCloseTo(side * ear.ta, 9)
  })

  it('keeps a floppy tip within 0.6 rad', () => {
    const w = still('dorado', (w) => {
      w.s.ears[0]!.ta = 5
      w.s.ears[1]!.ta = -5
    })
    run(w, 1)
    expect(w.s.ears[0]!.ta).toBeLessThanOrEqual(0.6)
    expect(w.s.ears[1]!.ta).toBeGreaterThanOrEqual(-0.6)
  })

  it('lays a floppy ear back with the bath it minds', () => {
    const w = still('dorado', (w) => {
      w.s.earsBack = 1
      w.input.body = STILL
    })
    expect(run(w, 1).ears[0]!.base[0]).toBeCloseTo(
      -0.35 * w.s.earsBack + Math.sin(w.s.breath) * 0.006,
      9,
    )
  })

  it('lifts a floppy ear when its head is stroked', () => {
    const w = still('dorado', (w) => {
      w.input.body = STILL
      w.input.motion.bobAcc = 0
      startPet(w.s, 'head', new THREE.Vector3(), 0)
      w.input.petting = true
    })
    run(w, 1)
    expect(w.s.ears[0]!.v).toBeCloseTo(0.06 * 70 * DT, 9)
  })

  it('springs a floppy ear to its target, the tip trailing behind', () => {
    const w = still('dorado', (w) => {
      w.s.perk = 0.6 + 0.8 * DT
      w.s.shakeRoll = 0.3
      w.s.twitch = 0.1 + DT
      w.s.twitchSide = 0
      w.s.lastYawV = 0.7
      Object.assign(w.s.ears[0]!, { a: 0.1, v: 0.5, ta: 0.2, tv: -0.3 })
      startPet(w.s, 'head', new THREE.Vector3(), 0)
      w.input.petting = true
    })
    run(w, 1)
    const { perk, twitch, shakeRoll } = w.s
    const side = w.rig.earSides[0]!
    const yawAcc = (0 - 0.7) / DT
    const tgt =
      perk * 0.14 +
      0.06 +
      Math.sin((twitch / 0.25) * Math.PI) * 0.08 +
      0.5 * 0.08 +
      Math.abs(shakeRoll) * 0.5
    const v = 0.5 + ((tgt - 0.1) * 70 - 0.5 * 9 - side * yawAcc * 0.004 - 2 * 0.003) * DT
    const tv = -0.3 + ((0 - 0.2) * 45 + 0.3 * 5 - v * 0.9 - side * yawAcc * 0.005 - 2 * 0.006) * DT
    expect(w.s.ears[0]!.v).toBeCloseTo(v, 9)
    expect(w.s.ears[0]!.a).toBeCloseTo(0.1 + v * DT, 9)
    expect(w.s.ears[0]!.tv).toBeCloseTo(tv, 9)
    expect(w.s.ears[0]!.ta).toBeCloseTo(0.2 + tv * DT, 9)
  })

  describe('an erect ear', () => {
    it('springs to its target, with the head turning', () => {
      const w = still('shiba', (w) => {
        w.s.perk = 0.6 + 0.8 * DT
        w.s.twitch = 0.1 + DT
        w.s.twitchSide = 0
        w.s.earsBack = 0.5
        w.s.lastYawV = 0.7
        Object.assign(w.s.ears[0]!, { a: 0.1, v: 0.5 })
      })
      run(w, 1)
      const side = w.rig.earSides[0]!
      const yawAcc = (0 - 0.7) / DT
      const up = w.s.perk * 0.12 + Math.sin((w.s.twitch / 0.25) * Math.PI) * 0.2 - 0.5 * 0.35
      const tgt = up + (-0.6 - up) * w.s.earsBack
      const v = 0.5 + ((tgt - 0.1) * 120 - 0.5 * 11 - side * yawAcc * 0.004) * DT
      expect(w.s.ears[0]!.v).toBeCloseTo(v, 9)
      expect(w.s.ears[0]!.a).toBeCloseTo(0.1 + v * DT, 9)
    })

    it('perks up with the surprise and flattens running', () => {
      const w = still('shiba', (w) => {
        w.s.perk = 1 + 0.8 * DT
        w.s.twitch = 0.125 + DT
        w.s.twitchSide = 1
      })
      const pose = run(w, 1)
      const up0 = 1 * 0.12 - 0.5 * 0.35,
        up1 = 1 * 0.12 + 0.2 - 0.5 * 0.35
      expect(w.s.ears[0]!.v).toBeCloseTo(up0 * 120 * DT, 9)
      expect(w.s.ears[1]!.v).toBeCloseTo(up1 * 120 * DT, 9)
      expect(w.s.ears[0]!.a).toBeCloseTo(w.s.ears[0]!.v * DT, 9)
      expect(pose.ears[0]!.base[2]).toBe(0)
      expect(pose.ears[0]!.tip).toEqual([0, 0, 0])
    })

    it('pins itself back when stroked or bathed', () => {
      const stroked = still('shiba', (w) => {
        startPet(w.s, 'ears', new THREE.Vector3(), 0)
        w.input.petting = true
      })
      const pose = run(stroked, 1)
      expect(stroked.s.ears[0]!.v).toBeCloseTo(-0.6 * 120 * DT, 9)
      expect(pose.ears[0]!.base[2]).toBeCloseTo(stroked.rig.earSides[0]! * 0.18, 9)
      const bathed = still('shiba', (w) => (w.s.earsBack = 1))
      run(bathed, 1)
      const up = -0.5 * 0.35
      expect(bathed.s.ears[0]!.v).toBeCloseTo((up + (-0.6 - up) * bathed.s.earsBack) * 120 * DT, 9)
    })

    it('swings with the head turning', () => {
      const w = still('shiba', (w) => {
        w.input.body = STILL
        w.input.camera.set(2, 0.62, 3)
        w.input.ball.pos.set(2, 0.62, 3)
      })
      run(w, 1)
      const yawAcc = w.s.yaw.v / Math.max(DT, 1e-3)
      expect(w.s.ears[0]!.v).toBeCloseTo((0 - w.rig.earSides[0]! * yawAcc * 0.004) * DT, 9)
    })
  })
})

describe('pickHint', () => {
  const hint = (
    prev: HintKey,
    {
      task = 'free',
      holding = false,
      pose = 'stand',
      zone = null,
      scratch = 0,
      sincePet = 0,
    }: {
      task?: FetchTask
      holding?: boolean
      pose?: MotionState['pose']
      zone?: ZoneId | null
      scratch?: number
      sincePet?: number
    },
  ) => {
    const fetch = createFetchState(),
      motion = createMotionState()
    fetch.task = task
    fetch.holding = holding
    motion.pose = pose
    return pickHint(prev, { fetch, motion, zone, scratch, sincePet })
  }

  it.each<[string, HintKey, Parameters<typeof hint>[1], HintKey]>([
    ['waiting for the ball', 'idle', { task: 'wait', pose: 'sit' }, 'wait'],
    ['asleep', 'idle', { pose: 'sleep', sincePet: 9 }, 'sleep'],
    ['sitting', 'idle', { pose: 'sit' }, 'sit'],
    ['lying', 'idle', { pose: 'lie' }, 'lie'],
    ['belly up', 'idle', { pose: 'belly' }, 'belly-up'],
    ['stroked sitting', 'idle', { pose: 'sit', zone: 'chest' }, 'chest'],
    ['rolling in the mud', 'idle', { pose: 'roll' }, 'idle'],
    ['digging in the mud', 'idle', { pose: 'dig' }, 'idle'],
    ['chasing', 'idle', { task: 'chase' }, 'chase'],
    ['grabbing', 'idle', { task: 'grab' }, 'chase'],
    ['pursuing', 'idle', { task: 'pursue' }, 'chase'],
    ['bringing back', 'idle', { task: 'return' }, 'bringing'],
    ['presenting the ball in its mouth', 'idle', { task: 'present', holding: true }, 'bringing'],
    ['having presented it', 'idle', { task: 'present' }, 'done'],
    ['carrying it about', 'chest', { holding: true }, 'chest'],
    ['scratching', 'idle', { zone: 'back', scratch: 0.6 }, 'scratch'],
    ['about to scratch', 'idle', { zone: 'back', scratch: 0.5 }, 'back'],
    ['scratching, but stroked on its belly', 'idle', { zone: 'belly', scratch: 1 }, 'belly'],
    ['stroked', 'idle', { zone: 'ears' }, 'ears'],
    ['left alone a while', 'chest', { sincePet: 2.6 }, 'idle'],
    ['left alone just a while', 'chest', { sincePet: 2.5 }, 'chest'],
    ['left alone after the ball is done', 'done', { sincePet: 9 }, 'done'],
    ['nothing new', 'chest', {}, 'chest'],
  ])('%s: %s', (_, prev, state, expected) => {
    expect(hint(prev, state)).toBe(expected)
  })
})

describe('a new puppy and its rig', () => {
  it('gives the rig the breed, persona, ear sides and the look point', () => {
    const persona = BREEDS.shiba.defaultPersona
    const rig = behaviourRig(BREEDS.shiba, persona, {
      look: [0.1, 0.5, 0.4],
      ears: anatomy(BREEDS.shiba).ears,
    })
    expect(rig.persona).toBe(persona)
    expect(rig.ear).toBe('erect')
    expect(rig.tail).toBe('curl')
    expect(rig.earSides).toEqual(anatomy(BREEDS.shiba).ears.map((e) => e.s))
    expect(rig.earSides.length).toBeGreaterThan(0)
    near(rig.look, 0.1, 0.5, 0.4)
  })

  it('starts with finite ears and a first look at the camera', () => {
    const w = world()
    const pose = stepAt(w, DT)
    for (const ear of pose.ears)
      for (const v of [...ear.base, ...ear.tip]) expect(Number.isFinite(v)).toBe(true)
    near(pose.target, 0.9, 0.9, 2.2)
    expect(pose.zone).toBeNull()
  })
})
