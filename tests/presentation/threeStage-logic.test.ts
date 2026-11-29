// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BathPhase } from '@/engine/room/bath'
import type { FetchTask } from '@/engine/motion/fetch'
import {
  awayLong,
  bathCounts,
  bathStep,
  brushEarns,
  careMode,
  comeSpot,
  fetchBusy,
  hundredths,
  noticeFor,
  roomFor,
  sameNeeds,
  sameStatus,
  stroking,
  treatHappiness,
  treatTeaches,
  trickDoubt,
} from '@/presentation/threeStage-logic'
import type { PuppyNeeds, StageStatus } from '@/presentation/roomStage'

const needs = (over: Partial<PuppyNeeds> = {}): PuppyNeeds => ({
  id: 'a',
  name: 'Nube',
  hunger: 0.5,
  energy: 0.5,
  cleanliness: 0.5,
  happiness: 0.5,
  weightKg: 5,
  bowl: 0,
  wet: 0,
  shine: 0.5,
  mode: null,
  bath: null,
  dryer: false,
  health: 'Bien',
  asleep: false,
  reading: null,
  weightStatus: null,
  ...over,
})

const status = (over: Partial<StageStatus> = {}): StageStatus => ({
  hint: 'h',
  ball: { inHand: false, disabled: false },
  notice: null,
  needs: [needs()],
  touched: { id: 'a', count: 1 },
  cleaned: false,
  ...over,
})

const PHASES: BathPhase[] = ['off', 'scrub', 'rinse', 'shake', 'drying']

describe('hundredths', () => {
  it.each([
    [0.123, 0.12],
    [0.125, 0.13],
    [5.239, 5.24],
  ])('rounds %s to %s', (x, y) => {
    expect(hundredths(x)).toBe(y)
  })
})

describe('careMode', () => {
  it.each([
    ['scrub', false, false, 'bath'],
    ['drying', true, true, 'bath'],
    ['off', true, true, 'brush'],
    ['off', false, true, 'weigh'],
    ['off', false, false, null],
  ] as const)('%s, brushing %s, weighing %s: %s', (phase, brush, weigh, mode) => {
    expect(careMode(phase, brush, weigh)).toBe(mode)
  })
})

describe('bathStep', () => {
  it.each(PHASES.map((p, i) => [p, [null, 'scrub', 'rinsed', 'rinsed', 'rinsed'][i]] as const))(
    '%s is %s',
    (phase, step) => {
      expect(bathStep(phase)).toBe(step)
    },
  )
})

describe('bathCounts', () => {
  it('counts from the rinse on, not while still scrubbing', () => {
    expect(PHASES.map(bathCounts)).toEqual([true, false, true, true, true])
  })
})

describe('sameNeeds', () => {
  it('is the same array, or equal needs in order', () => {
    const a = [needs()]
    expect(sameNeeds(a, a)).toBe(true)
    expect(sameNeeds([needs()], [needs()])).toBe(true)
    expect(sameNeeds([], [])).toBe(true)
  })

  it('differs by length, or by any one value of any puppy', () => {
    expect(sameNeeds([needs()], [])).toBe(false)
    expect(sameNeeds([needs()], [needs(), needs()])).toBe(false)
    expect(sameNeeds([needs(), needs()], [needs(), needs({ bowl: 0.01 })])).toBe(false)
    expect(sameNeeds([needs({ asleep: true })], [needs()])).toBe(false)
  })
})

