// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { catchUp, createCare, type Mess } from '@/domain/care'
import { clampPlay } from '@/engine/room/camera'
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

describe('mess coordinates', () => {
  it('keeps a mess in the same place, across and deep, as the frame changes', () => {
    const { cam } = view(0.46)
    const local = messLocal(cam, 0.2, 0.4)
    const out = new THREE.Vector3()
    messWorld(cam, local, out)
    expect(out.x).toBeCloseTo(0.2)
    expect(out.z).toBeCloseTo(0.4)
    // On a wider screen it is still inside the play area
    const wide = view(2.1).cam
    messWorld(wide, { x: 1, z: 1.7 }, out)
    const [x, z] = clampPlay(wide, out.x, out.z)
    expect(Math.hypot(x - out.x, z - out.z)).toBeLessThan(1e-9)
  })
})

describe('accidents while away', () => {
  it.each([0.46, 1, 2.1])(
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

  it('keeps clear of the messes already on the floor', () => {
    const { cam } = view(1)
    const spots = computeSpots(cam, 1)
    const there = placeAccident(cam, spots, seeded(3))('pee', [])!
    const old: Mess = { kind: 'pee', ...there, createdAt: 0 }
    const at = messWorld(cam, old, new THREE.Vector3())
    // A fresh placer, from a later visit, drawing the same spot first
    const place = placeAccident(cam, spots, seeded(3))
    for (let i = 0; i < 5; i++) {
      const next = place('poop', [old])
      expect(next).not.toBeNull()
      expect(messWorld(cam, next!, new THREE.Vector3()).distanceTo(at)).toBeGreaterThan(0.25)
    }
  })

  it("keeps a newcomer's accidents clear of those another puppy left in the room", () => {
    const { cam } = view(1)
    const spots = computeSpots(cam, 2)
    const there = placeAccident(cam, spots, seeded(3))('pee', [])!
    const resident: Mess = { kind: 'pee', ...there, createdAt: 0 }
    const at = messWorld(cam, resident, new THREE.Vector3())
    // Drawing the resident's spot first, as a placer that did not know of it would take
    const place = placeAccident(cam, spots, seeded(3), [resident])
    for (let i = 0; i < 2; i++) {
      const next = place('poop', [])
      expect(next).not.toBeNull()
      expect(messWorld(cam, next!, new THREE.Vector3()).distanceTo(at)).toBeGreaterThan(0.25)
    }
  })

  it('gives up rather than piling onto the furniture when there is no room', () => {
    const { cam } = view(1)
    const spots = computeSpots(cam, 1)
    const place = placeAccident(cam, spots, () => 0.2)
    // Every draw lands on the same spot of open floor: once taken, there is nowhere else to go
    const first = place('pee', [])
    expect(first).not.toBeNull()
    expect(place('pee', [{ kind: 'pee', ...first!, createdAt: 0 }])).toBeNull()
  })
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

  it.each([
    [[0, 0], { x: -0.85, z: -0.43 }],
    [[1, 1], { x: 0.85, z: 1.58 }],
    [[0.5, 0.5], MID],
  ])('turns the draws %j into the spot %j of the play area', (draws, spot) => {
    const got = placeAccident(cam, open, script(...draws))('pee', [])!
    expect(got.z).toBeCloseTo(spot.z)
    expect(got.x).toBeCloseTo(spot.x)
  })

  it.each(['pee', 'poop'] as const)(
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
    ['inside the mud', { ...open, mud: { ...beside(far(), 0), radius: 1, depth: 1 } }, 'elsewhere'],
    [
      'on the edge of the mud',
      { ...open, mud: { ...beside(far(), 0.6), radius: 1, depth: 1 } },
      'elsewhere',
    ],
    ['clear of the mud', { ...open, mud: { ...beside(far(), 2), radius: 1, depth: 1 } }, 'here'],
    ['by the garden', { ...open, garden: beside(far(), 0.31) }, 'elsewhere'],
    ['clear of the garden', { ...open, garden: beside(far(), 0.33) }, 'here'],
  ] as const)('%s', (_, spots, where) => {
    const got = placeAccident(cam, spots, script(0.5, 0.5, 0.9, 0.9))('pee', [])!
    expect(got.z).toBeCloseTo(where === 'here' ? MID.z : elsewhere.z)
  })

  it.each([
    ['taken', 0.28, 'elsewhere'],
    ['taken', 0.32, 'here'],
    ['around', 0.28, 'elsewhere'],
    ['around', 0.32, 'here'],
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
    [true, 0, 0, 0.35, 1],
    [true, 0.6, 0, 0.8375, 1],
    [true, 5, 0, 1, 1],
    [true, 0.6, 0.5, 0.715625, 0.5],
    [true, 5, 1, 0.35, 0],
    [false, 0, 0, 1e-3, 1],
    [false, 0.125, 0, 0.75, 1],
    [false, 5, 0, 1, 1],
    [false, 0.125, 0.5, 0.5625, 0.5],
    [false, 5, 1, 1e-3, 0],
  ])('pee %s, age %f s, cleaned %f: size %f, opacity %f', (pee, age, cleaned, size, alpha) => {
    const look = messLook(pee, age, cleaned)
    expect(look.size).toBeCloseTo(size)
    expect(look.alpha).toBeCloseTo(alpha)
  })

  it.each([
    [0, 0],
    [CLEAN_TIME / 2, 0.5],
    [CLEAN_TIME * 3, 1],
  ])('is cleaned %f s after it starts going: %f of the way', (gone, by) => {
    expect(cleanedBy(gone)).toBeCloseTo(by)
  })
})

describe('tapDistance', () => {
  it.each([
    [150, 75, 0],
    [140, 60, 15],
    [160, 80, 10],
    [100, 75, 50],
    [150, 25, 50],
  ])('a tap at (%f, %f) is %f px from the point', (x, y, d) => {
    expect(tapDistance({ x: 0.5, y: -0.5 }, x, y, 200, 100)).toBeCloseTo(d)
  })
})
