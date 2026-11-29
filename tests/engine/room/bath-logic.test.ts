// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { createCare, messPenalty, WET_LOSS_PER_SECOND, type Care } from '@/domain/care'
import type { Anatomy, Tuple3 } from '@/engine/puppy/anatomy'
import { DIRT_STEP, meanDirt, withDirt } from '@/engine/puppy/dirt'
import { createBath } from '@/engine/room/bath'
import {
  bathReach,
  bathSpheres,
  beginBath,
  createCoat,
  endBath,
  FOAM_MAX,
  flushCoat,
  foamScale,
  MAX_TRAVEL,
  onCoat,
  reached,
  reachOf,
  rinse,
  RINSE_TIME,
  RUB_HOLD,
  SHAKE_TIME,
  spawnRate,
  stepBath,
  takeDryer,
  withCoat,
  type Bath,
  type BathPhase,
  type BathReach,
  type Coat,
  type CoatTouch,
} from '@/engine/room/bath-logic'
import { coatAt, touchAt, type Point } from './coatFixture'

const BONES: Record<string, Tuple3> = {
  shL: [0.1, 0.5, 0.4],
  elL: [0.12, 0.3, 0.42],
  wrL: [0.14, 0.1, 0.46],
  shR: [-0.1, 0.5, 0.4],
  elR: [-0.12, 0.3, 0.42],
  wrR: [-0.14, 0.1, 0.46],
  hipL: [0.1, 0.5, -0.35],
  kneeL: [0.12, 0.3, -0.42],
  hockL: [0.14, 0.1, -0.46],
  hipR: [-0.1, 0.5, -0.35],
  kneeR: [-0.12, 0.3, -0.42],
  hockR: [-0.14, 0.1, -0.46],
  tail0: [0, 0.5, -0.6],
  tail1: [0, 0.6, -0.7],
  tail2: [0, 0.7, -0.8],
  spine: [0, 0.5, 0],
  pelvis: [0, 0.5, -0.3],
  chest: [0, 0.5, 0.3],
}
const names = Object.keys(BONES)
const SKELETON: Pick<Anatomy, 'zones' | 'bones' | 'bi'> = {
  zones: [
    { zone: 'head', b: 'chest', c: [0, 0.6, 0.5], r: 0.2 },
    { zone: 'belly', b: 'spine', c: [0, 0.2, 0], r: 0.1 },
  ],
  bones: names.map((name) => ({ name, pos: BONES[name]!, parent: null })),
  bi: Object.fromEntries(names.map((n, i) => [n, i])),
}

const care = (over: Partial<Care> = {}): Care => ({ ...createCare(BREEDS.shiba, 0), ...over })

const closeTo = (got: readonly number[], want: readonly number[], digits = 8) => {
  expect(got).toHaveLength(want.length)
  want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, digits))
}
const xyz = (p: { x: number; y: number; z: number }): Point => [p.x, p.y, p.z]

describe('where a bath reaches', () => {
  const spheres = bathSpheres(SKELETON)

  it('has the petting zones, three spheres down each leg, and one for each bit of tail', () => {
    expect(spheres).toHaveLength(2 + 4 * 3 + 3)
    expect(spheres.slice(0, 2)).toEqual(SKELETON.zones.map((z) => ({ ...z })))
  })

  it.each([
    [0, 'chest', 'shL', 'elL', 'wrL', [0.11, 0.4, 0.41], [0.13, 0.2, 0.44], [0.14, 0.04, 0.48]],
    [1, 'chest', 'shR', 'elR', 'wrR', [-0.11, 0.4, 0.41], [-0.13, 0.2, 0.44], [-0.14, 0.04, 0.48]],
    [
      2,
      'back',
      'hipL',
      'kneeL',
      'hockL',
      [0.11, 0.4, -0.385],
      [0.13, 0.2, -0.44],
      [0.14, 0.04, -0.44],
    ],
    [
      3,
      'back',
      'hipR',
      'kneeR',
      'hockR',
      [-0.11, 0.4, -0.385],
      [-0.13, 0.2, -0.44],
      [-0.14, 0.04, -0.44],
    ],
  ] as const)('leg %i counts as the %s', (leg, zone, up, lo, end, upper, lower, paw) => {
    const [a, b, c] = spheres.slice(2 + leg * 3, 5 + leg * 3)
    expect([a!.zone, a!.b, b!.zone, b!.b, c!.zone, c!.b]).toEqual([zone, up, zone, lo, zone, end])
    closeTo(a!.c, upper)
    closeTo(b!.c, lower)
    closeTo(c!.c, paw)
    closeTo([a!.r, b!.r, c!.r], [0.072, 0.06, 0.06])
  })

  it('runs along the tail, back to its tip', () => {
    const tail = spheres.slice(14)
    expect(tail.map((s) => [s.zone, s.b, s.r])).toEqual([
      ['back', 'tail0', 0.06],
      ['back', 'tail1', 0.06],
      ['back', 'tail2', 0.06],
    ])
    closeTo(tail[0]!.c, [0, 0.55, -0.65])
    closeTo(tail[1]!.c, [0, 0.65, -0.75])
    closeTo(tail[2]!.c, [0, 0.7, -0.8])
  })

  it('puts the belly reach under the belly, the flank at the spine and the ends past the body', () => {
    const r = bathReach(SKELETON)
    closeTo([r.bellyY, r.flankY, r.back, r.front, r.legSwap], [0.14, 0.5, -0.4, 0.38, 0.05])
  })
})

