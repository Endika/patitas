// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { slow } from '../../slow'
import { bedSlots, mealSpot } from '@/engine/motion/routine'
import { createBackdrop, SPLIT, STRIP_HALF } from '@/engine/room/backdrop'
import {
  cameraPosition,
  clampPlay,
  createCamera,
  fitCamera,
  PLAY,
  playHalf,
  playLocal,
} from '@/engine/room/camera'
import {
  BOWL_STEP,
  computeSpots,
  inMud,
  inOval,
  SLOT_APART,
  startPlaces,
  startPlacesOf,
  type Spot,
  type Spots,
} from '@/engine/room/furniture'
import { bowlMats } from '@/engine/room/furnitureModels'
import { DORADO_BED, EAT_REACH } from '@/engine/room/layout'

const COUNTS = [1, 2] as const
type Table = (readonly [number, 1 | 2])[]
/** Every screen from tall phones to wide desktops, in steps of 0.05. */
const SWEEP: Table = Array.from({ length: 41 }, (_, i) => +(0.4 + i * 0.05).toFixed(2)).flatMap(
  (aspect) => COUNTS.map((n) => [aspect, n] as const),
)
/** Wider still, from 0.3 to 3.5, for what must hold at any aspect. */
const WIDE: Table = Array.from({ length: 65 }, (_, i) => +(0.3 + i * 0.05).toFixed(2)).flatMap(
  (aspect) => COUNTS.map((n) => [aspect, n] as const),
)
const CASES: Table = [0.46, 1, 1.23, 2.1].flatMap((aspect) =>
  COUNTS.map((n) => [aspect, n] as const),
)

/** Each room is laid out once and shared by the checks. */
const laidOut = new Map<string, Spots>()
const spotsFor = (aspect: number, n: 1 | 2) => {
  const key = `${aspect} ${n}`
  if (!laidOut.has(key)) laidOut.set(key, computeSpots(view(aspect).cam, n))
  return laidOut.get(key)!
}

type Bad = (what: string) => void
/** Runs a check at every row of a table and returns what went wrong, each with its aspect. */
const sweep = (table: Table, check: (aspect: number, n: 1 | 2, bad: Bad) => void) => {
  const wrong: string[] = []
  for (const [aspect, n] of table)
    check(aspect, n, (what) => void wrong.push(`${aspect} for ${n}: ${what}`))
  return wrong
}
const kind = (name: string) => name.replace(/\d+$/, '')

const pieces = (spots: Spots): [string, Spot][] => [
  ...spots.beds.map((s, i): [string, Spot] => [`bed${i}`, s]),
  ...spots.bowls.map((s, i): [string, Spot] => [`bowl${i}`, s]),
  ['scale', spots.scale],
  ['garden', spots.garden],
  ['mud', spots.mud],
]
/** The pieces with a centre a puppy goes to: all but the garden, which holds the puddle. */
const named = (spots: Spots) => pieces(spots).filter(([name]) => name !== 'garden')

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

const rim = (s: Spot, n = 96) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    return at(s, Math.cos(a), Math.sin(a))
  })

/** Edge-to-edge distance between two footprints, from points along both outlines. */
const gap = (a: Spot, b: Spot) => {
  let best = Infinity
  for (const p of rim(a)) for (const q of rim(b)) best = Math.min(best, p.distanceTo(q))
  return best
}

