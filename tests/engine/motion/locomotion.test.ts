// @vitest-environment node
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { BREEDS } from '@/domain/breeds'
import { anatomy } from '@/engine/puppy/anatomy'
import { legRigs, type LegRig } from '@/engine/motion/ik'
import {
  createLegStates,
  createMotionState,
  goTo,
  stepLocomotion,
  type LegState,
  type MotionState,
} from '@/engine/motion/locomotion'
import {} from '@/engine/motion/gaits'
import { setPose, stepPoses } from '@/engine/motion/poses'

const rigs = legRigs(anatomy(BREEDS.dorado))
const free = (x: number, z: number): [number, number] => [x, z]
const opts = { happy: 0.5, energy: 0.5, clamp: free, random: () => 0.9 }

function setup() {
  const m = createMotionState()
  return { m, legs: createLegStates(rigs, m) }
}

function run(m: MotionState, legs: LegState[], steps: number, withPoses = false) {
  for (let n = 0; n < steps; n++) {
    if (withPoses) stepPoses(m, 1 / 60)
    stepLocomotion(m, legs, 1 / 60)
  }
}

describe('stepLocomotion', () => {
  it('stops stepping once the puppy has arrived (regression: legs never stopped)', () => {
    const { m, legs } = setup()
    goTo(m, 0.3, 0.3, opts)
    run(m, legs, 600)
    expect(m.active).toBe(false)
    const phase = m.phase
    run(m, legs, 300)
    expect(m.phase).toBe(phase)
  })

  it.each([[0.3, 0.3]])('arrives at (%s, %s) without planted feet sliding', (x, z) => {
    const { m, legs } = setup()
    goTo(m, x, z, opts)
    for (let n = 0; n < 900; n++) {
      const before = legs.map((L) => (L.swinging ? null : L.planted.clone()))
      stepLocomotion(m, legs, 1 / 60)
      legs.forEach((L, i) => {
        const p = before[i]
        if (p && !L.swinging) expect(L.planted.distanceTo(p)).toBeLessThan(1e-3)
      })
    }
    expect(Math.hypot(m.pos.x - x, m.pos.z - z)).toBeLessThan(0.05)
  })
})

describe('goTo', () => {
  it('picks the gait by distance and happiness, and energy can turn a trot into a hop', () => {
    const near = createMotionState()
    goTo(near, 0.2, 0, opts)
    expect(near.next).toBe('walk')
    const mid = createMotionState()
    goTo(mid, 0.6, 0, opts)
    expect(mid.next).toBe('trot')
    const eager = createMotionState()
    goTo(eager, 0.6, 0, { ...opts, energy: 1, random: () => 0.1 })
    expect(eager.next).toBe('hop')
    const happy = createMotionState()
    goTo(happy, 1.2, 0, { ...opts, happy: 0.5 })
    expect(happy.next).toBe('hop')
  })

  it('goes to the clamped point and stands up', () => {
    const m = createMotionState()
    setPose(m, 'lie')
    goTo(m, 5, 5, { ...opts, clamp: () => [1, 2] })
    expect(m.goal?.toArray()).toEqual([1, 0, 2])
    expect(m.pose).toBe('stand')
  })
})

const DT = 1 / 60
/** Four legs at rest under a puppy at the origin, each 0.25 up: sums stay exact. */
const flatLegs = (m: MotionState) =>
  createLegStates(
    [0, 1, 2, 3].map(() => ({ rest: new THREE.Vector3(0, 0.25, 0) }) as LegRig),
    m,
  )
const closeTo = (actual: readonly number[], expected: readonly number[]) =>
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 6))

describe('createMotionState', () => {
  it('starts standing on the spot in a walk, with its legs unbent and planted', () => {
    const m = createMotionState()
    expect(m).toMatchObject({ gait: 'walk', next: 'walk', active: false, pose: 'stand' })
    expect(m.legPose).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ])
    expect(createLegStates(rigs, m).map((L) => L.swinging)).toEqual([false, false, false, false])
    expect(stepLocomotion(m, createLegStates(rigs, m), DT).k).toBe(0)
  })
})

