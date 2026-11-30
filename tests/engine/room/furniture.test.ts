import type { FoodId } from '@/domain/shop'
// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  cameraPosition,
  clampPlay,
  createCamera,
  fitCamera,
  playLocal,
  playWorld,
} from '@/engine/room/camera'
import { mealSpot } from '@/engine/motion/routine'
import {
  computeSpots,
  createScaleDisplay,
  formatKg,
  READING_HOLD,
  SCALE_POP,
  showScale,
  showBowls,
  inMud,
  nearMud,
  openAt,
  startPlaces,
  startPlacesOf,
  walkingRound,
  furnitureObstacles,
  inOval,
  smoothstep,
  SLOT_APART,
  type Spot,
  type Spots,
} from '@/engine/room/furniture'
import { bowl, KIBBLE, scaleReadout } from '@/engine/room/furnitureModels'
import { EAT_REACH } from '@/engine/room/layout'
import { apartBy } from '@/engine/room/apart'
import { bodyOf, bodyShape, createBody } from '@/engine/room/bodies'
import { anatomy } from '@/engine/puppy/anatomy'
import { BREEDS } from '@/domain/breeds'

/** Each room is laid out once and shared by the tests. */
const laidOut = new Map<string, Spots>()
const spotsFor = (aspect: number, n: 1 | 2) => {
  const key = `${aspect} ${n}`
  if (!laidOut.has(key)) laidOut.set(key, computeSpots(view(aspect).cam, n))
  return laidOut.get(key)!
}

function view(aspect: number) {
  const cam = fitCamera(createCamera(), aspect)
  const camera = new THREE.PerspectiveCamera(cam.fov, aspect, 0.05, 60)
  cameraPosition(cam, camera.position)
  camera.lookAt(cam.target)
  camera.updateMatrixWorld()
  return { cam, camera }
}

/** A point of the footprint's ellipse: `u` across the screen, `v` towards the camera, both in -1..1. */
const at = (s: Spot, u: number, v: number) =>
  new THREE.Vector3(
    s.center.x + u * s.radius * Math.cos(s.facing) + v * s.depth * Math.sin(s.facing),
    0,
    s.center.z - u * s.radius * Math.sin(s.facing) + v * s.depth * Math.cos(s.facing),
  )

const spot = (x: number, z: number, radius: number, depth: number, facing = 0): Spot => ({
  center: new THREE.Vector3(x, 0, z),
  radius,
  depth,
  facing,
})

/** A few pieces far apart, two beds and two bowls sharing a column, so each is a group of its own. */
const room = (): Spots => ({
  beds: [spot(-3, 0, 0.5, 0.3), spot(2, 0, 0.5, 0.3)],
  bowls: [spot(-3, 3, 0.2, 0.2), spot(2.5, 3, 0.2, 0.2)],
  scale: spot(0, -3, 0.4, 0.4),
  mud: spot(0, 3, 0.6, 0.5),
  garden: spot(0, 6, 0.3, 0.3),
  rug: null,
})

