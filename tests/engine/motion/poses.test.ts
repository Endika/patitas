// @vitest-environment node
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createMotionState } from '@/engine/motion/locomotion'
import { POSES, POSE_TIME, setPose, stepPoses } from '@/engine/motion/poses'

describe('poses', () => {
  it('sits before lying down, then stands up', () => {
    const m = createMotionState()
    setPose(m, 'sit', 2.5, { pose: 'lie', dur: 6 })
    const at = (t: number) => {
      while (elapsed < t - 1e-9) {
        stepPoses(m, 0.01)
        elapsed += 0.01
      }
      return m.pose
    }
    let elapsed = 0
    expect(at(2.49)).toBe('sit')
    expect(at(2.52)).toBe('lie')
    expect(at(8.49)).toBe('lie')
    expect(at(8.54)).toBe('stand')
  })

  it('keeps the prototype values for the tricks; a roll in the mud lasts 2 s, digging 1.5 s', () => {
    expect(POSE_TIME).toEqual({ sit: 5, lie: 7, belly: 6, roll: 2, dig: 1.5 })
    expect(Object.keys(POSES).sort()).toEqual(['belly', 'lie', 'roll', 'sleep'])
  })

  it('rolls over lying low with the legs blended in, and digs standing', () => {
    const m = createMotionState()
    setPose(m, 'roll')
    for (let n = 0; n < 60; n++) stepPoses(m, 1 / 60)
    expect([m.pose, m.fk > 0.9, m.rollW > 0.9]).toEqual(['roll', true, true])
    for (let n = 0; n < 62; n++) stepPoses(m, 1 / 60)
    expect(m.pose).toBe('stand')
    setPose(m, 'dig')
    for (let n = 0; n < 60; n++) stepPoses(m, 1 / 60)
    expect([m.pose, m.fk < 0.1, m.rollW < 0.1]).toEqual(['dig', true, true])
  })

  it('curls up to sleep from the lying legs and keeps sleeping until stood up', () => {
    expect(POSES.sleep.front).toEqual(POSES.lie.front)
    expect(POSES.sleep.hind).toEqual(POSES.lie.hind)
    const m = createMotionState()
    setPose(m, 'sleep')
    expect(m.poseDur).toBe(Infinity)
    for (let n = 0; n < 60 * 60; n++) stepPoses(m, 1 / 60)
    expect(m.pose).toBe('sleep')
    expect(m.fk).toBeGreaterThan(0.98)
    expect(m.sleepW).toBeGreaterThan(0.98)
    setPose(m, 'stand')
    for (let n = 0; n < 240; n++) stepPoses(m, 1 / 60)
    expect(m.sleepW).toBeLessThan(0.02)
  })

  it.each([
    ['stand', 0],
    ['sit', 5],
    ['lie', 7],
    ['belly', 6],
    ['roll', 2],
    ['dig', 1.5],
    ['sleep', Infinity],
  ] as const)('lasts its own time when %s is set without one', (pose, dur) => {
    const m = createMotionState()
    setPose(m, pose)
    expect(m.poseDur).toBe(dur)
  })

  it('stays standing, timing it, and leaves a pending sit goal alone', () => {
    const m = createMotionState()
    m.sitGoal = 0
    stepPoses(m, 0.01)
    expect([m.pose, m.poseT, m.sitGoal]).toEqual(['stand', 0.01, 0])
  })

  it('drops the goal for any pose but standing', () => {
    const m = createMotionState()
    m.goal = new THREE.Vector3(1, 0, 1)
    setPose(m, 'stand')
    expect(m.goal).not.toBeNull()
    setPose(m, 'sit')
    expect(m.goal).toBeNull()
  })

  it('stands up only after a pose has lasted past its time', () => {
    const m = createMotionState()
    setPose(m, 'sit', 1 / 32)
    stepPoses(m, 1 / 32)
    expect(m.pose).toBe('sit')
    stepPoses(m, 1 / 32)
    expect(m.pose).toBe('stand')
  })

  it.each([
    ['lie', -0.24, [-1.25, -0.25, 0.35], [-1.35, 2.1, -0.9], 0, [0, 0, 0]],
    ['belly', -0.2, [-0.6, 0.3, 1.2], [-0.9, 1.4, -0.6], 0.35, [1, 0, 0]],
    ['roll', -0.2, [-0.8, 0.6, 1], [-0.8, 1.3, -0.5], 0.25, [0, 1, 0]],
    ['sleep', -0.2, [-1.25, -0.25, 0.35], [-1.35, 2.1, -0.9], 0, [0, 0, 1]],
  ] as const)(
    'settles into %s: height, legs, spread and the belly, roll and sleep weights',
    (pose, y, front, hind, spread, [belly, roll, sleep]) => {
      const m = createMotionState()
      setPose(m, pose, Infinity)
      for (let n = 0; n < 240; n++) stepPoses(m, 1 / 60)
      expect(m.poseY).toBeCloseTo(y, 3)
      expect(m.spread).toBeCloseTo(spread, 3)
      expect(m.fk).toBeCloseTo(1, 3)
      m.legPose.forEach((leg, i) =>
        (i < 2 ? front : hind).forEach((v, j) => expect(leg[j]).toBeCloseTo(v, 3)),
      )
      expect([m.bellyW, m.rollW, m.sleepW].map((w) => Math.round(w))).toEqual([belly, roll, sleep])
      expect(m.sitGoal).toBe(0)
    },
  )

  it('lets the lying legs go and sets the sit goal when it sits', () => {
    const m = createMotionState()
    setPose(m, 'lie')
    for (let n = 0; n < 120; n++) stepPoses(m, 1 / 60)
    setPose(m, 'sit', Infinity)
    for (let n = 0; n < 240; n++) stepPoses(m, 1 / 60)
    expect(m.fk).toBeLessThan(0.01)
    expect(m.sitGoal).toBe(1)
  })

  it('clamps a large dt to 1/30 s', () => {
    const m = createMotionState()
    setPose(m, 'sit', 1)
    stepPoses(m, 5)
    expect(m.poseT).toBeCloseTo(1 / 30, 9)
    expect(m.pose).toBe('sit')
  })
})