describe('stepLocomotion, when it moves', () => {
  it.each([
    ['moving a little faster than 0.03', { speed: 0.031 }, true],
    ['moving at exactly 0.03', { speed: 0.03 }, false],
    ['turning faster than 0.15', { yawRate: 0.151 }, true],
    ['turning at exactly 0.15', { yawRate: 0.15 }, false],
  ])('is active when %s: %s', (_label, over, active) => {
    const m = Object.assign(createMotionState(), over)
    stepLocomotion(m, flatLegs(m), 0)
    expect(m.active).toBe(active)
  })

  it.each([
    ['a foot further than 0.025 off its rest spot', (L: LegState) => (L.planted.x = 0.03), true],
    ['a foot exactly 0.025 off', (L: LegState) => (L.planted.x = 0.025), false],
  ])('is active with %s: %s', (_label, change, active) => {
    const m = createMotionState()
    const legs = flatLegs(m)
    change(legs[2]!)
    stepLocomotion(m, legs, 0)
    expect(m.active).toBe(active)
  })

  it.each([
    ['a trace of speed', { speed: 0.049 }, 'walk'],
    ['speed of exactly 0.05', { speed: 0.05 }, 'hop'],
  ])('goes back to a walk next with %s: %s', (_label, over, next) => {
    const m = Object.assign(createMotionState(), { next: 'hop' as const }, over)
    stepLocomotion(m, flatLegs(m), 0)
    expect(m.next).toBe(next)
  })

  it.each([
    ['nothing to set it off', {}, undefined, false],
    ['more than 0.03 of speed', { speed: 0.031 }, undefined, true],
    ['exactly 0.03 of speed', { speed: 0.03 }, undefined, false],
    ['more than 0.15 of turn', { yawRate: 0.151 }, undefined, true],
    ['exactly 0.15 of turn', { yawRate: 0.15 }, undefined, false],
  ])('a resting leg in the stride starts a step with %s: %s', (_label, over, off, steps) => {
    // Trotting at phase 0.5, legs 0 and 3 are in the second half of their cycle; leg 0 is mid-step
    const m = Object.assign(createMotionState(), { gait: 'trot' as const, phase: 0.5 }, over)
    const legs = flatLegs(m)
    legs[0]!.swinging = true
    if (off) legs[3]!.planted.x = off
    stepLocomotion(m, legs, 0)
    expect(legs.map((L) => L.swinging)).toEqual([true, false, false, steps])
  })

  it('sets its legs down where they were heading when a step ends, and keeps planted ones put', () => {
    const m = Object.assign(createMotionState(), { gait: 'trot' as const, phase: 0.2 })
    const legs = flatLegs(m)
    legs[0]!.swinging = true
    legs[0]!.land.set(0.1, 0.25, 0.2)
    legs[0]!.pos.set(9, 9, 9)
    legs[3]!.planted.set(0.5, 0.25, 0.5)
    stepLocomotion(m, legs, 0)
    expect(legs[0]!.swinging).toBe(false)
    expect(legs[0]!.planted.toArray()).toEqual([0.1, 0.25, 0.2])
    expect(legs[0]!.pos.toArray()).toEqual([0.1, 0.25, 0.2])
    expect(legs[3]!.planted.toArray()).toEqual([0.5, 0.25, 0.5])
    expect(legs[3]!.pos.toArray()).toEqual([0.5, 0.25, 0.5])
  })

  it.each([['at the end of a stride', 0.99, 'trot']] as const)(
    'changes gait only %s: %s',
    (_label, phase, gait) => {
      const m = Object.assign(createMotionState(), { next: 'trot' as const, phase, speed: 0.3 })
      m.goal = new THREE.Vector3(0, 0, 5)
      stepLocomotion(m, flatLegs(m), DT)
      expect(m.gait).toBe(gait)
    },
  )
})