describe('reachOf', () => {
  const reach: BathReach = { bellyY: 0.14, flankY: 0.5, back: -0.4, front: 0.38, legSwap: 0.05 }
  const from = (p: Point, r: BathReach | undefined) => {
    const n = reachOf({ x: p[0], y: p[1], z: p[2] }, r)
    return reached.slice(0, n).map(xyz)
  }

  it.each([
    ['without a reach, only under the finger', [0.1, 0.3, 0], undefined, [[0.1, 0.3, 0]]],
    ['on the midline up on the back, only there', [0.02, 0.6, 0.1], reach, [[0.02, 0.6, 0.1]]],
    [
      'off the midline, the other side too',
      [0.03, 0.6, 0.1],
      reach,
      [
        [0.03, 0.6, 0.1],
        [-0.03, 0.6, 0.1],
      ],
    ],
    [
      'level with the flank is still the back',
      [0.1, 0.5, 0.1],
      reach,
      [
        [0.1, 0.5, 0.1],
        [-0.1, 0.5, 0.1],
      ],
    ],
    [
      'low on the flank, the other side, the other end and the belly',
      [0.1, 0.3, 0],
      reach,
      [
        [0.1, 0.3, 0],
        [-0.1, 0.3, 0],
        [0.1, 0.3, 0.05],
        [-0.1, 0.3, 0.05],
        [0, 0.14, 0],
      ],
    ],
    [
      'on the midline low down, no other side',
      [0.02, 0.3, 0],
      reach,
      [
        [0.02, 0.3, 0],
        [0.02, 0.3, 0.05],
        [0, 0.14, 0],
      ],
    ],
    [
      'no belly at its own height or below',
      [0.1, 0.14, 0],
      reach,
      [
        [0.1, 0.14, 0],
        [-0.1, 0.14, 0],
        [0.1, 0.14, 0.05],
        [-0.1, 0.14, 0.05],
      ],
    ],
    [
      'the belly reaches from the back end',
      [0.1, 0.3, -0.4],
      reach,
      [
        [0.1, 0.3, -0.4],
        [-0.1, 0.3, -0.4],
        [0.1, 0.3, 0.45],
        [-0.1, 0.3, 0.45],
        [0, 0.14, -0.4],
      ],
    ],
    [
      'the belly reaches to the front end',
      [0.1, 0.3, 0.38],
      reach,
      [
        [0.1, 0.3, 0.38],
        [-0.1, 0.3, 0.38],
        [0.1, 0.3, -0.33],
        [-0.1, 0.3, -0.33],
        [0, 0.14, 0.38],
      ],
    ],
    [
      'no belly past the ends',
      [0.1, 0.3, 0.39],
      reach,
      [
        [0.1, 0.3, 0.39],
        [-0.1, 0.3, 0.39],
        [0.1, 0.3, -0.34],
        [-0.1, 0.3, -0.34],
      ],
    ],
    [
      'no belly behind',
      [0.1, 0.3, -0.41],
      reach,
      [
        [0.1, 0.3, -0.41],
        [-0.1, 0.3, -0.41],
        [0.1, 0.3, 0.46],
        [-0.1, 0.3, 0.46],
      ],
    ],
  ] as [string, Point, BathReach | undefined, Point[]][])('%s', (_, p, r, want) => {
    const got = from(p, r)
    expect(got).toHaveLength(want.length)
    want.forEach((w, i) => closeTo(got[i]!, w))
  })
})