describe('computeSpots', () => {
  it('leaves most of the puddle in sight of one puppy at its start at aspect 0.46', () => {
    const { cam, camera } = view(0.46)
    const spots = spotsFor(0.46, 1),
      { mud } = spots
    // The start place: a dorado's body, 0.3 wide, 0.7 long and 0.7 tall, turned to `heading`
    const screens = startPlaces(cam, spots, 1).map(({ x, z: z0, heading = 0 }) => {
      const box = new THREE.Box2()
      for (const w of [-0.15, 0.15])
        for (const l of [-0.35, 0.35])
          for (const y of [0, 0.7]) {
            const p = new THREE.Vector3(
              x + w * Math.cos(heading) + l * Math.sin(heading),
              y,
              z0 - w * Math.sin(heading) + l * Math.cos(heading),
            ).project(camera)
            box.expandByPoint(new THREE.Vector2(p.x, p.y))
          }
      return box
    })
    let seen = 0,
      all = 0
    for (let r = 1; r <= 6; r++)
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2,
          p = at(mud, (r / 6.5) * Math.cos(a), (r / 6.5) * Math.sin(a)).project(camera)
        all++
        if (!screens.some((b) => b.containsPoint(new THREE.Vector2(p.x, p.y)))) seen++
      }
    expect(seen / all).toBeGreaterThanOrEqual(0.95)
  })

  it('keeps every place two puppies stand at once SLOT_APART apart at aspect 2.4 for 2', () => {
    const { cam } = view(2.4)
    const spots = spotsFor(2.4, 2)
    const { places, fallback } = startPlacesOf(cam, spots, 2)
    expect(fallback).toBe(false)
    // Each one's bed, where it eats and where it starts, and the scale
    const own = spots.beds.map((bed, i) => [
      bed.center,
      mealSpot(spots.bowls[i]!, EAT_REACH),
      places[i]!,
    ])
    const far = (a: { x: number; z: number }, b: { x: number; z: number }) =>
      Math.hypot(a.x - b.x, a.z - b.z)
    for (const a of own[0]!)
      for (const b of own[1]!) expect(far(a, b)).toBeGreaterThanOrEqual(SLOT_APART - 1e-6)
    for (const a of own.flat())
      expect(far(a, spots.scale.center)).toBeGreaterThanOrEqual(SLOT_APART - 1e-6)
    // That is two bodies side by side, beagles the widest, and some room
    const beagle = bodyShape(anatomy(BREEDS.beagle))
    const side = (x: number) => bodyOf({ x, z: 0 }, 0, 'stand', beagle, createBody())
    expect(SLOT_APART).toBeGreaterThanOrEqual(apartBy(side(0), side(0), 1, 0) + 0.08)
  })
})

describe('inMud', () => {
  const spots: Spots = computeSpots(view(1).cam, 1)
  const { mud } = spots

  it.each([[0.5, 0]])(
    'eases off by its distance in the oval’s own axes, at (%f, %f) of its size',
    (u, v) => {
      const turned: Spots = { ...spots, mud: spot(1, 2, 0.5, 0.25, 0.7) }
      const p = at(turned.mud, u, v)
      expect(inMud(turned, p.x, p.z)).toBeCloseTo(1 - smoothstep(0.3, 0.9, Math.hypot(u, v)))
    },
  )

  it('falls off smoothly towards the edge', () => {
    let last = 1
    for (let i = 1; i <= 10; i++) {
      const p = at(mud, i / 10, 0)
      const v = inMud(spots, p.x, p.z)
      expect(v).toBeLessThanOrEqual(last)
      expect(last - v).toBeLessThan(0.35)
      last = v
    }
  })
})

describe('startPlaces', () => {
  it('starts the puppies in open floor, clear of the furniture and the puddle, at aspect 2.4 for 2', () => {
    const { cam } = view(2.4)
    const spots = spotsFor(2.4, 2)
    const places = startPlaces(cam, spots, 2)
    expect(places).toHaveLength(2)
    for (const p of places) {
      const [x, z] = clampPlay(cam, p.x, p.z)
      expect(Math.hypot(x - p.x, z - p.z)).toBeLessThan(1e-9)
      const q = playLocal(cam, p.x, p.z)
      expect(Math.abs(q.side)).toBeLessThanOrEqual(0.85 * q.half + 1e-9)
      // In the near two thirds of the room, so they come in in sight
      expect(q.d).toBeGreaterThanOrEqual(-0.46)
      expect(q.d).toBeLessThanOrEqual(1.21)
      for (const s of [...spots.beds, ...spots.bowls, spots.scale])
        expect(inOval(s, p.x, p.z, 0.3)).toBe(false)
      expect(inOval(spots.mud, p.x, p.z, 0.1)).toBe(false)
      expect(inMud(spots, p.x, p.z)).toBe(0)
    }
    const [a, b] = places
    expect(Math.hypot(a!.x - b!.x, a!.z - b!.z)).toBeGreaterThanOrEqual(SLOT_APART - 1e-6)
    expect(playLocal(cam, a!.x, a!.z).side).toBeLessThan(playLocal(cam, b!.x, b!.z).side)
  })

  it.each([[1, [{ d: 0.16, side: 0.2 }]]] as const)(
    'turns the wanted places of %i into the world, with the headings they want',
    (n, want) => {
      const { cam } = view(1)
      const { places, fallback } = startPlacesOf(cam, null, n)
      expect(fallback).toBe(false)
      expect(places).toStrictEqual(
        want.map((w) => {
          const [x, z] = playWorld(cam, w.d, w.side)
          return 'heading' in w ? { x, z, heading: w.heading } : { x, z }
        }),
      )
    },
  )

  it('takes the wanted places anyway, and says so, where furniture leaves no floor open', () => {
    const { cam } = view(1)
    const full = { ...room(), starts: undefined, scale: spot(0, 0, 50, 50) }
    const wanted = startPlacesOf(cam, null, 2).places
    expect(startPlacesOf(cam, full, 2)).toEqual({ places: wanted, fallback: true })
  })
})

