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
    ['a foot further than 0.025 off its rest spot', (L: LegState) => (L.planted.x = 0.03), true],
  ])('is active with %s: %s', (_label, change, active) => {
    const m = createMotionState()
    const legs = flatLegs(m)
    change(legs[2]!)
    stepLocomotion(m, legs, 0)
    expect(m.active).toBe(active)
  })

  it.each([['a trace of speed', { speed: 0.049 }, 'walk']])(
    'goes back to a walk next with %s: %s',
    (_label, over, next) => {
      const m = Object.assign(createMotionState(), { next: 'hop' as const }, over)
      stepLocomotion(m, flatLegs(m), 0)
      expect(m.next).toBe(next)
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

  it.each([['never hops from a walk', 0.2, 0, 'walk']])('%s', (_label, dist, roll, gait) => {
    const m = createMotionState()
    goTo(m, dist, 0, { ...opts, energy: 0.5, random: () => roll })
    expect(m.next).toBe(gait)
  })
})

describe('stepLocomotion, one stride on', () => {
  it.each([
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
})