describe('the phases of a bath', () => {
  const inPhase = (phase: BathPhase): Bath => ({ ...createBath(), phase, t: 3, dryer: false })

  it('starts scrubbing with nothing in hand', () => {
    const b = { ...inPhase('off'), dryer: true }
    beginBath(b)
    expect([b.phase, b.t, b.dryer]).toEqual(['scrub', 0, false])
  })

  it.each([
    ['off', false],
    ['scrub', true],
    ['rinse', false],
    ['shake', false],
    ['drying', false],
  ] as const)('rinsing from %s: %s', (phase, ok) => {
    const b = inPhase(phase)
    expect(rinse(b)).toBe(ok)
    expect([b.phase, b.t]).toEqual(ok ? ['rinse', 0] : [phase, 3])
  })

  it.each([
    ['off', false],
    ['scrub', false],
    ['rinse', true],
    ['shake', true],
    ['drying', true],
  ] as const)('the dryer in %s: %s', (phase, ok) => {
    const b = inPhase(phase)
    expect(takeDryer(b)).toBe(ok)
    expect(b.dryer).toBe(ok)
  })

  it('finishing puts everything away and takes the foam with it', () => {
    const b = { ...inPhase('drying'), dryer: true, touched: true, foamN: 5, foamNext: 3 }
    b.foam[0]!.bone = touchAt([0, 0, 0], [0, 0, 1]).bone
    b.foam[4]!.bone = b.foam[0]!.bone
    endBath(b)
    expect([b.phase, b.t, b.dryer, b.touched, b.foamN, b.foamNext]).toEqual([
      'off',
      0,
      false,
      false,
      0,
      0,
    ])
    expect(b.foam.every((f) => f.bone === null)).toBe(true)
  })
})

describe('the coat', () => {
  const points: Point[] = [
    [0, 0, 0],
    [0, 0.1, 0],
    [0, 0.2, 0],
    [0, 0.3, 0],
  ]

  it('takes its dirt and wetness from the care, packed side by side', () => {
    const c = care({ cleanliness: 0.6, wet: 0.5 })
    const coat = createCoat(coatAt(points).dirt.rest, c)
    expect(meanDirt(coat.dirt.field)).toBeCloseTo(0.4, 2)
    expect(Array.from(coat.wet)).toEqual([0.5, 0.5, 0.5, 0.5])
    expect(coat.packed).toHaveLength(8)
    coat.packed.forEach((v, i) => expect(v).toBe(i % 2 ? 0.5 : coat.dirt.field[i >> 1]))
    expect([coat.dirty, coat.acc]).toEqual([false, 0])
  })

  it('counts the waiting messes against the cleanliness', () => {
    const mess = { kind: 'poop' as const, x: 0, z: 0, createdAt: 0 }
    const messy = care({ cleanliness: 0.5, messes: [mess] })
    const coat = createCoat(coatAt(points).dirt.rest, messy)
    expect(meanDirt(coat.dirt.field)).toBeCloseTo(0.5 - messPenalty(messy), 2)
    expect(messPenalty(messy)).toBeGreaterThan(0.02)
  })

  it('packs a changed coat at most every DIRT_STEP', () => {
    const coat = coatAt(points)
    coat.dirt.field[0] = 0.25
    expect(flushCoat(coat, 5)).toBe(false)
    coat.dirty = true
    coat.acc = DIRT_STEP / 2
    expect(flushCoat(coat, DIRT_STEP / 4)).toBe(false)
    expect(coat.packed[0]).toBe(0)
    expect(flushCoat(coat, DIRT_STEP / 4)).toBe(true)
    expect(coat.packed[0]).toBe(0.25)
    expect([coat.dirty, coat.acc]).toEqual([false, 0])
    expect(flushCoat(coat, 5)).toBe(false)
  })

  it('saves its cleanliness and mean wetness', () => {
    const coat = coatAt(points, care({ cleanliness: 0.9 }))
    coat.dirt.field.set([0, 0.5, 1, 0.5])
    coat.wet.set([0, 0.5, 1, 0.5])
    const saved = withCoat(care({ cleanliness: 0.9 }), coat)
    expect(saved).toEqual({ ...withDirt(care({ cleanliness: 0.9 }), coat.dirt.field), wet: 0.5 })
  })
})

