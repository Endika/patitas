// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { catchUp, createCare, type Mess } from '@/domain/care'
import {
  computeSpots,
  furnitureObstacles,
  inMud,
  type Spot,
  type Spots,
} from '@/engine/room/furniture'
import {
  cleanedBy,
  CLEAN_TIME,
  messLocal,
  messLook,
  messWorld,
  MESS_R,
  placeAccident,
  tapDistance,
} from '@/engine/room/messes-logic'
import { onScreen, view } from './roomView'

const HOUR = 3_600_000

/** A repeatable stream of draws. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

const clearOfFurniture = (spots: Spots, x: number, z: number) =>
  furnitureObstacles(spots).every((c) => Math.hypot(x - c.x, z - c.z) > c.r) &&
  inMud(spots, x, z) === 0

describe('accidents while away', () => {
  it.each([1])(
    'after 8 h at most 2 per puppy, on screen and clear of the furniture (aspect %f)',
    (aspect) => {
      const { cam, camera, w, h } = view(aspect)
      for (const n of [1, 2] as const) {
        const spots = computeSpots(cam, n)
        const random = seeded(7)
        const place = placeAccident(cam, spots, random)
        const start = new Date(2026, 9, 18, 9).getTime()
        const all: THREE.Vector3[] = []
        for (let i = 0; i < n; i++) {
          const care = catchUp(
            createCare(BREEDS.beagle, start),
            BREEDS.beagle,
            start + 8 * HOUR,
            place,
            random,
          )
          expect(care.messes.length).toBeGreaterThan(0)
          expect(care.messes.length).toBeLessThanOrEqual(2)
          all.push(...care.messes.map((m) => messWorld(cam, m, new THREE.Vector3())))
        }
        for (const [i, p] of all.entries()) {
          expect(clearOfFurniture(spots, p.x, p.z)).toBe(true)
          const s = onScreen(camera, p.x, p.z, w, h)
          expect(Math.abs(s.ndc.x)).toBeLessThan(0.95)
          expect(Math.abs(s.ndc.y)).toBeLessThan(0.95)
          // Both puppies' messes stay apart
          for (const q of all.slice(i + 1)) expect(p.distanceTo(q)).toBeGreaterThan(0.25)
        }
      }
    },
  )
})

describe('placing an accident from scripted draws', () => {
  const { cam } = view(1)
  const far = (): Spot => ({
    center: new THREE.Vector3(100, 0, 100),
    radius: 0.2,
    depth: 0.2,
    facing: 0,
  })
  const open: Spots = {
    ...computeSpots(cam, 1),
    beds: [],
    bowls: [],
    scale: far(),
    mud: far(),
    garden: far(),
  }
  const MID = { x: 0, z: 0.575 }
  const mid = messWorld(cam, MID, new THREE.Vector3())
  /** The scripted draws, then 0.9, 0.9 for ever. */
  const script = (...draws: number[]) => {
    const left = [...draws]
    return () => left.shift() ?? 0.9
  }
  const beside = (spot: Spot, d: number): Spot => ({
    ...spot,
    center: new THREE.Vector3(mid.x + d, 0, mid.z),
  })
  const elsewhere = { z: 1.379 }

  it.each([[[1, 1], { x: 0.85, z: 1.58 }]])(
    'turns the draws %j into the spot %j of the play area',
    (draws, spot) => {
      const got = placeAccident(cam, open, script(...draws))('pee', [])!
      expect(got.z).toBeCloseTo(spot.z)
      expect(got.x).toBeCloseTo(spot.x)
    },
  )

  it.each(['poop'] as const)(
    'keeps a %s clear of a bed by its own reach and the margin',
    (kind) => {
      const rim = 0.2 + 0.12 + MESS_R[kind]
      const taken = { ...open, beds: [beside(far(), rim - 0.01)] }
      const clear = { ...open, beds: [beside(far(), rim + 0.01)] }
      const draws = [0.5, 0.5, 0.9, 0.9]
      expect(placeAccident(cam, taken, script(...draws))(kind, [])!.z).toBeCloseTo(elsewhere.z)
      expect(placeAccident(cam, clear, script(...draws))(kind, [])!.z).toBeCloseTo(MID.z)
    },
  )

  it.each([
    ['taken', 0.32, 'here'],
    ['around', 0.28, 'elsewhere'],
  ] as const)('keeps its distance from a mess %s: %f away is %s', (list, d, where) => {
    const other: Mess = {
      kind: 'poop',
      ...messLocal(cam, mid.x + d, mid.z),
      createdAt: 0,
    }
    const place = placeAccident(
      cam,
      open,
      script(0.5, 0.5, 0.9, 0.9),
      list === 'around' ? [other] : [],
    )
    const got = place('pee', list === 'taken' ? [other] : [])!
    expect(got.z).toBeCloseTo(where === 'here' ? MID.z : elsewhere.z)
  })

  it('does not put two of its own in one place, and tries a bounded number of times', () => {
    let draws = 0
    const place = placeAccident(cam, open, () => {
      draws++
      return 0.5
    })
    expect(place('pee', [])!.z).toBeCloseTo(MID.z)
    draws = 0
    expect(place('pee', [])).toBeNull()
    expect(draws).toBe(120)
  })
})

describe('how a mess looks', () => {
  it.each([
    [true, 0.6, 0.5, 0.715625, 0.5],
    [false, 0.125, 0, 0.75, 1],
  ])('pee %s, age %f s, cleaned %f: size %f, opacity %f', (pee, age, cleaned, size, alpha) => {
    const look = messLook(pee, age, cleaned)
    expect(look.size).toBeCloseTo(size)
    expect(look.alpha).toBeCloseTo(alpha)
  })

  it.each([[CLEAN_TIME * 3, 1]])(
    'is cleaned %f s after it starts going: %f of the way',
    (gone, by) => {
      expect(cleanedBy(gone)).toBeCloseTo(by)
    },
  )
})

describe('tapDistance', () => {
  it.each([[160, 80, 10]])('a tap at (%f, %f) is %f px from the point', (x, y, d) => {
    expect(tapDistance({ x: 0.5, y: -0.5 }, x, y, 200, 100)).toBeCloseTo(d)
  })
})