describe('inOval', () => {
  const turned = spot(1, 2, 0.5, 0.3, 0.7)

  it.each([
    ['across the oval, inside', 0.6, 0, true],
    ['along the oval, inside', 0, 0.4, true],
  ])('grown by 0.2, %s', (_, across, along, expected) => {
    const p = at(turned, across / turned.radius, along / turned.depth)
    expect(inOval(turned, p.x, p.z, 0.2)).toBe(expected)
  })

  it('leaves out a point exactly on the rim', () => {
    const flat = spot(1, 2, 0.5, 0.3)
    expect(inOval(flat, 1 + 0.5 + 0.25, 2, 0.25)).toBe(false)
    expect(inOval(flat, 1 + 0.5 + 0.25 - 1e-9, 2, 0.25)).toBe(true)
  })
})

describe('openAt', () => {
  const stay = (x: number, z: number): [number, number] => [x, z]
  const spots = room()

  it.each([['the second bowl', 2.5, 3.1]])('is not open on %s', (_, x, z) => {
    expect(openAt(spots, stay, x, z)).toBe(false)
  })

  it('keeps 0.22 clear of the puddle’s edge, though nothing else is near', () => {
    expect(openAt(spots, stay, 0.64, 3)).toBe(false)
    expect(openAt(spots, stay, 0.9, 3)).toBe(true)
  })

  it.each([
    ['across', 1.5e-3, 0, false],
    ['across, by the very least', 1e-3, 0, true],
    ['along, by the very least', 0, 1e-3, true],
  ])('is not open where the clamp moves it %s by more than a millimetre', (_, dx, dz, expected) => {
    expect(openAt(spots, (x, z) => [x + dx, z + dz], 0, 0)).toBe(expected)
  })

  it.each([
    ['at 0.72 from its middle, by its wider half', 0.5 + 0.22, true],
    ['just short of that', 0.5 + 0.22 - 1e-6, false],
  ])('is open %s', (_, x, expected) => {
    const bed = { ...spots, beds: [spot(0, 0, 0.5, 0.3)] }
    expect(openAt(bed, stay, x, 0)).toBe(expected)
  })
})

describe('nearMud', () => {
  const small = { ...room(), mud: spot(0, 0, 0.1, 0.1) }

  it('is near from the middle of a puddle smaller than the margin', () => {
    expect(nearMud(small, 0, 0, 0.5)).toBe(true)
  })
})

describe('walkRound', () => {
  it.each([
    ['the first bed', (s: Spots) => s.beds[0]!, 0],
    ['the scale', (s: Spots) => s.scale, 4],
  ])('looks up the walk to %s in the list worked out for it', (_, to, k) => {
    const spots = spotsFor(1, 2)
    expect(walkingRound(spots, to(spots))).toBe(spots.walk![k])
    expect(walkingRound({ ...spots, scaleAway: true }, to(spots))).toBe(spots.walkBare![k])
  })

  it('walks round every piece on the way anywhere else', () => {
    const spots = spotsFor(1, 2)
    expect(spots.walk!.at(-1)!.flat()).toHaveLength(furnitureObstacles(spots).length)
  })

  describe('worked out afresh', () => {
    const centres = (groups: readonly (readonly { x: number; z: number }[])[]) =>
      groups
        .flat()
        .map((c) => `${c.x},${c.z}`)
        .sort()

    it.each([
      ['a bed, the scale put away', (s: Spots) => s.beds[0]!, true, ['-3,3', '2,0', '2.5,3']],
    ])('walks round every other piece on its way to %s', (_, to, scaleAway, expected) => {
      const spots = { ...room(), scaleAway }
      expect(centres(walkingRound(spots, to(spots)))).toEqual(expected)
    })
  })
})