describe('what is drawn of a bath', () => {
  it.each([
    ['scrub', 0, 1, Math.PI / 6, 0, 1.06],
    ['scrub', 0, 0.8, Math.PI / 6, 0, 0.848],
    ['scrub', 0, 1, 0.2, 1, 1 * 0.06 * Math.sin(1.6) + 1],
    ['scrub', RINSE_TIME / 2, 1, Math.PI / 6, 0, 1.06],
    ['scrub', 0, 1, 0.06, 0, 0.5 * (1 + 0.06 * Math.sin(0.18))],
    ['scrub', 0, 1, 0, 0, 1e-4],
    ['rinse', RINSE_TIME / 2, 1, Math.PI / 6, 0, 0.53],
    ['rinse', RINSE_TIME, 1, Math.PI / 6, 0, 1e-4],
    ['rinse', RINSE_TIME * 2, 1, Math.PI / 6, 0, 1e-4],
  ] as const)(
    '%s at %f s: a foam of size %f, %f s old, no. %i, shows at %f',
    (phase, t, size, age, i, k) => {
      expect(foamScale({ phase, t }, { size, age }, i)).toBeCloseTo(k, 8)
    },
  )

  it.each([
    ['off', 0],
    ['scrub', 0],
    ['rinse', 150],
    ['shake', 220],
    ['drying', 0],
  ] as const)('%s makes %f drops a second', (phase, rate) => {
    expect(spawnRate(phase)).toBe(rate)
  })

  it('a drop is on the coat inside a sphere, among the first n only', () => {
    const spheres = new Float32Array([1, 2, 3, 0.25, 4, 5, 6, 0.25])
    expect(onCoat(spheres, 2, { x: 1.25, y: 2, z: 3 })).toBe(true)
    expect(onCoat(spheres, 2, { x: 1, y: 2.25, z: 3 })).toBe(true)
    expect(onCoat(spheres, 2, { x: 1, y: 2, z: 2.75 })).toBe(true)
    expect(onCoat(spheres, 2, { x: 4, y: 5, z: 6.25 })).toBe(true)
    expect(onCoat(spheres, 2, { x: 1.5, y: 2, z: 3 })).toBe(false)
    expect(onCoat(spheres, 2, { x: 1, y: 2.5, z: 3 })).toBe(false)
    expect(onCoat(spheres, 2, { x: 1, y: 2, z: 3.5 })).toBe(false)
    expect(onCoat(spheres, 1, { x: 4, y: 5, z: 6 })).toBe(false)
    expect(onCoat(spheres, 0, { x: 1, y: 2, z: 3 })).toBe(false)
  })
})