describe('computeSpots at every aspect', () => {
  it(
    'lays out a bed and a bowl for each puppy, left first',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const { beds, bowls, fallback } = spotsFor(aspect, n)
        if (fallback) bad('fallback')
        if (beds.length !== n || bowls.length !== n) bad('count')
        for (const row of [beds, bowls])
          for (let i = 1; i < row.length; i++) {
            const l = playLocal(cam, row[i - 1]!.center.x, row[i - 1]!.center.z),
              r = playLocal(cam, row[i]!.center.x, row[i]!.center.z)
            if (!(r.side > l.side)) bad('not left first')
            // A second bed or bowl may stand in front of the first, never behind it
            if (!(r.d <= l.d + 1e-9)) bad('behind the first')
          }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'puts every spot inside the play area',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        for (const [name, { center }] of named(spotsFor(aspect, n))) {
          const [x, z] = clampPlay(cam, center.x, center.z)
          if (!(Math.hypot(x - center.x, z - center.z) < 1e-9)) bad(`${name} out of play`)
          if (center.y !== 0) bad(`${name} off the floor`)
        }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps every footprint on screen',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { camera } = view(aspect)
        for (const [name, spot] of pieces(spotsFor(aspect, n)))
          for (const p of rim(spot, 32)) {
            const q = p.project(camera)
            if (!(Math.abs(q.x) < 1) || !(Math.abs(q.y) < 1)) bad(`${name} off screen`)
          }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps different pieces at least 0.5 apart',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const list = named(spotsFor(aspect, n))
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const [na, a] = list[i]!,
              [nb, b] = list[j]!
            if (kind(na) === kind(nb)) continue
            // A bowl and the scale may stand a puppy's personal space apart
            const front = [kind(na), kind(nb)].sort().join() === 'bowl,scale'
            if (
              !(Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z) > (front ? 0.45 : 0.5))
            )
              bad(`${na}-${nb} too close`)
          }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'leaves at least 0.1 between footprints',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const list = pieces(spotsFor(aspect, n))
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const [na, a] = list[i]!,
              [nb, b] = list[j]!
            if (gap(a, b) < 0.1) bad(`${na}-${nb} touching`)
          }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps the puddle on the grass, its middle well in the play area',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const { mud } = spotsFor(aspect, n)
        // The drawn rim wobbles out to 1.08 of the oval
        for (const p of rim({ ...mud, radius: 1.08 * mud.radius, depth: 1.08 * mud.depth }))
          if (!(playLocal(cam, p.x, p.z).side < SPLIT - STRIP_HALF)) bad('rim off the grass')
        const c = playLocal(cam, mud.center.x, mud.center.z)
        if (Math.abs(c.side) > c.half - 0.05) bad('middle too wide')
        if (c.d < PLAY.near + 0.1) bad('middle too near')
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'makes the puddle three times as big as it was',
    () => {
      const wrong = sweep(WIDE, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const { mud } = spotsFor(aspect, n)
        // It was 0.55 of a garden 0.7 as wide as deep, its depth 0.35 of the play area's half width
        const was = Math.min(0.8, Math.max(0.45, 0.35 * playHalf(cam, 0.8)))
        if (mud.radius * mud.depth < 3 * (0.55 * 0.7 * was) * (0.55 * was)) bad('too small')
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'puts the garden place on the grass, in play and clear of the puddle',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const { garden, mud } = spotsFor(aspect, n)
        const backdrop = createBackdrop(cam)
        for (const p of rim(garden))
          if (backdrop.zoneAt(p.x, p.z) !== 'garden') bad('off the garden')
        backdrop.dispose()
        const c = playLocal(cam, garden.center.x, garden.center.z)
        if (Math.abs(c.side) > c.half - 0.1 + 1e-9) bad('out of play')
        if (gap(garden, mud) < 0.3) bad('too near the puddle')
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'leaves most of the puddle in sight of one puppy at its start',
    () => {
      const wrong = sweep(
        SWEEP.filter(([, n]) => n === 1),
        (aspect, n, bad) => {
          const { cam, camera } = view(aspect)
          const spots = spotsFor(aspect, n),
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
          if (seen / all < 0.95) bad('puddle hidden')
        },
      )
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps the beds, bowls and scale in the house',
    () => {
      const wrong = sweep(CASES, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        const backdrop = createBackdrop(cam)
        const local = (v: THREE.Vector3) => playLocal(cam, v.x, v.z)
        for (const [name, s] of named(spots).filter(([k]) => k !== 'mud' && k !== 'scale'))
          if (backdrop.zoneAt(s.center.x, s.center.z) !== 'house') bad(`${name} not in the house`)
        // Where the house has no room left at its front, the scale stands just outside it, by the strip
        const scale = local(spots.scale.center)
        if (
          backdrop.zoneAt(spots.scale.center.x, spots.scale.center.z) === 'garden' &&
          scale.side + spots.scale.radius < SPLIT - STRIP_HALF - 0.1 - 1e-9
        )
          bad('scale far from the strip')
        backdrop.dispose()
        if (!(local(spots.garden.center).side < SPLIT)) bad('garden in the house')
        if (!(local(spots.mud.center).side < SPLIT)) bad('puddle in the house')
        // The first bed against the wall; side by side wherever the wall has room for both
        if (Math.abs(local(spots.beds[0]!.center).d - 1.7) >= 0.005) bad('first bed off the wall')
        if (n === 2 && aspect >= 1.5 && Math.abs(local(spots.beds[1]!.center).d - 1.7) >= 0.005)
          bad('second bed off the wall')
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'carries the starts the layout found with it, the same as looked for anew',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        if (spots.starts?.length !== n) bad('wrong count')
        if (startPlaces(cam, spots, n) !== spots.starts) bad('not the carried starts')
        const anew = startPlaces(cam, { ...spots, starts: undefined }, n)
        const near = (a: number, b: number) => Math.abs(a - b) < 5e-10
        spots.starts?.forEach((p, i) => {
          if (
            !near(p.x, anew[i]!.x) ||
            !near(p.z, anew[i]!.z) ||
            !near(p.heading ?? 0, anew[i]!.heading ?? 0)
          )
            bad(`start ${i} differs`)
        })
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps every bed, bowl and mat off the grass',
    () => {
      const wrong = sweep(WIDE, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        const grass = SPLIT - STRIP_HALF
        const local = (v: { x: number; z: number }) => playLocal(cam, v.x, v.z)
        // A bed lies over the doorway strip by 15 % of its radius at most, never past the strip
        for (const s of spots.beds)
          for (const p of rim(s)) {
            if (local(p).side < SPLIT + STRIP_HALF - 0.15 * s.radius - 1e-6)
              bad('bed over the strip')
            if (local(p).side < grass - 1e-6) bad('bed on the grass')
          }
        // A bowl, and the mat under it, may be on the strip
        for (const s of spots.bowls)
          for (const p of rim(s)) if (local(p).side < grass - 1e-6) bad('bowl on the grass')
        for (const mat of bowlMats(cam, spots))
          if (local(mat).side - mat.across < grass - 1e-6) bad('mat on the grass')
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps every mat its full size, rounded, under all of its bowls',
    () => {
      const wrong = sweep(WIDE, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n),
          mats = bowlMats(cam, spots),
          local = (v: { x: number; z: number }) => playLocal(cam, v.x, v.z)
        // 0.18 across from the middle of a lone bowl, and the row's half length more under two
        const full = mats.length === 1 ? ((n - 1) * BOWL_STEP) / 2 + 0.18 : 0.18
        for (const mat of mats) if (Math.abs(mat.across - full) >= 5e-10) bad('mat not full size')
        spots.bowls.forEach((b, i) => {
          const mat = local(mats[mats.length === 1 ? 0 : i]!),
            across = mats[mats.length === 1 ? 0 : i]!.across,
            here = local(b.center)
          if (here.side - b.radius < mat.side - across - 1e-9) bad(`bowl ${i} past the mat's left`)
          if (here.side + b.radius > mat.side + across + 1e-9) bad(`bowl ${i} past the mat's right`)
        })
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps every place two puppies stand at once SLOT_APART apart',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        const { places, fallback } = startPlacesOf(cam, spots, n)
        if (fallback) bad('fallback')
        // Each one's bed, where it eats and where it starts, and the scale
        const own = spots.beds.map((bed, i) => [
          bed.center,
          mealSpot(spots.bowls[i]!, EAT_REACH),
          places[i]!,
        ])
        const far = (a: { x: number; z: number }, b: { x: number; z: number }) =>
          Math.hypot(a.x - b.x, a.z - b.z)
        if (n === 2) {
          for (const a of own[0]!)
            for (const b of own[1]!) if (far(a, b) < SLOT_APART - 1e-6) bad('places too close')
          for (const a of own.flat())
            if (far(a, spots.scale.center) < SLOT_APART - 1e-6) bad('place too close to the scale')
        }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'puts the bowls in front of the beds, where one eating stands clear of them',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        // The longest muzzle of the breeds, and the rump behind it
        for (const bowl of spots.bowls) {
          const eat = mealSpot(bowl, 0.36)
          const rump = new THREE.Vector3(
            eat.x - Math.sin(eat.heading) * 0.15,
            0,
            eat.z - Math.cos(eat.heading) * 0.15,
          )
          for (const bed of spots.beds)
            for (const p of [eat, rump]) if (inOval(bed, p.x, p.z, 0.17)) bad('eating on a bed')
        }
        // Bowls on their mat in the middle depth of the room unless a bed in front needs the room
        if (n === 1 || aspect >= 1.35)
          for (const bowl of spots.bowls) {
            const d = playLocal(cam, bowl.center.x, bowl.center.z).d
            if (d < 0.58 || d > 0.65) bad('bowl off the middle depth')
          }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'keeps each sleeper and its overhang on screen',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam, camera } = view(aspect)
        const spots = spotsFor(aspect, n)
        const facing = cam.az
        const ux = Math.cos(facing),
          uz = -Math.sin(facing)
        const vx = Math.sin(facing),
          vz = Math.cos(facing)
        // A curled sleeper reaches 0.45 across its bed (its head turned outwards, ears and all),
        // measured on the shots, and its head up to 0.3 towards the camera; the rim may reach further
        const slots = bedSlots(spots)
        if (slots.length !== n) bad('wrong slot count')
        for (const [i, slot] of slots.entries()) {
          const reach = Math.max(0.45, spots.beds[i]!.radius)
          for (const off of [-reach, reach])
            for (const ahead of [0, 0.3])
              for (const y of [0, 0.4]) {
                const p = new THREE.Vector3(
                  slot.x + ux * off + vx * ahead,
                  y,
                  slot.z + uz * off + vz * ahead,
                ).project(camera)
                if (Math.abs(p.x) > 0.95) bad(`sleeper ${i} off screen`)
              }
        }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'gives each puppy a bed a curled dorado fits in',
    () => {
      const wrong = sweep(
        SWEEP.filter(([, n]) => n === 2),
        (aspect, _n, bad) => {
          const ratio = 0.34 / 0.42
          const near = (a: number, b: number) => Math.abs(a - b) < 0.005
          const [alone] = spotsFor(aspect, 1).beds
          if (alone!.radius < 0.48) bad('lone bed too small')
          if (!near(alone!.depth / alone!.radius, ratio)) bad('lone bed shape')
          // Two may be smaller on a narrow screen, never below a curled dorado's reach and its bolster
          for (const bed of spotsFor(aspect, 2).beds) {
            if (bed.radius < DORADO_BED - 1e-9) bad('bed under a dorado')
            if (bed.radius > 0.42) bad('bed over 0.42')
            if (!near(bed.depth / bed.radius, ratio)) bad('bed shape')
            if (aspect >= 1 && bed.radius !== 0.42) bad('bed not 0.42 on a wide screen')
          }
        },
      )
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it(
    'starts the puppies in open floor, clear of the furniture and the puddle',
    () => {
      const wrong = sweep(SWEEP, (aspect, n, bad) => {
        const { cam } = view(aspect)
        const spots = spotsFor(aspect, n)
        const places = startPlaces(cam, spots, n)
        if (places.length !== n) bad('wrong count')
        for (const p of places) {
          const [x, z] = clampPlay(cam, p.x, p.z)
          if (!(Math.hypot(x - p.x, z - p.z) < 1e-9)) bad('out of play')
          const q = playLocal(cam, p.x, p.z)
          if (Math.abs(q.side) > 0.85 * q.half + 1e-9) bad('too far aside')
          // In the near two thirds of the room, so they come in in sight
          if (q.d < -0.46 || q.d > 1.21) bad('out of the near two thirds')
          for (const s of [...spots.beds, ...spots.bowls, spots.scale])
            if (inOval(s, p.x, p.z, 0.3)) bad('on a piece')
          if (inOval(spots.mud, p.x, p.z, 0.1)) bad('on the puddle')
          if (inMud(spots, p.x, p.z) !== 0) bad('in the mud')
        }
        if (n === 2) {
          const [a, b] = places
          if (Math.hypot(a!.x - b!.x, a!.z - b!.z) < SLOT_APART - 1e-6) bad('starts too close')
          if (!(playLocal(cam, a!.x, a!.z).side < playLocal(cam, b!.x, b!.z).side))
            bad('not left first')
        }
      })
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it.each(COUNTS)(
    'at every aspect from 0.3 to 3.5 in steps of 0.01 for %i, keeps every rule, in play, and the scale in the house or by the strip',
    (n) => {
      const grass = SPLIT - STRIP_HALF,
        wrong: string[] = []
      for (let k = 0; k <= 320; k++) {
        const aspect = +(0.3 + k * 0.01).toFixed(2),
          { cam } = view(aspect),
          spots = computeSpots(cam, n)
        // Below LAYOUT_ASPECT the room is laid out as for it: everything must still be in play here
        if (spots.fallback || startPlacesOf(cam, spots, n).fallback)
          wrong.push(`${aspect} fallback`)
        for (const [name, { center }] of named(spots)) {
          const [x, z] = clampPlay(cam, center.x, center.z)
          if (Math.hypot(x - center.x, z - center.z) > 1e-9)
            wrong.push(`${aspect} ${name} out of play`)
        }
        const scale = playLocal(cam, spots.scale.center.x, spots.scale.center.z)
        const inHouse = scale.side - spots.scale.radius >= SPLIT + STRIP_HALF - 1e-9
        if (!inHouse && scale.side + spots.scale.radius < grass - 0.1 - 1e-9)
          wrong.push(
            `${aspect} scale ${(grass - scale.side - spots.scale.radius).toFixed(2)} off the strip`,
          )
      }
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it.each(COUNTS)(
    'at every aspect from 0.3 to 3.5 in steps of 0.01 for %i, lays a soft rug in the house, clear of every piece and mat',
    (n) => {
      const wrong: string[] = []
      for (let k = 0; k <= 320; k++) {
        const aspect = +(0.3 + k * 0.01).toFixed(2),
          { cam } = view(aspect),
          spots = computeSpots(cam, n),
          { rug } = spots
        if (!rug) {
          wrong.push(`${aspect} no rug`)
          continue
        }
        const local = (v: { x: number; z: number }) => playLocal(cam, v.x, v.z)
        const edge = rim(rug)
        // In the house, past the strip
        if (edge.some((p) => local(p).side < SPLIT + STRIP_HALF))
          wrong.push(`${aspect} off the house`)
        for (const [name, s] of named(spots).filter(([k]) => k !== 'mud'))
          if (gap(rug, s) < 0.05) wrong.push(`${aspect} on ${name}`)
        for (const mat of bowlMats(cam, spots)) {
          const m = local(mat)
          if (
            edge.some((p) => {
              const q = local(p)
              return (
                Math.abs(q.side - m.side) < mat.across + 0.05 &&
                Math.abs(q.d - m.d) < mat.along + 0.05
              )
            })
          )
            wrong.push(`${aspect} on a mat`)
        }
      }
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )
})