describe('goTo, by distance and happiness', () => {
  it.each([
    ['0.9 away, on a trot', 0.9, 0.5, 'trot'],
    ['0.95 away, only a little happy', 0.95, 0.45, 'trot'],
    ['exactly 0.4 away', 0.4, 0.7, 'walk'],
    ['a little more than 0.4 away, not very happy', 0.41, 0.6, 'trot'],
    ['a little more than 0.4 away, happy', 0.41, 0.61, 'hop'],
  ])('gets to a goal %s: %s', (_label, dist, happy, gait) => {
    const m = createMotionState()
    goTo(m, dist, 0, { ...opts, happy })
    expect(m.next).toBe(gait)
  })

  it('measures the distance from where it stands', () => {
    const m = createMotionState()
    m.pos.set(-0.5, 0, 0.5)
    goTo(m, 0.1, 0.5, opts)
    expect(m.next).toBe('trot')
  })

  it.each([
    ['trots when the roll is not under half its energy', 0.6, 0.25, 'trot'],
    ['never hops from a walk', 0.2, 0, 'walk'],
  ])('%s', (_label, dist, roll, gait) => {
    const m = createMotionState()
    goTo(m, dist, 0, { ...opts, energy: 0.5, random: () => roll })
    expect(m.next).toBe(gait)
  })

  it.each([
    ['takes up the gait at once when standing', false, 'hop'],
    ['keeps its stride while moving', true, 'walk'],
  ])('%s', (_label, active, gait) => {
    const m = createMotionState()
    m.active = active
    goTo(m, 1.5, 0, opts)
    expect([m.next, m.gait]).toEqual(['hop', gait])
  })

  it('stays as it is when already standing', () => {
    const m = createMotionState()
    m.poseT = 2
    goTo(m, 1, 0, opts)
    expect(m.poseT).toBe(2)
  })
})

describe('stepLocomotion, on its way', () => {
  const walking = (over: Partial<MotionState>, goal: [number, number, number]) => {
    const m = Object.assign(createMotionState(), over)
    m.goal = new THREE.Vector3(...goal)
    return m
  }
  const settle = 1 - Math.exp(-5 * DT)

  it.each([['a lying pose that holds it back', 2, 'trot', 0.4, 0.3]] as const)(
    'aims for the speed of %s',
    (_label, dist, next, fk, speed) => {
      const m = walking({ next, fk }, [0, 0, dist])
      stepLocomotion(m, flatLegs(m), DT)
      expect(m.speed).toBeCloseTo(speed * settle, 9)
    },
  )

  it.each([['exactly 0.04', 0.04, [0, 0, 0.04]]])(
    'has arrived %s from the goal: %s',
    (_label, z, goal) => {
      const m = walking({}, [0, 0, z])
      stepLocomotion(m, flatLegs(m), 0)
      expect(m.goal?.toArray() ?? null).toEqual(goal)
    },
  )

  it.each([
    ['is within 0.06 of it', 0.059, null],
    ['is exactly 0.06 off it', 0.06, 0.06],
  ])('forgets the heading it was given once it %s', (_label, face, left) => {
    const m = Object.assign(createMotionState(), { face })
    stepLocomotion(m, flatLegs(m), 0)
    expect(m.face).toBe(left)
  })

  it.each([
    ['sits down faster than it gets up', 0, 1, 1 - Math.exp(-9 * DT)],
    ['gets up', 1, 0, Math.exp(-4 * DT)],
  ])('%s', (_label, sit, goal, now) => {
    const m = Object.assign(createMotionState(), { sit, sitGoal: goal })
    stepLocomotion(m, flatLegs(m), DT)
    expect(m.sit).toBeCloseTo(now, 9)
  })
})

