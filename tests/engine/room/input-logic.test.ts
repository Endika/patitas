// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  classifyGesture,
  pointerMode,
  pushSample,
  swipeVelocity,
  takesRoomTap,
  type GestureInput,
  type Sample,
} from '@/engine/room/input-logic'

/** A straight drag from (x0, y0) to (x1, y1) over `ms`, sampled every 16 ms. */
function drag(x0: number, y0: number, x1: number, y1: number, ms: number): Sample[] {
  const out: Sample[] = []
  for (let t = 0; t <= ms; t += 16) {
    const k = t / ms
    out.push({ x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, t })
  }
  out.push({ x: x1, y: y1, t: ms })
  return out
}

const gesture = (samples: Sample[], over: Partial<GestureInput>) =>
  classifyGesture({
    mode: 'tap',
    down: samples[0]!,
    samples,
    end: samples.at(-1)!,
    onBall: false,
    ground: { x: 0.3, z: 0.6 },
    free: true,
    ...over,
  })

const tap = (over: Partial<GestureInput>) => gesture(drag(200, 400, 203, 404, 90), over)

describe('pointerMode', () => {
  it.each([
    [true, true, 'throw'],
    [false, true, 'pet'],
    [false, false, 'tap'],
  ] as const)('ball in hand %s, on the puppy %s: %s', (ball, puppy, mode) => {
    expect(pointerMode(ball, puppy)).toBe(mode)
  })
})

describe('classifyGesture', () => {
  it('throws from 150 px/s up and no slower', () => {
    const swipe = (vy: number) => gesture(drag(0, 0, 0, -vy, 1000), { mode: 'throw' }).kind
    expect([swipe(150), swipe(151)]).toEqual(['none', 'throw'])
  })

  it('picks up a ball lying on the floor when the tap lands on it', () => {
    expect(tap({ onBall: true })).toEqual({ kind: 'takeBall' })
  })

  it.each([['the floor while the puppy is busy', { free: false }]] as const)(
    'a tap on %s is a puzzled look',
    (_, over) => {
      expect(tap(over)).toEqual({ kind: 'puzzle' })
    },
  )

  it('a stroke is never a tap', () => {
    expect(tap({ mode: 'pet' })).toEqual({ kind: 'none' })
  })

  it('a press that moved 8 px or more is no tap, in any direction', () => {
    const at = (x: number, y: number) => gesture(drag(0, 0, x, y, 90), {}).kind
    expect([at(7, 0), at(8, 0), at(0, 8), at(-8, 0), at(0, -8), at(5, 6)]).toEqual([
      'goTo',
      'none',
      'none',
      'none',
      'none',
      'goTo',
    ])
  })
})

describe('swipeVelocity', () => {
  const end = { x: 100, y: 100, t: 1000 }

  it('takes a sample exactly 250 ms back as too old', () => {
    const samples = [
      { x: 0, y: 0, t: 750 },
      { x: 50, y: 100, t: 800 },
      { x: 50, y: 100, t: 900 },
    ]
    expect(swipeVelocity(samples, end).vx).toBe(50 / 0.2)
  })

  it('falls back to the one before the last when every sample is old', () => {
    const samples = [
      { x: 0, y: 0, t: 0 },
      { x: 10, y: 0, t: 400 },
      { x: 20, y: 0, t: 500 },
    ]
    expect(swipeVelocity(samples, end).vx).toBe(90 / 0.6)
  })

  it('starts from the first sample when all of them are recent', () => {
    const samples = [
      { x: 0, y: 0, t: 900 },
      { x: 10, y: 0, t: 950 },
      { x: 80, y: 0, t: 980 },
    ]
    expect(swipeVelocity(samples, end).vx).toBe(100 / 0.1)
  })
})

describe('takesRoomTap', () => {
  it('is for presses on the floor or on a puppy, not for throws', () => {
    expect(['tap', 'pet', 'throw'].map((m) => takesRoomTap(m as 'tap'))).toEqual([
      true,
      true,
      false,
    ])
  })
})

describe('pushSample', () => {
  it('keeps the last eight samples, oldest first', () => {
    const samples: Sample[] = []
    for (let t = 0; t < 10; t++) pushSample(samples, { x: 0, y: 0, t })
    expect(samples.map((s) => s.t)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
  })
})
