// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { createCare, dull, groom, type Care } from '@/domain/care'
import { DIRT_STEP } from '@/engine/puppy/dirt'
import { MAX_TRAVEL, RUB_HOLD, type BathReach } from '@/engine/room/bath-logic'
import { createBrush } from '@/engine/room/brush'
import {
  beginBrush,
  endBrush,
  heartScale,
  HEART_LIFE,
  stepBrush,
  type Brush,
} from '@/engine/room/brush-logic'
import { coatAt, touchAt, type Point } from './coatFixture'

const GRAIN: Point = [0, 0, 1]
/** A unit stroke whose cosine with GRAIN is `c`. */
const along = (c: number): Point => [Math.sqrt(1 - c * c), 0, c]

const care = (over: Partial<Care> = {}): Care => ({ ...createCare(BREEDS.shiba, 0), ...over })

/** A brush in hand, and one step of `travel` along a stroke whose cosine with the grain is `c`. */
function stroke(
  c: number,
  travel = 0.05,
  { cuddly = 0.5, at = [0, 0, 0] as Point, dt = 0.01, b = beginBrush2() } = {},
) {
  const touch = touchAt(at, along(c), travel)
  const coat = coatAt([[0, 0, 0]])
  const out = stepBrush(
    b,
    { coat, touch, grain: touchAt([0, 0, 0], GRAIN).dir, care: care(), cuddly },
    dt,
  )
  return { b, touch, coat, out }
}

function beginBrush2(): Brush {
  const b = createBrush()
  beginBrush(b)
  return b
}

describe('brush in hand', () => {
  it('is picked up and put away, with nothing earned left over', () => {
    const b = createBrush()
    beginBrush(b)
    expect(b.on).toBe(true)
    Object.assign(b, { touched: true, heartAcc: 0.1, hearts: 2 })
    endBrush(b)
    expect(b).toMatchObject({ on: false, touched: false, heartAcc: 0, hearts: 0 })
  })
})

describe('how much a stroke counts', () => {
  it.each([
    [1, 1],
    [0.45, 1],
    [0.175, 0.54],
    [0.12, 0.40384],
    [-0.1, 0.08],
    [-1, 0.08],
  ])('with the grain by %f it counts %f', (c, k) => {
    const { b } = stroke(c, MAX_TRAVEL)
    expect(b.shine).toBeCloseTo(0.25 * MAX_TRAVEL * k, 8)
  })

  it.each([
    [0, 0],
    [0.05, 0.05],
    [1, MAX_TRAVEL],
  ])('a finger that travels %f counts %f of it, and its travel is used up', (travel, used) => {
    const { b, touch } = stroke(1, travel)
    expect(b.shine).toBeCloseTo(0.25 * used, 8)
    expect(touch.travel).toBe(0)
  })

  it.each([
    [0, 0.5 * 0.03 * 0.1],
    [0.5, 1 * 0.03 * 0.1],
    [1, 1.5 * 0.03 * 0.1],
  ])('a puppy of cuddliness %f gains %f happiness', (cuddly, joy) => {
    expect(stroke(1, MAX_TRAVEL, { cuddly }).b.joy).toBeCloseTo(joy, 8)
  })

  it('earns nothing with the brush put away, or without a finger', () => {
    const away = createBrush()
    away.rubT = 0
    const touch = touchAt([0, 0, 0], GRAIN, 0.05)
    const coat = coatAt([[0, 0, 0]])
    const input = { coat, touch, grain: touch.dir, care: care(), cuddly: 0.5 }
    stepBrush(away, input, 0.01)
    expect(away.shine).toBe(0)
    expect(away.touched).toBe(false)
    expect(touch.travel).toBe(0.05)
    const b = beginBrush2()
    stepBrush(b, { ...input, touch: null }, 0.01)
    expect(b.shine).toBe(0)
    expect(b.touched).toBe(false)
  })
})

describe('feeling it', () => {
  it.each([
    [0.175, true],
    [0.12, false],
  ])('a stroke with the grain by %f is felt: %s', (c, felt) => {
    const { b } = stroke(c)
    expect(b.touched).toBe(felt)
    expect(b.rubT).toBe(felt ? 0 : RUB_HOLD + 0.01)
  })

  it.each([
    [0.5, 1],
    [0, 1],
    [-0.5, -1],
  ])('the finger at x %f has the brush on side %f', (x, side) => {
    const b = beginBrush2()
    b.side = 0
    stroke(1, 0.05, { at: [x, 0, 0], b })
    expect(b.side).toBe(side)
  })

  it('stays felt for RUB_HOLD after the last stroke, and not a moment longer', () => {
    const b = beginBrush2()
    const touch = touchAt([0, 0, 0], GRAIN)
    const input = { coat: coatAt([[0, 0, 0]]), touch, grain: touch.dir, care: care(), cuddly: 0.5 }
    b.rubT = RUB_HOLD - 0.125
    stepBrush(b, input, 0.125)
    expect(b.rubT).toBe(RUB_HOLD)
    expect(b.touched).toBe(false)
    b.rubT = RUB_HOLD - 0.125 - 0.01
    stepBrush(b, input, 0.125)
    expect(b.touched).toBe(true)
    stepBrush(b, { ...input, touch: null }, 0.125)
    expect(b.touched).toBe(false)
  })
})