describe('stepLocomotion, one stride on', () => {
  it.each([
    [
      'hop',
      0.36,
      0.9,
      [-0.038384, 0.0157, -0.022794, 0.861376],
      [
        0.403069, 0.207343, -0.086836, 0.904445, 0.529241, 0.508821, 0, -0.6, -40, 0.397504,
        0.263964,
      ],
      [
        [0.377234, 0.078164, 0.020769, 0.515319, 0.07, 0.213047, 0.037208, 1],
        [0.222043, 0.098602, 0.123391, 0.348732, 0.07, 0.315297, 0.133982, 1],
        [0.237402, 0.143015, -0.234424, 0.238489, 0.11, -0.22858, 0.843659, 1],
        [0.051062, 0.123023, -0.134717, 0.051116, 0.11, -0.133879, 0.940434, 1],
      ],
    ],
    [
      'hop',
      0.9,
      0.9,
      [0.004395, -0.220166, -0.022794, 0.861376],
      [
        0.943069, 0.207343, -0.086836, 0.904445, 0.529241, 0.508821, 0.042779, 1.966744, 40,
        0.397504, 0.263964,
      ],
      [
        [0.425143, 0.089914, 0.087118, 0.426322, 0.07, 0.088751, 0.908176, 1],
        [0.205509, 0.07, 0.113494, 0.205509, 0.07, 0.113494, 0, 0],
        [0.223858, 0.131991, -0.311434, 0.28847, 0.11, -0.10586, 0.101724, 1],
        [0.052527, 0.150877, -0.193473, 0.110641, 0.11, 0.002952, 0.198498, 1],
      ],
    ],
    [
      'trot',
      0.31,
      0.5,
      [-0.041096, -0.099688, -0.018156, 0.68613],
      [
        0.342667, 0.204178, -0.09251, 0.514597, 0.529241, 0.508821, -0.002712, -0.762705, -40,
        0.397504, 0.263964,
      ],
      [
        [0.376673, 0.07, 0.019987, 0.376673, 0.07, 0.019987, 0, 0],
        [0.252949, 0.111762, 0.168296, 0.264434, 0.07, 0.185105, 0.685333, 1],
        [0.223458, 0.151762, -0.26131, 0.223926, 0.11, -0.244057, 0.685333, 1],
        [0.015885, 0.11, -0.215922, 0.015885, 0.11, -0.215922, 0, 0],
      ],
    ],
    [
      'walk',
      0.7,
      0.25,
      [-0.04315, -0.099688, -0.022214, 0.83947],
      [
        0.723785, 0.202045, -0.096334, 0.251841, 0.529241, 0.508821, -0.004766, -0.885959, -40,
        0.397504, 0.263964,
      ],
      [
        [0.414905, 0.077526, 0.046012, 0.415433, 0.07, 0.046371, 0.931013, 1],
        [0.205509, 0.07, 0.113494, 0.205509, 0.07, 0.113494, 0, 0],
        [0.218811, 0.136479, -0.302348, 0.204878, 0.11, -0.23445, 0.273118, 1],
        [0.015885, 0.11, -0.215922, 0.015885, 0.11, -0.215922, 0, 0],
      ],
    ],
  ] as const)(
    'carries a %s from phase %s at speed %s: body, state and feet',
    (gait, phase, speed, body, state, feet) => {
      const m = Object.assign(createMotionState(), {
        pos: new THREE.Vector3(0.2, 0, -0.1),
        heading: 0.5,
        yawRate: 0.3,
        speed,
        gait,
        next: gait,
        phase,
        active: true,
        sit: 0.3,
        bow: 0.2,
        sitGoal: 1,
        bowGoal: 1,
        bob: 0.01,
        bobV: 0.5,
      })
      m.goal = new THREE.Vector3(3, 0, 2)
      const legs = createLegStates(rigs, m)
      legs.forEach((L, i) => {
        L.swinging = i % 2 === 1
        L.planted.x += 0.01 * i
        if (L.swinging) L.from.copy(L.planted)
      })
      const pose = stepLocomotion(m, legs, DT)
      closeTo([pose.y, pose.pitch, pose.roll, pose.k], body)
      closeTo(
        [
          m.phase,
          m.pos.x,
          m.pos.z,
          m.speed,
          m.yawRate,
          m.heading,
          m.bob,
          m.bobV,
          m.bobAcc,
          m.sit,
          m.bow,
        ],
        state,
      )
      legs.forEach((L, i) =>
        closeTo([...L.pos.toArray(), ...L.land.toArray(), L.s, L.swinging ? 1 : 0], feet[i]!),
      )
    },
  )

  it.each([['speeding up the fall', 0.001, -0.07, 0.6]])(
    'the bounce is %s: %s',
    (_label, bob, bobV, acc) => {
      const m = Object.assign(createMotionState(), { bob, bobV })
      stepLocomotion(m, flatLegs(m), DT)
      expect([m.bobV, m.bobAcc]).toEqual([expect.closeTo(-0.06, 9), expect.closeTo(acc, 6)])
    },
  )
})