describe('showScale', () => {
  const DT = 1 / 60
  const fake = () => {
    const drawn: string[] = [],
      out: number[] = []
    return {
      drawn,
      out,
      scaleReading: (kg: number | null) => void drawn.push(formatKg(kg)),
      scaleOut: (t: number) => void out.push(t),
    }
  }

  it('reads the weight while a puppy stands on it, holds it a while, then goes blank', () => {
    const d = createScaleDisplay(),
      f = fake()
    showScale(d, f, null, false, DT)
    expect(f.drawn).toEqual([])
    for (let t = 0; t < 3; t += DT) showScale(d, f, 4.26, true, DT)
    expect(f.drawn).toEqual(['4,26 kg'])
    for (let t = 0; t < READING_HOLD - 0.1; t += DT) showScale(d, f, null, false, DT)
    expect(f.drawn).toEqual(['4,26 kg'])
    for (let t = 0; t < 0.2; t += DT) showScale(d, f, null, false, DT)
    expect(f.drawn).toEqual(['4,26 kg', ''])
  })

  it('goes blank the moment the hold runs out, and does not count down while blank', () => {
    const d = createScaleDisplay(),
      f = fake()
    showScale(d, f, 4.26, true, DT)
    showScale(d, f, null, false, READING_HOLD - 0.25)
    expect(d.kg).not.toBeNull()
    showScale(d, f, null, false, 0.25)
    expect(d.kg).toBeNull()
    showScale(d, f, null, false, 1)
    expect(d.hold).toBe(0)
  })

  it('draws again only when the hundredths change, or on furniture laid out anew', () => {
    const d = createScaleDisplay(),
      f = fake(),
      g = fake()
    showScale(d, f, 4.311, true, DT)
    showScale(d, f, 4.314, true, DT)
    showScale(d, f, 4.36, true, DT)
    expect(f.drawn).toEqual(['4,31 kg', '4,36 kg'])
    showScale(d, g, 4.36, true, DT)
    expect(g.drawn).toEqual(['4,36 kg'])
  })

  it('stays out while it reads after the puppy steps off, then goes away in SCALE_POP', () => {
    const d = createScaleDisplay(),
      f = fake()
    for (let t = 0; t < 2; t += DT) showScale(d, f, 4.26, true, DT)
    for (let t = 0; t < READING_HOLD - 0.1; t += DT) showScale(d, f, null, false, DT)
    expect(f.out.at(-1)).toBe(1)
    for (let t = 0; t < 0.1 + SCALE_POP / 2; t += DT) showScale(d, f, null, false, DT)
    expect(f.out.at(-1)).toBeGreaterThan(0)
    expect(f.out.at(-1)).toBeLessThan(1)
    for (let t = 0; t < SCALE_POP; t += DT) showScale(d, f, null, false, DT)
    expect(f.out.at(-1)).toBe(0)
  })
})

describe('showBowls', () => {
  it('tells each bowl which special food is in it', () => {
    const foods: (FoodId | null)[] = []
    showBowls({ bowlFill: (place, _level, food) => void (foods[place] = food) }, [
      { place: 0, bowl: 1, food: 'premium' },
      { place: 1, bowl: 0.5, food: null },
    ])
    expect(foods).toEqual(['premium', null])
  })
})

describe('scaleReadout', () => {
  it('uploads the display again only when the text it shows changes', () => {
    const screen = {
      width: 240,
      height: 80,
      getContext: () => null,
    } as unknown as HTMLCanvasElement
    const readout = scaleReadout(screen)
    // A new CanvasTexture is already due one upload
    const first = readout.map.version
    const uploads = () => readout.map.version - first
    readout.show(null)
    expect(uploads()).toBe(1)
    for (let i = 0; i < 120; i++) readout.show(null)
    expect(uploads()).toBe(1)
    for (let i = 0; i < 120; i++) readout.show(4.261 + i * 0.00003)
    expect(uploads()).toBe(2)
    readout.show(4.27)
    readout.show(null)
    readout.show(null)
    expect(uploads()).toBe(4)
  })
})

describe('the kibble', () => {
  it('has its bounding sphere around the whole mound before the bowl is emptied', () => {
    const { kibble } = bowl(new THREE.Texture())
    // What addFurniture does before the first render
    kibble.count = 0
    const sphere = kibble.boundingSphere
    expect(sphere).not.toBeNull()
    expect(sphere!.radius).toBeGreaterThan(0.05)
    kibble.count = KIBBLE
    expect(kibble.count).toBe(110)
    expect(kibble.boundingSphere!.radius).toBe(sphere!.radius)
  })
})