describe('stepBath', () => {
  const TOUCH: Point = [0.0625, 0.125, 0.1875]
  const near = (dx: number, dy: number, dz: number): Point => [
    TOUCH[0] + dx,
    TOUCH[1] + dy,
    TOUCH[2] + dz,
  ]
  /** Vertices under the finger, 0.1 along x, 0.08 up, 0.12 along z, and 0.3 away. */
  const row: Point[] = [TOUCH, near(0.1, 0, 0), near(0, 0.08, 0), near(0, 0, 0.12), near(0.3, 0, 0)]
  /** How much of a full effect a vertex `d` from the finger gets within `r`. */
  const falloff = (d: number, r: number) => 1 - (d * d) / (r * r)

  const bathIn = (phase: BathPhase, dryer = false): Bath => ({ ...createBath(), phase, dryer })
  const go = (b: Bath, coat: Coat, touch: CoatTouch | null, dt: number, random?: () => number) =>
    stepBath(b, { coat, touch, random }, dt)
  const wetCoat = (wet: number[], dirt = 1): Coat => {
    const coat = coatAt(row.slice(0, wet.length), care(), dirt)
    coat.wet.set(wet)
    return coat
  }

  describe('scrubbing', () => {
    it('takes dirt off round the finger by the travel, and soaks the lather in', () => {
      const b = bathIn('scrub'),
        coat = wetCoat([0, 0, 0, 0, 0])
      const touch = touchAt(TOUCH, [0, 0, 1], 0.05)
      expect(go(b, coat, touch, 0.01)).toBe(true)
      const [fx, fy, fz] = [0.1, 0.08, 0.12].map((d) => falloff(d, 0.16))
      closeTo(
        Array.from(coat.dirt.field),
        [0.85, 1 - 0.15 * fx! ** 2, 1 - 0.15 * fy! ** 2, 1 - 0.15 * fz! ** 2, 1],
        5,
      )
      closeTo(Array.from(coat.wet), [0.5, 0.5 * fx!, 0.5 * fy!, 0.5 * fz!, 0], 5)
      expect([touch.travel, coat.dirty]).toEqual([0, true])
    })

    it('counts at most MAX_TRAVEL of a jump', () => {
      const coat = wetCoat([0, 0, 0])
      go(bathIn('scrub'), coat, touchAt(TOUCH, [0, 0, 1], 5), 0.01)
      expect(coat.dirt.field[0]).toBeCloseTo(1 - 3 * MAX_TRAVEL, 5)
    })

    it('does nothing for a still finger, or none, or in another phase', () => {
      for (const [phase, touch] of [
        ['scrub', touchAt(TOUCH, [0, 0, 1], 0)],
        ['scrub', null],
        ['shake', touchAt(TOUCH, [0, 0, 1], 0.05)],
      ] as const) {
        const coat = wetCoat([0, 0, 0])
        expect(go(bathIn(phase), coat, touch, 0.01)).toBe(false)
        expect(Array.from(coat.dirt.field)).toEqual([1, 1, 1])
        expect(Array.from(coat.wet)).toEqual([0, 0, 0])
        expect(coat.dirty).toBe(false)
      }
    })

    it('does not soak what is already as wet, nor mark it changed', () => {
      const coat = wetCoat([0.5, 0.75], 0)
      expect(go(bathIn('scrub'), coat, touchAt(TOUCH, [0, 0, 1], 0.05), 0.01)).toBe(false)
      expect(Array.from(coat.wet)).toEqual([0.5, 0.75])
      expect(coat.dirty).toBe(false)
    })

    it.each([
      ['only the dirt', 1, 0.5],
      ['only the wetness', 0, 0],
    ])('is a change when it moves %s', (_, dirt, wet) => {
      const coat = wetCoat([wet], dirt)
      expect(go(bathIn('scrub'), coat, touchAt(TOUCH, [0, 0, 1], 0.05), 0.01)).toBe(true)
      expect(coat.dirty).toBe(true)
    })

    it('also scrubs what the stroke reaches elsewhere', () => {
      const coat = wetCoat([0, 0, 0])
      coat.dirt.rest.position = new Float32Array([0.1, 0, 0, 0, 0, 0, -0.1, 0, 0])
      const reach: BathReach = { bellyY: -1, flankY: 1, back: -1, front: 1, legSwap: 0 }
      const touch = touchAt([0.1, 0, 0], [0, 0, 1], 0.05)
      expect(stepBath(bathIn('scrub'), { coat, touch, reach }, 0.01)).toBe(true)
      expect(coat.dirt.field[2]).toBeLessThan(1)
    })

    it('shows a finger rubbing for RUB_HOLD after it moves', () => {
      const b = bathIn('scrub')
      const coat = wetCoat([0, 0, 0])
      go(b, coat, touchAt(TOUCH, [0, 0, 1], 0.05), 0.01)
      expect([b.rubT, b.touched]).toEqual([0, true])
      go(b, coat, touchAt(TOUCH, [0, 0, 1]), RUB_HOLD / 2)
      expect([b.rubT, b.touched]).toEqual([RUB_HOLD / 2, true])
      b.rubT = RUB_HOLD - 0.125
      go(b, coat, touchAt(TOUCH, [0, 0, 1]), 0.125)
      expect([b.rubT, b.touched]).toEqual([RUB_HOLD, false])
      go(b, coat, null, 0.125)
      expect(b.touched).toBe(false)
    })
  })

  describe('foam', () => {
    it('is a blob for every FOAM_EVERY of travel, at the finger, with a little scatter', () => {
      const b = bathIn('scrub')
      const draws = [0, 1, 0.25, 0.5]
      const touch = touchAt([0.1, 0.2, 0.3], [0, 0, 1], 0.05)
      go(b, wetCoat([0, 0, 0]), touch, 0.01, () => draws.shift() ?? 0.5)
      expect(b.foamN).toBe(1)
      const f = b.foam[0]!
      expect(f.bone).toBe(touch.bone)
      closeTo(xyz(f.local), [0.075, 0.225, 0.2875])
      expect([f.size, f.age]).toEqual([0.8, 0])
      expect(b.foamAcc).toBeCloseTo(0.015, 8)
    })

    it.each([
      [0.1, 0, 2, 0.03],
      [0.1, 0.13, 4, 0],
      [0.01, 0, 0, 0.01],
    ])('with %f travel and %f saved, makes %i and keeps %f', (travel, saved, made, kept) => {
      const b = bathIn('scrub')
      b.foamAcc = saved
      go(b, wetCoat([0, 0, 0]), touchAt(TOUCH, [0, 0, 1], travel), 0.01, () => 0.5)
      expect(b.foamN).toBe(made)
      expect(b.foamAcc).toBeCloseTo(kept, 8)
    })

    it('ages with the bath, and the oldest go first once the pool is full', () => {
      const b = bathIn('scrub')
      b.foamN = 2
      b.foam[0]!.age = 1
      go(b, wetCoat([0, 0, 0]), null, 0.25)
      expect(b.foam.slice(0, 3).map((f) => f.age)).toEqual([1.25, 0.25, 0])
      b.foamN = FOAM_MAX
      b.foamNext = FOAM_MAX - 1
      const touch = touchAt(TOUCH, [0, 0, 1], 0.1)
      go(b, wetCoat([0, 0, 0]), touch, 0.01, () => 0.5)
      expect([b.foamN, b.foamNext]).toEqual([FOAM_MAX, 1])
      expect(b.foam[FOAM_MAX - 1]!.bone).toBe(touch.bone)
      expect(b.foam[0]!.bone).toBe(touch.bone)
      expect(b.foam[1]!.bone).toBeNull()
    })
  })

  describe('rinsing', () => {
    it('soaks the coat up to the share of RINSE_TIME gone, and leaves the wetter alone', () => {
      const b = bathIn('rinse'),
        coat = wetCoat([0, 0.3, 0.9])
      expect(go(b, coat, null, RINSE_TIME / 2)).toBe(true)
      closeTo(Array.from(coat.wet), [0.5, 0.5, 0.9], 6)
      expect([coat.dirty, b.t]).toEqual([true, RINSE_TIME / 2])
    })

    it('takes the foam away and goes on to the shake once RINSE_TIME is up', () => {
      const b = bathIn('rinse'),
        coat = wetCoat([0, 0, 0])
      b.foamN = 3
      b.foamNext = 2
      b.foam[1]!.bone = touchAt(TOUCH, [0, 0, 1]).bone
      b.t = RINSE_TIME - 0.25
      go(b, coat, null, 0.25)
      expect([b.phase, b.t, b.foamN, b.foamNext]).toEqual(['shake', 0, 0, 0])
      expect(b.foam[1]!.bone).toBeNull()
      expect(Array.from(coat.wet)).toEqual([1, 1, 1])
    })

    it('stays in the rinse a moment short of it, and the air does not dry it meanwhile', () => {
      const b = bathIn('rinse'),
        coat = wetCoat([1])
      b.t = RINSE_TIME - 0.25
      b.airAcc = 0.99
      go(b, coat, null, 0.125)
      expect([b.phase, b.airAcc, coat.wet[0]]).toEqual(['rinse', 0.99, 1])
    })
  })

  describe('the other phases', () => {
    it.each(['off', 'scrub', 'drying'] as const)('%s stays as it is, however long', (phase) => {
      const b = bathIn(phase)
      b.t = SHAKE_TIME + 1
      go(b, wetCoat([0]), null, 0.125)
      expect([b.phase, b.t]).toEqual([phase, SHAKE_TIME + 1.125])
    })
  })

  describe('shaking', () => {
    it('goes on to drying when SHAKE_TIME is up, not before', () => {
      const b = bathIn('shake'),
        coat = wetCoat([0.5])
      b.t = SHAKE_TIME - 0.125
      expect(go(b, coat, null, 0.125 - 0.01)).toBe(false)
      expect(b.phase).toBe('shake')
      b.t = SHAKE_TIME - 0.125
      go(b, coat, null, 0.125)
      expect([b.phase, b.t]).toEqual(['drying', 0])
    })
  })

  describe('drying', () => {
    const dry = (b: Bath, touch: CoatTouch | null, dt = 0.01) => {
      const coat = wetCoat([0.8, 0.8, 0.8, 0.8, 0.8])
      return { coat, changed: go(b, coat, touch, dt) }
    }

    it('takes the wet off round the finger, wider and softer than a scrub', () => {
      const { coat, changed } = dry(bathIn('drying', true), touchAt(TOUCH, [0, 0, 1], 0.05))
      expect(changed).toBe(true)
      const [fx, fy, fz] = [0.1, 0.08, 0.12].map((d) => falloff(d, 0.24))
      closeTo(
        Array.from(coat.wet),
        [0.55, 0.8 - 0.25 * fx!, 0.8 - 0.25 * fy!, 0.8 - 0.25 * fz!, 0.8],
        5,
      )
      expect(coat.dirty).toBe(true)
    })

    it('leaves the wet at least dry, and what is not wet unmarked', () => {
      const coat = wetCoat([0.1, 0, 0.8])
      const touch = touchAt(TOUCH, [0, 0, 1], MAX_TRAVEL)
      go(bathIn('drying', true), coat, touch, 0.01)
      expect(coat.wet[0]).toBe(0)
      expect(coat.wet[1]).toBe(0)
      const none = wetCoat([0, 0, 0])
      expect(go(bathIn('drying', true), none, touchAt(TOUCH, [0, 0, 1], MAX_TRAVEL), 0.01)).toBe(
        false,
      )
      expect(none.dirty).toBe(false)
    })

    it('needs the dryer in hand, the finger on the puppy and the finger moving', () => {
      for (const [b, touch] of [
        [bathIn('drying'), touchAt(TOUCH, [0, 0, 1], 0.05)],
        [bathIn('drying', true), null],
        [bathIn('drying', true), touchAt(TOUCH, [0, 0, 1], 0)],
        [bathIn('shake', true), touchAt(TOUCH, [0, 0, 1], 0.05)],
      ] as const) {
        const { coat, changed } = dry(b, touch)
        expect(changed).toBe(false)
        expect(Array.from(coat.wet)).toEqual(Array(5).fill(Math.fround(0.8)))
      }
    })

    it('shows the finger drying, and blows the fur along its way', () => {
      const b = bathIn('drying', true)
      const touch = touchAt([0.1, 0, 0], [0, 0.6, 0.8], 0.05)
      dry(b, touch, 0.125)
      expect(b.touched).toBe(true)
      closeTo(xyz(b.blowAt), [0.1, 0, 0])
      closeTo(xyz(b.blowDir), [0, 0.6, 0.8])
      expect(b.blowAt).not.toBe(touch.rest)
      expect(b.blow).toBeCloseTo(1 - Math.exp(-1), 8)
    })

    it('eases the blow off when it is not drying', () => {
      const b = bathIn('drying', true)
      b.blow = 1
      dry(b, null, 0.125)
      expect(b.blow).toBeCloseTo(Math.exp(-1), 8)
      expect(b.touched).toBe(false)
    })

    it('does not show a finger rubbing without the dryer', () => {
      const b = bathIn('drying')
      dry(b, touchAt(TOUCH, [0, 0, 1], 0.05))
      expect(b.touched).toBe(false)
    })
  })

  describe('drying by itself', () => {
    it.each(['scrub', 'shake', 'drying', 'off'] as const)(
      'in %s, every second, by what the second takes',
      (phase) => {
        const b = bathIn(phase),
          coat = wetCoat([0.5, 0, 0.3])
        expect(go(b, coat, null, 0.6)).toBe(false)
        expect(go(b, coat, null, 0.4)).toBe(true)
        closeTo(Array.from(coat.wet), [0.5 - WET_LOSS_PER_SECOND, 0, 0.3 - WET_LOSS_PER_SECOND], 6)
        expect([b.airAcc, coat.dirty]).toEqual([0, true])
      },
    )

    it('takes what is left of the longer wait too', () => {
      const b = bathIn('off'),
        coat = wetCoat([0.5])
      go(b, coat, null, 3)
      expect(coat.wet[0]).toBeCloseTo(0.5 - 3 * WET_LOSS_PER_SECOND, 6)
    })

    it('counts a coat as dry below 0.01', () => {
      const coat = wetCoat([WET_LOSS_PER_SECOND + 0.005, WET_LOSS_PER_SECOND + 0.02])
      go(bathIn('off'), coat, null, 1)
      expect(coat.wet[0]).toBe(0)
      expect(coat.wet[1]).toBeCloseTo(0.02, 6)
    })

    it('has nothing to do for a dry coat', () => {
      const coat = wetCoat([0, 0])
      expect(go(bathIn('off'), coat, null, 2)).toBe(false)
      expect(coat.dirty).toBe(false)
    })
  })
})