describe('sameStatus', () => {
  it('is the same for an equal status, whatever its object identity', () => {
    expect(sameStatus(status(), status())).toBe(true)
  })

  it.each<[string, Partial<StageStatus>]>([
    ['hint', { hint: 'x' }],
    ['notice', { notice: 'x' }],
    ['cleaned', { cleaned: true }],
    ['touch count', { touched: { id: 'a', count: 2 } }],
    ['no touch', { touched: null }],
    ['ball in hand', { ball: { inHand: true, disabled: false } }],
    ['ball disabled', { ball: { inHand: false, disabled: true } }],
    ['needs', { needs: [needs({ hunger: 0.4 })] }],
  ])('differs by the %s', (_, over) => {
    expect(sameStatus(status(), status(over))).toBe(false)
  })

  it('is the same when nothing has been touched yet', () => {
    expect(sameStatus(status({ touched: null }), status({ touched: null }))).toBe(true)
  })

  it('does not tell a new touch of another puppy with the same count', () => {
    expect(sameStatus(status(), status({ touched: { id: 'b', count: 1 } }))).toBe(true)
  })
})

describe('roomFor', () => {
  it('is laid out for one puppy, or for two from the second on', () => {
    expect([0, 1, 2, 3].map(roomFor)).toEqual([1, 1, 2, 2])
  })
})

describe('fetchBusy', () => {
  it('is busy in any fetch task but free and wait', () => {
    const tasks: FetchTask[] = ['free', 'wait', 'chase', 'grab', 'return', 'present', 'pursue']
    expect(tasks.map(fetchBusy)).toEqual([false, false, true, true, true, true, true])
  })
})

describe('trickDoubt', () => {
  it.each([
    [0, 1.2],
    [0.5, 0.6],
    [1, 0],
  ])('knowing %s of a trick takes %s s', (known, s) => {
    expect(trickDoubt(known)).toBeCloseTo(s)
  })
})

describe('treatTeaches', () => {
  it('teaches the last trick up to 6 s after it', () => {
    expect([treatTeaches(4, 10), treatTeaches(3.9, 10)]).toEqual([true, false])
  })
})

describe('treatHappiness', () => {
  it('adds 0.15 up to full', () => {
    expect([treatHappiness(0.5), treatHappiness(0.9)]).toEqual([0.65, 1])
  })
})

describe('brushEarns', () => {
  it('needs 0.2 more shine than before', () => {
    expect([brushEarns(0.25, 0.05), brushEarns(0.24, 0.05), brushEarns(0.3, 0.5)]).toEqual([
      true,
      false,
      false,
    ])
  })
})

describe('stroking', () => {
  it('is a stroke for 0.35 s after the touch', () => {
    expect([stroking(0.25, 0.5), stroking(0.25, 0.6), stroking(0.25, 4)]).toEqual([
      true,
      false,
      false,
    ])
  })
})

describe('awayLong', () => {
  it('is from ten minutes away on', () => {
    expect([awayLong(599_999), awayLong(600_000)]).toEqual([false, true])
  })
})

describe('comeSpot', () => {
  const target = { x: 1, z: 2 }

  it('comes in front of the target along the play axes, alone', () => {
    expect(comeSpot(target, { fx: 0, fz: 1 }, 0, 1)).toEqual({ x: 1, z: 2 - 0.35 })
    expect(comeSpot(target, { fx: 1, fz: 0 }, 0, 1)).toEqual({ x: 1 - 0.35, z: 2 })
  })

  it('two come either side, the second to the right', () => {
    const axes = { fx: 0, fz: 1 }
    expect(comeSpot(target, axes, 0, 2)).toEqual({ x: 1 + 0.3, z: 2 - 0.35 })
    expect(comeSpot(target, axes, 1, 2)).toEqual({ x: 1 - 0.3, z: 2 - 0.35 })
    expect(comeSpot(target, { fx: 1, fz: 0 }, 1, 2)).toEqual({ x: 1 - 0.35, z: 2 + 0.3 })
  })
})

describe('noticeFor', () => {
  it('says the lost first, then those still being prepared, then nothing', () => {
    expect(noticeFor(['Nube', 'Luna'], ['Kira'])).toBe('No se pudo preparar a Nube y Luna.')
    expect(noticeFor([], ['Kira', 'Luna'])).toBe('Preparando a Kira y Luna…')
    expect(noticeFor([], [])).toBeNull()
  })
})