describe('hearts', () => {
  it('one for every HEART_EVERY of travel with the grain, kept between frames', () => {
    const b = beginBrush2()
    stroke(1, 0.1, { b })
    expect([b.hearts, b.heartAcc]).toEqual([0, 0.1])
    stroke(1, 0.1, { b })
    expect(b.hearts).toBe(1)
    expect(b.heartAcc).toBeCloseTo(0, 8)
  })

  it('at most a couple of frames of travel are kept, so a stroke has a few at once', () => {
    const b = beginBrush2()
    b.heartAcc = 0.39
    stroke(1, 0.1, { b })
    expect(b.hearts).toBe(2)
    expect(b.heartAcc).toBeCloseTo(0, 8)
  })

  it('shows where the last one was earned, on its bone', () => {
    const b = beginBrush2()
    b.heartAcc = 0.15
    const { touch } = stroke(1, 0.1, { b, at: [0.1, 0.2, 0.3] })
    expect(b.heartBone).toBe(touch.bone)
    expect(b.heartAt).toEqual(touch.local)
    expect(b.heartAt).not.toBe(touch.local)
  })

  it('keeps the old place while none is earned, and when the stroke is not felt', () => {
    const b = beginBrush2()
    stroke(1, 0.05, { b })
    expect(b.heartBone).toBeNull()
    b.hearts = 1
    stroke(0.12, 0.1, { b })
    expect(b.heartBone).toBeNull()
    expect(b.hearts).toBe(1)
    stroke(1, 0.05, { b, at: [0.3, 0, 0] })
    expect(b.heartBone).not.toBeNull()
  })

  it.each([
    [0, 1e-4],
    [0.06, 0.5],
    [0.5, 1],
    [HEART_LIFE - 0.175, 0.5],
    [HEART_LIFE, 1e-4],
  ])('a heart %f s old shows at %f', (age, scale) => {
    expect(heartScale(age)).toBeCloseTo(scale, 8)
  })
})

describe('dry dirt', () => {
  const reach: BathReach = { bellyY: -5, flankY: 5, back: -5, front: 5, legSwap: 0 }
  const dirty = (wet: number, at: Point, reach?: BathReach) => {
    const touch = touchAt(at, GRAIN, MAX_TRAVEL)
    const coat = coatAt(
      [
        [0, 0, 0],
        [0.1, 0, 0],
        [0.2, 0, 0],
        [-0.2, 0, 0],
      ],
      care({ wet }),
    )
    stepBrush(
      beginBrush2(),
      { coat, touch, reach, grain: touch.dir, care: care({ wet }), cuddly: 0.5 },
      0.01,
    )
    return coat
  }

  it('is knocked off round the finger, the most at the middle, and none from the radius out', () => {
    const coat = dirty(0, [0, 0, 0])
    const [mid, near, edge] = coat.dirt.field
    expect(mid).toBeCloseTo(1 - 3 * MAX_TRAVEL * 0.3, 5)
    expect(near).toBeCloseTo(1 - 3 * MAX_TRAVEL * 0.3 * (1 - 0.1 ** 2 / 0.16 ** 2) ** 2, 5)
    expect(edge).toBe(1)
    expect(coat.dirty).toBe(true)
  })

  it('is left on a wet coat, and does not mark an untouched coat changed', () => {
    expect(dirty(0.1, [0, 0, 0]).dirt.field[0]).toBe(1)
    const far = dirty(0.09, [5, 5, 5])
    expect(far.dirt.field[0]).toBe(1)
    expect(far.dirty).toBe(false)
    expect(dirty(0.09, [0, 0, 0]).dirt.field[0]).toBeLessThan(1)
  })

  it('also where the stroke reaches on the other side', () => {
    const coat = dirty(0, [-0.2, 0, 0], reach)
    expect(coat.dirt.field[3]).toBeLessThan(1)
    expect(coat.dirt.field[2]).toBeLessThan(1)
    expect(dirty(0, [-0.2, 0, 0]).dirt.field[2]).toBe(1)
  })
})

describe('writing to the care', () => {
  const stepOnly = (b: Brush, dt: number, c = care({ shine: 0.5 })) => {
    const touch = touchAt([0, 0, 0], GRAIN)
    return stepBrush(
      b,
      { coat: coatAt([[0, 0, 0]]), touch, grain: touch.dir, care: c, cuddly: 0.5 },
      dt,
    )
  }

  it('hands back the same care until DIRT_STEP of earnings, then writes them', () => {
    const b = beginBrush2()
    const c = care({ shine: 0.5 })
    b.shine = 0.1
    b.joy = 0.02
    expect(stepOnly(b, DIRT_STEP / 2, c)).toBe(c)
    const out = stepOnly(b, DIRT_STEP / 2, c)
    expect(out).toEqual(groom(dull(c, DIRT_STEP), 0.1, 0.02))
    expect([b.shine, b.joy, b.acc]).toEqual([0, 0, 0])
  })

  it.each([
    [0.1, 0],
    [0, 0.02],
  ])('earning only %f shine or %f joy is earning', (shine, joy) => {
    const b = beginBrush2()
    Object.assign(b, { shine, joy })
    const c = care({ shine: 0.5 })
    expect(stepOnly(b, DIRT_STEP, c)).toEqual(groom(dull(c, DIRT_STEP), shine, joy))
  })

  it('with nothing earned, only wears the shine off, every ten seconds', () => {
    const b = beginBrush2()
    const c = care({ shine: 0.5 })
    expect(stepOnly(b, 9.9, c)).toBe(c)
    const out = stepOnly(b, 0.1, c)
    expect(out).toEqual(dull(c, 10))
    expect(out).not.toBe(c)
    expect(b.acc).toBe(0)
  })

  it('leaves a dull, unbrushed coat the same care', () => {
    const c = care({ shine: 0 })
    expect(stepOnly(beginBrush2(), 10, c)).toBe(c)
  })
})
