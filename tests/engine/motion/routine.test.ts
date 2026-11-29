// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { BREEDS, type Persona } from '@/domain/breeds'
import {
  addMess,
  createCare,
  HAPPINESS_DRIFT_PER_HOUR,
  MESS_GLOOM_MAX,
  type Care,
  type MessKind,
} from '@/domain/care'
import { legRigs } from '@/engine/motion/ik'
import {
  createLegStates,
  createMotionState,
  goTo,
  stepLocomotion,
  type LegState,
  type MotionState,
} from '@/engine/motion/locomotion'
import { POSE_TIME, POSES, setPose, stepPoses } from '@/engine/motion/poses'
import {
  approach,
  backOff,
  clearTurn,
  offSegment,
  bedSlots,
  BEG_EVERY,
  createPeer,
  createRoutineState,
  followBed,
  forgetMovedRoute,
  forgetRoute,
  giveWay,
  goToMud,
  goWeigh,
  holdStill,
  keepsEating,
  MEAL_TIME,
  mealSpot,
  MUD_EVERY,
  RELIEF_TIME,
  letGo,
  routePlaces,
  routeSpot,
  seePeer,
  relieveNow,
  SPLASH_TIME,
  stepAside,
  stepRoutine,
  STUCK,
  staysPut,
  touch,
  tuckIn,
  WEIGH_TIME,
  walking,
  weighing,
  wallowing,
  type Peer,
  type Routine,
  type RoutineCtx,
  type RoutePlaces,
  type RoutineState,
} from '@/engine/motion/routine'
import { createDirt, meanDirt, mudDepth, stepDirt } from '@/engine/puppy/dirt'
import { anatomy } from '@/engine/puppy/anatomy'
import {
  clampPlay,
  createCamera,
  fitCamera,
  PLAY,
  playHalf,
  playLocal,
  playWorld,
} from '@/engine/room/camera'
import { bodyOf, bodyShape, createBody } from '@/engine/room/bodies'
import { separate } from '@/engine/room/crowd'
import {
  computeSpots,
  createScaleDisplay,
  READING_HOLD,
  SCALE_POP,
  showScale,
  inMud,
  inOval,
  startPlaces,
  type Circle,
  type Spot,
  type Spots,
} from '@/engine/room/furniture'
import { reachOf, type ClampTo } from '@/engine/room/apart'
import { seeded } from '../seeded'
import { meanOf, standIn } from '../puppy/standIn'

const DT = 1 / 60
const A = anatomy(BREEDS.shiba)
const SHAPE = bodyShape(A)
const cam = fitCamera(createCamera(), 0.46)
const SPOTS = computeSpots(cam, 1),
  SPOTS2 = computeSpots(cam, 2),
  STARTS2 = startPlaces(cam, SPOTS2, 2)
const clamp = (x: number, z: number) => clampPlay(cam, x, z)
const at = (h: number, min = 0) => new Date(2026, 9, 18, h, min).getTime()
/** How far ahead of its body a shiba's mouth meets the bowl. */
const MUZZLE = 0.45
const base = { breed: BREEDS.shiba, muzzle: MUZZLE, clamp }

interface Pup {
  r: RoutineState
  m: MotionState
  legs: LegState[]
  care: Care
  /** How full its bowl is. */
  bowl: number
  seen: Routine[]
  /** Seconds spent in each routine. */
  time: Partial<Record<Routine, number>>
  fed: number
  /** What it left on the floor, in world coordinates, as the room keeps it. */
  left: { kind: MessKind; x: number; z: number }[]
  /** Times it stepped onto the scale. */
  weighed: number
  /** Times it sniffed noses with the other, and played a game with it to its end. */
  greeted: number
  played: number
  /** Its character, as the other sees it and as it greets. */
  persona: Persona
}

function pup(x: number, z: number, energy = 0.8, hunger = 0.3, bowl = 0): Pup {
  const m = createMotionState()
  m.pos.set(x, 0, z)
  return {
    r: createRoutineState(),
    m,
    legs: createLegStates(legRigs(A), m),
    care: { ...createCare(BREEDS.shiba, 0), energy, hunger },
    bowl,
    seen: [],
    time: {},
    fed: 0,
    left: [],
    weighed: 0,
    greeted: 0,
    played: 0,
    persona: BREEDS.shiba.defaultPersona,
  }
}

/**
 * Runs the puppies for `secs` the way the room does: routine, poses, steps, then apart. Each one's
 * place is its index, unless `places` says otherwise.
 */
function run(
  pups: Pup[],
  secs: number,
  now: number,
  spots: Spots = SPOTS,
  each?: () => void,
  places?: number[],
  more: Partial<RoutineCtx> = {},
) {
  const random = seeded(1)
  const peers = pups.map(() => createPeer(BREEDS.shiba.defaultPersona))
  for (let n = 0; n < secs / DT; n++) {
    // As the room does: each of two sees the other as it stood before either moves
    if (pups.length === 2) pups.forEach((p, i) => seePeer(peers[i]!, p.r, p.m, p.persona, false))
    for (const [i, p] of pups.entries()) {
      const ctx: RoutineCtx = {
        ...base,
        now: now + n * DT * 1000,
        care: p.care,
        spots,
        place: places?.[i] ?? i,
        bowl: p.bowl,
        random,
        social: p.persona.social,
        ...(pups.length === 2 && { peer: peers[1 - i] }),
        ...more,
      }
      const ev = stepRoutine(p.r, p.m, ctx, DT)
      p.care = ev.care
      p.bowl = ev.bowl
      if (ev.fed) p.fed++
      if (ev.weighed) p.weighed++
      if (ev.greeted) p.greeted++
      if (ev.played) p.played++
      if (ev.mess) {
        p.left.push({ ...ev.mess })
        p.care = addMess(p.care, { ...ev.mess, createdAt: ctx.now })
      }
      p.time[p.r.routine] = (p.time[p.r.routine] ?? 0) + DT
      if (p.seen.at(-1) !== p.r.routine) p.seen.push(p.r.routine)
      stepPoses(p.m, DT)
      stepLocomotion(p.m, p.legs, DT)
    }
    // As the room does: the scale is the weighed puppy's, then their bodies keep apart
    const owner = pups.find((p) => weighing(p.r))
    const c = more.clamp ?? clamp
    const clampTo = (p: { x: number; z: number }) => {
      ;[p.x, p.z] = c(p.x, p.z)
    }
    const ms = pups.map((p) => p.m)
    const bodies = ms.map((m) => bodyOf(m.pos, m.heading, m.pose, SHAPE, createBody()))
    separate(
      ms,
      bodies,
      clampTo,
      pups.map((p) => staysPut(p.r)),
      DT,
      owner ? { owner: owner.m, x: spots.scale.center.x, z: spots.scale.center.z, r: 0.5 } : null,
    )
    giveWay(
      pups.map((p) => p.r),
      ms,
      bodies,
      pups.map((p) => p.r.routine === 'none' && p.m.pose === 'stand' && !p.r.held),
      c,
      spots,
    )
    each?.()
  }
}

/** Where a point lies in a bed's oval: below 1 is inside. */
const inBed = (m: MotionState, bed: Spot = SPOTS.beds[0]!) => {
  const { center, radius, depth, facing } = bed
  const rx = m.pos.x - center.x,
    rz = m.pos.z - center.z
  const u = (rx * Math.cos(facing) - rz * Math.sin(facing)) / radius,
    v = (rx * Math.sin(facing) + rz * Math.cos(facing)) / depth
  return Math.hypot(u, v)
}

describe('stepRoutine', () => {
  it('sends both puppies to their own beds at 20:00, where they turn round and fall asleep', () => {
    const a = pup(-0.1, 0),
      b = pup(0.35, 0)
    let turned = 0,
      last = a.m.heading
    run([a, b], 40, at(20), SPOTS2, () => {
      if (a.r.routine === 'toBed') turned += Math.abs(a.m.heading - last)
      last = a.m.heading
    })
    ;[a, b].forEach((p, i) => {
      const bed = SPOTS2.beds[i]!
      expect(p.seen).toEqual(['toBed', 'sleeping'])
      expect(p.m.pose).toBe('sleep')
      expect(inBed(p.m, bed)).toBeLessThan(0.25)
      expect(Math.hypot(p.m.pos.x - bed.center.x, p.m.pos.z - bed.center.z)).toBeLessThan(0.1)
    })
    expect([a.m.sleepSide, b.m.sleepSide]).toEqual([-1, 1])
    expect(turned).toBeGreaterThan(Math.PI * 2 - 0.3)
  })

  it('goes to the bed of its place in the room, wherever it starts', () => {
    const a = pup(0.35, 0),
      b = pup(-0.1, 0)
    run([a, b], 50, at(20), SPOTS2, undefined, [0, 1])
    expect(inBed(a.m, SPOTS2.beds[0]!)).toBeLessThan(0.25)
    expect(inBed(b.m, SPOTS2.beds[1]!)).toBeLessThan(0.25)
    expect([a.r.routine, b.r.routine]).toEqual(['sleeping', 'sleeping'])
  })

  it('left alone, a sleeper is carried to the one bed and one on its way heads there', () => {
    const body = (p: Pup) => [p.m.pos, ...p.legs.flatMap((L) => [L.planted, L.from, L.land, L.pos])]
    const move = (p: Pup, from: Spot, to: Spot) => {
      forgetRoute(p.r, p.m)
      followBed(p.r, body(p), to.center.x - from.center.x, to.center.z - from.center.z)
    }
    const one = SPOTS.beds[0]!
    // Asleep in the right-hand bed when the left-hand puppy leaves
    const a = pup(-0.1, 0),
      b = pup(0.35, 0)
    run([a, b], 40, at(20), SPOTS2)
    expect(b.r.routine).toBe('sleeping')
    move(b, SPOTS2.beds[1]!, one)
    expect(b.r.routine).toBe('sleeping')
    expect(inBed(b.m, one)).toBeLessThan(0.25)
    run([b], 2, at(20, 1), SPOTS)
    expect(b.r.routine).toBe('sleeping')
    // On the way there
    const c = pup(-0.1, 0),
      d = pup(0.35, 0)
    run([c, d], 1, at(20), SPOTS2)
    expect(d.r.routine).toBe('toBed')
    move(d, SPOTS2.beds[1]!, one)
    expect([d.r.routine, d.m.goal]).toEqual(['none', null])
    run([d], 40, at(20, 1), SPOTS)
    expect(d.seen.slice(-2)).toEqual(['toBed', 'sleeping'])
    expect(inBed(d.m, one)).toBeLessThan(0.25)
  })

  it('walks round furniture in the way, but not round the bed it is going to', () => {
    const p = pup(-0.2, -0.3)
    const bed = SPOTS.beds[0]!.center,
      bowl = SPOTS.bowls[0]!
    const mid = { x: (p.m.pos.x + bed.x) / 2, z: (p.m.pos.z + bed.z) / 2 }
    const spots: Spots = {
      ...SPOTS,
      bowls: [{ ...bowl, center: bowl.center.clone().set(mid.x, 0, mid.z) }],
    }
    let nearest = Infinity
    run([p], 30, at(21), spots, () => {
      nearest = Math.min(nearest, Math.hypot(p.m.pos.x - mid.x, p.m.pos.z - mid.z))
    })
    expect(nearest).toBeGreaterThan(bowl.radius)
    expect(p.r.routine).toBe('sleeping')
  })

  it('stretches when touched asleep, then stays up until 90 s pass without a touch at night', () => {
    const p = pup(0, 0)
    run([p], 40, at(22))
    expect(p.r.routine).toBe('sleeping')
    let yawns = 0,
      bowed = 0
    expect(touch(p.r)).toBe(true)
    for (let n = 0; n < 1.6 / DT; n++) {
      const ev = stepRoutine(
        p.r,
        p.m,
        { ...base, now: at(22, 1), care: p.care, spots: SPOTS, place: 0, bowl: 0 },
        DT,
      )
      if (ev.yawn) yawns++
      bowed = Math.max(bowed, p.m.bowGoal)
      if (p.seen.at(-1) !== p.r.routine) p.seen.push(p.r.routine)
      stepPoses(p.m, DT)
      stepLocomotion(p.m, p.legs, DT)
    }
    expect(p.seen.slice(-2)).toEqual(['stretch', 'none'])
    expect([yawns, bowed]).toEqual([1, 1])
    expect(p.m.pose).toBe('stand')
    run([p], 88, at(22, 2))
    expect(p.r.routine).toBe('none')
    run([p], 6, at(22, 4))
    expect(p.seen.slice(-3)).toEqual(['none', 'toBed', 'sleeping'])
  })

  it('by day sleeps only when tired, and wakes by itself once rested', () => {
    const tired = pup(0, 0, 0.1),
      fresh = pup(0.3, 0, 0.9)
    run([tired], 40, at(12))
    run([fresh], 40, at(12))
    expect(tired.r.routine).toBe('sleeping')
    expect(fresh.seen).toEqual(['none'])
    tired.care = { ...tired.care, energy: 0.85 }
    run([tired], 1, at(13))
    expect(tired.r.routine).toBe('sleeping')
    tired.care = { ...tired.care, energy: 0.9 }
    run([tired], 2, at(13))
    expect(tired.seen.slice(-2)).toEqual(['stretch', 'none'])
  })

  it('rests asleep and tires slowly while walking about', () => {
    const p = pup(0, 0, 0.5)
    tuckIn(p.r, p.m)
    const ctx = { ...base, now: at(23), care: p.care, spots: SPOTS, place: 0, bowl: 0 }
    expect(stepRoutine(p.r, p.m, ctx, 3600).care.energy).toBeCloseTo(0.75)
    const awake = pup(0, 0, 0.5)
    awake.m.speed = 0.3
    const day = { ...ctx, now: at(12), care: awake.care }
    expect(stepRoutine(awake.r, awake.m, day, 60).care.energy).toBeLessThan(0.5)
    awake.m.speed = 0
    expect(stepRoutine(awake.r, awake.m, day, 60).care.energy).toBe(0.5)
  })

  it('gets hungry, settles its mood and loses a little weight on the move, every few seconds', () => {
    const sleeper = pup(0, 0, 0.5, 0.3)
    tuckIn(sleeper.r, sleeper.m)
    const night = { ...base, now: at(23), care: sleeper.care, spots: SPOTS, place: 0, bowl: 0 }
    const once = stepRoutine(sleeper.r, sleeper.m, night, 1).care
    expect(once.hunger).toBe(0.3)
    expect(
      stepRoutine(sleeper.r, sleeper.m, { ...night, care: once }, 3599).care.hunger,
    ).toBeCloseTo(0.42)
    const glad = { ...night, care: { ...once, happiness: 1 } }
    expect(stepRoutine(sleeper.r, sleeper.m, glad, 3600).care.happiness).toBeCloseTo(0.95)
    const walker = pup(0, 0, 0.8, 0.3)
    walker.m.speed = 0.3
    const day = { ...night, now: at(12), care: walker.care }
    const walked = stepRoutine(walker.r, walker.m, day, 600).care
    expect(walked.weightKg).toBeCloseTo(walker.care.weightKg - 0.04)
  })

  it('gives way to play: a busy puppy leaves the bed and starts counting again', () => {
    const p = pup(0, 0)
    tuckIn(p.r, p.m)
    stepRoutine(
      p.r,
      p.m,
      { ...base, now: at(23), care: p.care, spots: SPOTS, place: 0, bowl: 0, busy: true },
      DT,
    )
    expect([p.r.routine, p.r.idle]).toEqual(['none', 0])
  })

  it('wakes when something else stands it up', () => {
    const p = pup(0, 0)
    tuckIn(p.r, p.m)
    p.m.pose = 'stand'
    stepRoutine(
      p.r,
      p.m,
      { ...base, now: at(23), care: p.care, spots: SPOTS, place: 0, bowl: 0 },
      DT,
    )
    expect(p.r.routine).toBe('none')
    expect(touch(p.r)).toBe(false)
  })
})

describe('meals', () => {
  /** Distance from the body to where it stands to eat from bowl `i`. */
  const offMeal = (p: Pup, spots: Spots, i: number) => {
    const s = mealSpot(spots.bowls[i]!, MUZZLE)
    return Math.hypot(p.m.pos.x - s.x, p.m.pos.z - s.z)
  }
  const turn = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))

  it('walks a hungry puppy to its full bowl, where it eats for 4 s facing it and gets fed', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    const kg = p.care.weightKg
    let facing = Infinity,
      near = Infinity
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine !== 'eating') return
      near = Math.min(near, -offMeal(p, SPOTS, 0))
      facing = Math.min(facing, -turn(p.m.heading - SPOTS.bowls[0]!.facing))
    })
    expect(p.seen).toEqual(['toBowl', 'eating', 'none'])
    expect(p.time.eating).toBeCloseTo(MEAL_TIME, 1)
    expect(MEAL_TIME).toBe(4)
    expect(-near).toBeLessThan(0.03)
    expect(-facing).toBeLessThan(0.1)
    expect(p.care.hunger).toBeLessThanOrEqual(0.2)
    expect(p.care.weightKg).toBeGreaterThan(kg)
    expect(p.care.weightKg).toBeLessThan(kg + 0.03)
    expect([p.bowl, p.fed, p.m.pose]).toEqual([0, 1, 'stand'])
  })

  it('empties the bowl bit by bit and feeds only once the meal is done', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    const halfway: number[] = []
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine === 'eating' && Math.abs(p.r.t - MEAL_TIME / 2) < DT / 2)
        halfway.push(p.bowl, p.care.hunger)
    })
    expect(halfway[0]).toBeCloseTo(0.5, 1)
    expect(halfway[1]).toBe(0.8)
  })

  it('with two, each eats from its own bowl', () => {
    const [l, r] = STARTS2
    const a = pup(l!.x, l!.z, 0.8, 0.8, 1),
      b = pup(r!.x, r!.z, 0.8, 0.5, 1)
    const worst = [0, 0]
    run([a, b], 20, at(12), SPOTS2, () => {
      ;[a, b].forEach((p, i) => {
        if (p.r.routine === 'eating') worst[i] = Math.max(worst[i]!, offMeal(p, SPOTS2, i))
      })
    })
    ;[a, b].forEach((p, i) => {
      expect(p.seen).toEqual(['toBowl', 'eating', 'none'])
      expect(p.bowl).toBe(0)
      // The other turning in beside it can nudge it a few cm before it settles, never off its bowl
      expect(worst[i]).toBeLessThan(0.06)
    })
    expect(a.care.hunger).toBeCloseTo(0.1)
    expect(b.care.hunger).toBeCloseTo(0, 2)
  })

  it('leaves the food when it is not hungry', () => {
    const p = pup(0.12, -0.12, 0.8, 0.2, 1)
    run([p], 10, at(12))
    expect([p.seen, p.bowl]).toEqual([['none'], 1])
  })

  it('with its bowl empty and hungry, sits by it looking up, and asks again only after 30 s', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 0)
    let sat = 0
    run([p], 12, at(12), SPOTS, () => {
      if (p.r.routine === 'begging' && p.m.pose === 'sit') sat += DT
      if (p.r.routine === 'begging') expect(offMeal(p, SPOTS, 0)).toBeLessThan(0.03)
    })
    expect(p.seen).toEqual(['toBowl', 'begging', 'none'])
    expect(sat).toBeGreaterThan(2)
    // From the moment it gave up asking
    const asked = p.time.none!
    run([p], BEG_EVERY - asked - 0.5, at(12, 1))
    expect(p.seen.slice(-1)).toEqual(['none'])
    run([p], 1, at(12, 2))
    // Still by the bowl, it asks again at once
    expect(p.seen.slice(-3)).toEqual(['none', 'toBowl', 'begging'])
  })

  it('keeps the pause after a beg that play cut short', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 0)
    run([p], 5, at(12))
    expect(p.r.routine).toBe('begging')
    stepRoutine(
      p.r,
      p.m,
      { ...base, now: at(12), care: p.care, spots: SPOTS, place: 0, bowl: 0, busy: true },
      DT,
    )
    expect(p.r.routine).toBe('none')
    const before = p.seen.length
    run([p], BEG_EVERY - 6, at(12, 1))
    expect(p.seen.slice(before)).toEqual(['none'])
  })

  it('goes to eat as soon as its bowl is filled while it begs', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 0)
    run([p], 5, at(12))
    expect(p.r.routine).toBe('begging')
    p.bowl = 1
    run([p], 10, at(12, 1))
    expect(p.seen.slice(-3)).toEqual(['toBowl', 'eating', 'none'])
    expect(p.care.hunger).toBeCloseTo(0.1)
  })

  it('eats before bed: at night with a full bowl it eats, then goes to sleep', () => {
    const p = pup(0.12, -0.12, 0.8, 0.5, 1)
    run([p], 50, at(21))
    expect(p.seen).toEqual(['toBowl', 'eating', 'none', 'toBed', 'sleeping'])
  })

  it('a ball keeps a very hungry puppy eating; one only a little hungry stops and plays', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    for (let n = 0; n < 20 / DT && p.r.routine !== 'eating'; n++) run([p], DT, at(12))
    run([p], 0.5, at(12))
    expect(p.r.routine).toBe('eating')
    const play = (q: Pup) =>
      stepRoutine(
        q.r,
        q.m,
        { ...base, now: at(12), care: q.care, spots: SPOTS, place: 0, bowl: q.bowl, busy: true },
        DT,
      )
    expect(keepsEating(p.r, p.care)).toBe(true)
    let ev = play(p)
    expect(p.r.routine).toBe('eating')
    p.bowl = ev.bowl
    p.care = { ...ev.care, hunger: 0.2 }
    expect(keepsEating(p.r, p.care)).toBe(false)
    expect(keepsEating(p.r, { ...p.care, hunger: 0.6 })).toBe(false)
    ev = play(p)
    expect(p.r.routine).toBe('none')
    // What it ate before it stopped still counts
    expect(ev.bowl).toBeGreaterThan(0.7)
    expect(ev.bowl).toBeLessThan(0.95)
    expect(ev.care.hunger).toBeCloseTo(0.2 - 0.7 * (1 - ev.bowl), 3)
  })
})

describe('mud', () => {
  const curious = (curious: number): Partial<RoutineCtx> => ({ curious, random: () => 0 })

  it('a curious puppy wanders into the puddle, stamps about, rolls in it and comes out', () => {
    const p = pup(0.12, -0.12)
    // Due a visit, so it is over long before it would nap for being left alone
    p.r.mudAgo = MUD_EVERY
    let deepest = 0,
      out = Infinity,
      left = false
    const poses: string[] = []
    let turned = NaN
    run(
      [p],
      40,
      at(12),
      SPOTS,
      () => {
        const depth = inMud(SPOTS, p.m.pos.x, p.m.pos.z)
        if (p.r.routine === 'splashing' && isNaN(turned)) turned = p.m.heading - SPOTS.mud.facing
        if (p.r.routine === 'splashing') deepest = Math.max(deepest, depth)
        if (p.r.routine === 'splashing' && poses.at(-1) !== p.m.pose) poses.push(p.m.pose)
        if (p.seen.includes('splashing') && p.r.routine === 'none') {
          left = true
          out = depth
        }
      },
      undefined,
      curious(0.9),
    )
    expect(p.seen).toEqual(['toMud', 'splashing', 'none'])
    // Side on to the screen, its head towards the room, it stamps, rolls, gets up and goes
    expect(Math.sin(turned)).toBeGreaterThan(0.8)
    expect(poses).toEqual(['stand', 'roll', 'stand'])
    expect(p.time.splashing).toBeCloseTo(SPLASH_TIME + POSE_TIME.roll, 1)
    expect(deepest).toBeGreaterThan(0.8)
    expect(left).toBe(true)
    expect(out).toBe(0)
    expect(p.m.pose).toBe('stand')
  })

  /**
   * A visit from start to finish, the dirt kept on a stand-in puppy as the room keeps it, and
   * beside it the same puppy only standing in the mud while the other rolls or digs.
   */
  const visit = (random: () => number) => {
    const p = pup(0.12, -0.12)
    p.r.mudAgo = MUD_EVERY
    const { rest, parts } = standIn()
    const dirt = createDirt(rest),
      stood = createDirt(rest)
    let wallow: string | null = null,
      done = false
    for (let n = 0; n < 120 / DT && !(p.seen.includes('splashing') && p.r.routine === 'none'); n++)
      run(
        [p],
        DT,
        at(12),
        SPOTS,
        () => {
          const now = wallowing(p.r, p.m),
            depth = mudDepth(SPOTS, p.m.pos, p.legs)
          if (now && !wallow) stood.field.set(dirt.field)
          wallow ??= now
          if (wallow && !now) done = true
          if (now) stepDirt(stood, depth, DT)
          if (!done) stepDirt(dirt, depth, DT, now)
        },
        undefined,
        { curious: 1, random },
      )
    return { p, wallow, rolled: dirt.field, stood: stood.field, parts }
  }

  it('on a seeded visit it rolls or digs, as likely, and soils itself more doing it', () => {
    const seen = new Set<string | null>()
    for (let seed = 1; seed <= 8; seed++) {
      const { p, wallow, rolled, stood, parts } = visit(seeded(seed))
      seen.add(wallow)
      expect(wallow === 'roll' || wallow === 'dig').toBe(true)
      expect(p.r.routine).toBe('none')
      expect(p.r.mudAgo).toBeLessThan(10)
      expect(meanDirt(rolled)).toBeGreaterThan(meanDirt(stood) + 0.05)
      if (wallow === 'roll') expect(meanOf(rolled, parts, 'back')).toBeGreaterThan(0.2)
      else expect(meanOf(rolled, parts, 'muzzle')).toBeGreaterThan(meanOf(stood, parts, 'muzzle'))
    }
    expect(seen).toEqual(new Set(['roll', 'dig']))
  })

  it('play gets it up from its roll at once', () => {
    const p = pup(0.12, -0.12)
    p.r.mudAgo = MUD_EVERY
    for (let n = 0; n < 60 / DT && p.m.pose !== 'roll'; n++)
      run([p], DT, at(12), SPOTS, undefined, undefined, curious(1))
    expect(wallowing(p.r, p.m)).toBe('roll')
    run([p], DT, at(12), SPOTS, undefined, undefined, { ...curious(1), busy: true })
    expect([p.r.routine, p.m.pose, p.r.wallow]).toEqual(['none', 'stand', null])
  })

  it('play stops the stamping without a stray turn', () => {
    const p = pup(0.12, -0.12)
    p.r.mudAgo = MUD_EVERY
    for (let n = 0; n < 60 / DT && p.r.routine !== 'splashing'; n++)
      run([p], DT, at(12), SPOTS, undefined, undefined, curious(1))
    expect(p.r.routine).toBe('splashing')
    run([p], 1, at(12), SPOTS, undefined, undefined, curious(1))
    expect(p.m.face).not.toBeNull()
    run([p], DT, at(12), SPOTS, undefined, undefined, { ...curious(1), busy: true })
    expect([p.r.routine, p.m.face]).toEqual(['none', null])
  })

  it('food and bed come first', () => {
    const hungry = pup(0.12, -0.12, 0.8, 0.8, 1)
    hungry.r.mudAgo = MUD_EVERY
    run([hungry], 1, at(12), SPOTS, undefined, undefined, curious(1))
    expect(hungry.r.routine).toBe('toBowl')
    const night = pup(0.12, -0.12)
    night.r.mudAgo = MUD_EVERY
    run([night], 1, at(22), SPOTS, undefined, undefined, curious(1))
    expect(night.r.routine).toBe('toBed')
  })
})

describe('pee and poop', () => {
  /** Draws in turn: first whether it goes to the garden, then pee or poop. */
  const draws = (...values: number[]) => {
    let i = 0
    return () => values[i++ % values.length]!
  }
  const full = (p: Pup) => {
    p.care = { ...p.care, bladder: 1 }
    return p
  }
  const ahead = (m: MotionState) => ({ x: Math.sin(m.heading), z: Math.cos(m.heading) })

  it('with a full bladder it squats where it is, leaves a puddle behind it and empties', () => {
    const p = full(pup(0.12, -0.12))
    let squat = 0
    run(
      [p],
      1,
      at(12),
      SPOTS,
      () => {
        if (p.r.routine === 'relieving') squat = Math.max(squat, p.m.sitGoal)
      },
      undefined,
      { random: draws(0.9, 0.9) },
    )
    expect(p.seen).toEqual(['relieving'])
    expect(p.care.bladder).toBe(0)
    expect(p.left).toHaveLength(1)
    const [mess] = p.left
    expect(mess!.kind).toBe('pee')
    // Behind its hind paws, where it stands
    const f = ahead(p.m),
      dx = mess!.x - p.m.pos.x,
      dz = mess!.z - p.m.pos.z
    expect(dx * f.x + dz * f.z).toBeLessThan(-0.25)
    expect(Math.hypot(dx, dz)).toBeLessThan(0.35)
    expect(squat).toBeGreaterThan(0.3)
    run([p], RELIEF_TIME, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(p.seen).toEqual(['relieving', 'none'])
    expect(p.time.relieving).toBeCloseTo(RELIEF_TIME, 1)
    expect(p.left).toHaveLength(1)
  })

  it('poops a third of the time, more often just after a meal', () => {
    const p = full(pup(0.12, -0.12))
    run([p], 0.1, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.3) })
    expect(p.left[0]!.kind).toBe('poop')
    const fed = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([fed], 25, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.5) })
    expect(fed.fed).toBe(1)
    full(fed)
    run([fed], 0.1, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.5) })
    expect(fed.left.at(-1)!.kind).toBe('poop')
    const later = full(pup(0.12, -0.12))
    run([later], 0.1, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.5) })
    expect(later.left[0]!.kind).toBe('pee')
  })

  it('sometimes walks to the garden first, clear of the mud, and leaves nothing there', () => {
    const p = full(pup(0.12, -0.12))
    const squat = p.m.pos.clone()
    run(
      [p],
      30,
      at(12),
      SPOTS,
      () => {
        if (p.r.routine === 'relieving') squat.copy(p.m.pos)
      },
      undefined,
      { random: draws(0.1, 0.9) },
    )
    expect(p.seen.slice(0, 3)).toEqual(['toGarden', 'relieving', 'none'])
    expect(p.left).toEqual([])
    expect(p.care.bladder).toBeLessThan(0.01)
    const { center, radius, depth } = SPOTS.garden
    expect(Math.hypot(squat.x - center.x, squat.z - center.z)).toBeLessThan(Math.max(radius, depth))
    expect(inMud(SPOTS, squat.x, squat.z)).toBe(0)
  })

  it('with two messes waiting it always goes to the garden', () => {
    const p = full(pup(0.12, -0.12))
    const mess = { kind: 'pee' as const, x: 0, z: 0, createdAt: 0 }
    p.care = addMess(addMess(p.care, mess), { ...mess })
    run([p], 1, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(p.r.routine).toBe('toGarden')
  })

  it('fills while awake, holds on asleep and goes once it wakes', () => {
    const awake = pup(0.12, -0.12)
    run([awake], 60, at(12))
    expect(awake.care.bladder).toBeGreaterThan(0.004)
    const sleeper = pup(0, 0)
    tuckIn(sleeper.r, sleeper.m)
    run([sleeper], 60, at(23))
    expect(sleeper.care.bladder).toBe(0)
    full(sleeper)
    run([sleeper], 10, at(23), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(sleeper.r.routine).toBe('sleeping')
    touch(sleeper.r)
    run([sleeper], 3, at(23), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(sleeper.seen.slice(-3)).toEqual(['stretch', 'none', 'relieving'])
  })

  it('waits while it eats or plays', () => {
    const eating = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([eating], 6, at(12))
    expect(eating.r.routine).toBe('eating')
    full(eating)
    // The bowl is at the back of the room: the walk there and the turn take longer
    run([eating], 8, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(eating.seen.slice(eating.seen.indexOf('eating'))).toEqual([
      'eating',
      'none',
      'relieving',
      'none',
    ])
    expect(eating.time.eating).toBeCloseTo(MEAL_TIME, 1)
    const playing = full(pup(0.12, -0.12))
    run([playing], 2, at(12), SPOTS, undefined, undefined, { busy: true })
    expect(playing.seen).toEqual(['none'])
  })

  it('a call cuts the squat short; the puddle is already there', () => {
    const p = full(pup(0.12, -0.12))
    run([p], 0.5, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    p.m.goal = p.m.pos.clone().set(0.5, 0, 0.3)
    run([p], DT, at(12))
    expect(p.r.routine).toBe('none')
    expect(p.left).toHaveLength(1)
  })

  it('steps away when it is done, so what it left is in view', () => {
    const p = full(pup(0.12, -0.12))
    run([p], RELIEF_TIME + 3, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(p.seen).toEqual(['relieving', 'none'])
    const [mess] = p.left
    expect(Math.hypot(p.m.pos.x - mess!.x, p.m.pos.z - mess!.z)).toBeGreaterThan(0.55)
    // Beside it as the camera sees it, not in front of it
    const side = (x: number, z: number) => playLocal(cam, x, z).side
    expect(Math.abs(side(p.m.pos.x, p.m.pos.z) - side(mess!.x, mess!.z))).toBeGreaterThan(0.35)
  })

  it('a trick or a call the player just asked for comes first; it goes afterwards', () => {
    const sitting = full(pup(0.12, -0.12))
    setPose(sitting.m, 'sit', 1)
    run([sitting], 0.5, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect([sitting.r.routine, sitting.m.pose]).toEqual(['none', 'sit'])
    run([sitting], 1, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(sitting.r.routine).toBe('relieving')
    const called = full(pup(0.12, -0.12))
    called.m.goal = called.m.pos.clone().set(0.5, 0, 0.3)
    run([called], DT, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(called.r.routine).toBe('none')
    expect(called.m.goal).not.toBeNull()
    run([called], 8, at(12), SPOTS, undefined, undefined, { random: draws(0.9, 0.9) })
    expect(called.left).toHaveLength(1)
    expect(Math.hypot(called.left[0]!.x - 0.5, called.left[0]!.z - 0.3)).toBeLessThan(0.5)
  })

  it('a call stops the walk to the garden, and to the mud', () => {
    const potty = full(pup(0.12, -0.12))
    run([potty], 0.5, at(12), SPOTS, undefined, undefined, { random: draws(0.1, 0.9) })
    expect(potty.r.routine).toBe('toGarden')
    touch(potty.r)
    expect(potty.r.routine).toBe('none')
    const mud = pup(0.12, -0.12)
    mud.r.mudAgo = MUD_EVERY
    run([mud], 1, at(12), SPOTS, undefined, undefined, { curious: 1, random: () => 0 })
    expect(mud.r.routine).toBe('toMud')
    touch(mud.r)
    expect(mud.r.routine).toBe('none')
  })

  it('relieveNow squats at once with the kind asked for', () => {
    const p = pup(0.12, -0.12)
    relieveNow(p.r, p.m, 'poop')
    run([p], 0.1, at(12))
    expect(p.left.map((m) => m.kind)).toEqual(['poop'])
  })

  it('while a mess waits, it gets a little sadder, 0.1 at most', () => {
    const p = pup(0.12, -0.12)
    p.care = addMess({ ...p.care, happiness: 0.8 }, { kind: 'pee', x: 0, z: 0, createdAt: 0 })
    run([p], 60, at(12))
    expect(p.care.happiness).toBeLessThan(0.8)
    run([p], 1200, at(12))
    // Besides easing back toward one half over the 21 min
    const settled = (HAPPINESS_DRIFT_PER_HOUR * 1260) / 3600
    expect(p.care.happiness).toBeCloseTo(0.8 - MESS_GLOOM_MAX - settled)
  })
})

describe('bath', () => {
  const still = (p: Pup, secs: number, now: number, more: Partial<RoutineCtx> = {}) => {
    const from = p.m.pos.clone()
    let moved = 0
    run(
      [p],
      secs,
      now,
      SPOTS,
      () => (moved = Math.max(moved, p.m.pos.distanceTo(from))),
      undefined,
      more,
    )
    return moved
  }

  it('woken for a bath it stretches, then stands still for it, even at bedtime', () => {
    const p = pup(0.12, -0.12)
    tuckIn(p.r, p.m)
    holdStill(p.r, p.m, 'bathing')
    expect(p.r.routine).toBe('stretch')
    run([p], 2, at(22))
    expect(p.seen).toEqual(['stretch', 'bathing'])
    expect([p.m.pose, p.m.goal]).toEqual(['stand', null])
    expect(still(p, 120, at(22))).toBeLessThan(0.02)
    expect(p.r.routine).toBe('bathing')
  })

  it('called away from its meal, it leaves the bowl and what it ate counts', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine === 'eating' && p.r.t > 1 && !p.r.held) holdStill(p.r, p.m, 'bathing')
    })
    expect(p.seen).toEqual(['toBowl', 'eating', 'bathing'])
    expect(p.care.hunger).toBeLessThan(0.75)
    expect(p.bowl).toBeGreaterThan(0.3)
    expect(p.m.bowGoal).toBe(0)
  })

  it('in the bath it neither wanders, eats, nor squats; afterwards it does', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    p.care = { ...p.care, bladder: 1 }
    holdStill(p.r, p.m, 'bathing')
    expect(still(p, 60, at(12), { curious: 1, random: () => 0 })).toBeLessThan(0.02)
    expect(p.seen).toEqual(['bathing'])
    expect([p.bowl, p.left.length]).toEqual([1, 0])
    letGo(p.r)
    run([p], 1, at(12), SPOTS, undefined, undefined, { random: () => 0.9 })
    expect(p.seen.slice(0, 2)).toEqual(['bathing', 'relieving'])
  })

  it('stopping a walk for the bath leaves no stray turn or goal', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([p], 0.3, at(12))
    expect(p.r.routine).toBe('toBowl')
    holdStill(p.r, p.m, 'bathing')
    expect([p.r.routine, p.m.goal, p.m.face]).toEqual(['bathing', null, null])
    expect(touch(p.r)).toBe(false)
    expect(p.r.routine).toBe('bathing')
  })
})

describe('pushed off its place', () => {
  it('walks back before it eats when moved off its bowl while turning in there', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    let pushed = false,
      off = Infinity
    run([p], 20, at(12), SPOTS, () => {
      if (!pushed && p.r.there) {
        // As keeping the scale clear or a new layout would
        p.m.pos.x += 0.2
        p.m.goal = null
        pushed = true
      } else if (pushed && p.r.routine === 'eating' && off === Infinity) {
        const s = mealSpot(SPOTS.bowls[0]!, MUZZLE)
        off = Math.hypot(p.m.pos.x - s.x, p.m.pos.z - s.z)
      }
    })
    expect(pushed).toBe(true)
    expect(p.seen).toEqual(['toBowl', 'eating', 'none'])
    expect(off).toBeLessThan(0.07)
  })
})

describe('the room laid out anew', () => {
  it('on its way to its bowl when the screen turns, it eats at the bowl where it now stands', () => {
    // The room's own spots, moved in place as the furniture's layout moves them on a resize
    const spots = computeSpots(cam, 1)
    const moved = SPOTS2.bowls[0]!.center
    expect(moved.distanceTo(spots.bowls[0]!.center)).toBeGreaterThan(0.2)
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    let n = 0,
      at0: string | null = null
    run([p], 20, at(12), spots, () => {
      if (++n !== 30) return
      at0 = p.r.routine
      spots.bowls[0]!.center.copy(moved)
      // As the stage does once the bowls have moved
      forgetRoute(p.r, p.m)
    })
    const meal = mealSpot(spots.bowls[0]!, MUZZLE)
    expect(at0).toBe('toBowl')
    expect(p.fed).toBe(1)
    expect(Math.hypot(p.m.pos.x - meal.x, p.m.pos.z - meal.z)).toBeLessThan(0.3)
  })
})

describe('the other puppy', () => {
  it('each sees where the other stands, what it does and its character, as a copy', () => {
    const a = pup(0.1, 0.2)
    holdStill(a.r, a.m, 'bathing')
    const persona = { ...BREEDS.shiba.defaultPersona, social: 0.9 }
    const seen = seePeer(createPeer(BREEDS.dorado.defaultPersona), a.r, a.m, persona, false)
    expect([seen.pos.x, seen.pos.z]).toEqual([0.1, 0.2])
    expect([seen.routine, seen.pose, seen.persona.social, seen.busy]).toEqual([
      'bathing',
      'stand',
      0.9,
      true,
    ])
    a.m.pos.x = 0.5
    expect(seen.pos.x).toBe(0.1)
    letGo(a.r)
    expect(seePeer(seen, a.r, a.m, persona, true).busy).toBe(true)
    expect(seePeer(seen, a.r, a.m, persona, false).busy).toBe(false)
  })

  it('is free to be greeted five seconds after a touch, while it has no place to go', () => {
    const a = pup(0, 0)
    const persona = BREEDS.shiba.defaultPersona
    const free = (ago: number) => {
      a.r.touchedAgo = ago
      return seePeer(createPeer(persona), a.r, a.m, persona, false).free
    }
    expect([free(4.9), free(5)]).toEqual([false, true])
    goTo(a.m, 1, 1, { ...base, happy: 0, energy: 0, gait: 'walk' })
    expect(free(60)).toBe(false)
  })
})

describe('a fresh routine state', () => {
  it('has nothing going on: no greeting, asking, mess or detour yet', () => {
    expect(createRoutineState()).toMatchObject({
      greetLead: false,
      sniffT: -1,
      answered: false,
      peerWas: 'none',
      toMudToo: false,
      beg: false,
      kind: 'pee',
      inGarden: false,
      relieved: false,
      around: { x: NaN, z: NaN, side: 0 },
      blocker: [{ x: 0, z: 0, r: 0 }],
    })
  })
})

describe('touch', () => {
  it.each([
    'settling',
    'makingRoom',
    'greeting',
    'greeted',
    'inviting',
    'sparring',
    'following',
    'toBed',
    'toGarden',
    'toMud',
    'toScale',
  ] as const)('drops a walk or game that is only %s', (routine) => {
    const p = pup(0, 0)
    p.r.routine = routine
    expect(touch(p.r)).toBe(false)
    expect(p.r.routine).toBe('none')
  })

  it.each(['eating', 'toBowl', 'begging', 'onScale', 'splashing', 'relieving', 'bathing'] as const)(
    'lets %s go on',
    (routine) => {
      const r = createRoutineState()
      r.routine = routine
      expect(touch(r)).toBe(false)
      expect(r.routine).toBe(routine)
    },
  )

  it('starts the next game asking again only for a game that ended, however it did', () => {
    const r = createRoutineState()
    r.routine = 'sparring'
    r.playAgo = 50
    touch(r)
    expect(r.playAgo).toBe(0)
    r.routine = 'toBed'
    r.playAgo = 50
    touch(r)
    expect(r.playAgo).toBe(50)
  })
})

describe('greeting', () => {
  const SOCIABLE = { ...BREEDS.dorado.defaultPersona, social: 0.9 },
    LONER = { ...BREEDS.shiba.defaultPersona, social: 0.1 }
  /** Two side by side, both long since a greeting, the second just back from its bath. */
  const backFromBath = (a: Persona, b: Persona) => {
    const [l, r] = STARTS2
    const one = pup(l!.x, l!.z),
      two = pup(r!.x, r!.z)
    one.persona = a
    two.persona = b
    one.r.greetAgo = two.r.greetAgo = 60
    holdStill(two.r, two.m, 'bathing')
    run([one, two], DT, at(12), SPOTS2)
    letGo(two.r)
    return [one, two] as const
  }
  /** How far from head to head two are turned: 0 facing each other square on. */
  const facing = (a: Pup, b: Pup) => {
    const d = a.m.heading - b.m.heading - Math.PI
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))
  }
  /** The gap between their heads' spheres: the noses meet near 0. */
  const noses = (a: Pup, b: Pup) => {
    const ha = bodyOf(a.m.pos, a.m.heading, a.m.pose, SHAPE, createBody()).head,
      hb = bodyOf(b.m.pos, b.m.heading, b.m.pose, SHAPE, createBody()).head
    return Math.hypot(ha.x - hb.x, ha.z - hb.z) - ha.r - hb.r
  }

  it('the other back from its bath, they sniff noses head to head within ten seconds', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    let closest = Infinity,
      started = NaN,
      gap = NaN,
      turned = NaN,
      t = 0
    run([one, two], 15, at(12), SPOTS2, () => {
      t += DT
      closest = Math.min(closest, Math.hypot(one.m.pos.x - two.m.pos.x, one.m.pos.z - two.m.pos.z))
      if (one.r.routine !== 'greeting' || one.r.sniffT < 0) return
      if (isNaN(started)) started = t
      gap = noses(one, two)
      turned = facing(one, two)
    })
    expect(one.seen).toContain('greeting')
    expect(two.seen).toContain('greeted')
    expect([one.greeted, two.greeted]).toEqual([1, 1])
    expect(started).toBeLessThan(10)
    expect(Math.abs(gap)).toBeLessThan(0.35)
    expect(turned).toBeLessThan(0.5)
    expect(closest).toBeGreaterThan(0.33)
    expect([one.r.routine, two.r.routine]).toEqual(['none', 'none'])
  })

  it('back together, it is the more sociable that goes up to the other', () => {
    const [one, two] = backFromBath(LONER, SOCIABLE)
    run([one, two], 15, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    expect(two.seen).toContain('greeting')
    expect(one.seen).toContain('greeted')
    expect(one.seen).not.toContain('greeting')
  })

  it('both back at once, only one goes up to the other, and they do greet', () => {
    const [l, r] = STARTS2
    const one = pup(l!.x, l!.z),
      two = pup(r!.x, r!.z)
    one.persona = two.persona = SOCIABLE
    one.r.greetAgo = two.r.greetAgo = 60
    holdStill(one.r, one.m, 'brushing')
    holdStill(two.r, two.m, 'bathing')
    run([one, two], DT, at(12), SPOTS2)
    letGo(one.r)
    letGo(two.r)
    run([one, two], 15, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    expect([one.greeted, two.greeted]).toEqual([1, 1])
    expect([one.seen.includes('greeting'), two.seen.includes('greeting')]).toEqual([true, false])
  })

  it('one already in the room welcomes one new to it', () => {
    const [l, r] = STARTS2
    const there = pup(l!.x, l!.z),
      fresh = pup(r!.x, r!.z)
    there.persona = LONER
    fresh.persona = SOCIABLE
    run([there], DT, at(12), SPOTS2)
    run([there, fresh], 15, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    expect(there.seen).toContain('greeting')
    expect([there.greeted, fresh.greeted]).toEqual([1, 1])
  })

  it('a touch only puts a greeting off a moment', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    touch(one.r)
    run([one, two], 4, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    expect(one.seen).not.toContain('greeting')
    run([one, two], 8, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    expect([one.greeted, two.greeted]).toEqual([1, 1])
  })

  it('one greeted that never turns to it is not glad of a greeting that never was', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    const away = () => {
      if (two.r.routine === 'greeted')
        two.m.heading = Math.atan2(two.m.pos.x - one.m.pos.x, two.m.pos.z - one.m.pos.z)
    }
    run([one, two], 15, at(12), SPOTS2, away, undefined, { random: () => 0 })
    expect(one.seen).toContain('greeting')
    expect([one.greeted, two.greeted]).toEqual([0, 0])
  })

  it('at most one greeting a minute, and none once the moment has passed', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    one.r.greetAgo = 30
    run([one, two], 20, at(12), SPOTS2)
    expect(one.seen).not.toContain('greeting')
    // Past the minute, the return is old news
    run([one, two], 15, at(12), SPOTS2)
    expect(one.seen).not.toContain('greeting')
  })

  it('two sociable ones greet nearly always; with a loner, now and then', () => {
    const greets = (b: Persona) =>
      Array.from({ length: 20 }, (_, seed) => {
        const [one, two] = backFromBath(SOCIABLE, b)
        run([one, two], 2, at(12), SPOTS2, undefined, undefined, { random: seeded(seed + 1) })
        return one.seen.includes('greeting')
      }).filter(Boolean).length
    expect(greets(SOCIABLE)).toBeGreaterThanOrEqual(16)
    const lonely = greets(LONER)
    expect(lonely).toBeGreaterThan(2)
    expect(lonely).toBeLessThan(14)
  })

  it('called away, the one greeted goes, the greeting is off and neither is glad of it', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    run([one, two], 1, at(12), SPOTS2)
    expect([one.r.routine, two.r.routine]).toEqual(['greeting', 'greeted'])
    expect(staysPut(two.r)).toBe(true)
    const [x, z] = clamp(0, 0)
    const far = Math.hypot(two.m.pos.x - x, two.m.pos.z - z)
    touch(two.r)
    goTo(two.m, x, z, { happy: 0.5, energy: 0.5, clamp })
    run([one, two], 3, at(12), SPOTS2)
    expect([one.r.routine, two.r.routine]).toEqual(['none', 'none'])
    expect(two.seen.filter((r) => r === 'greeted')).toHaveLength(1)
    expect(Math.hypot(two.m.pos.x - x, two.m.pos.z - z)).toBeLessThan(far - 0.3)
    expect([one.greeted, two.greeted]).toEqual([0, 0])
  })

  it('called away, the one going up to greet goes where it is called instead', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    touch(one.r)
    goTo(one.m, 0, 0, { happy: 0.5, energy: 0.5, clamp })
    run([one, two], 3, at(12), SPOTS2)
    expect(one.seen).not.toContain('greeting')
  })

  it('the other taken for its brush or the ball calls it off', () => {
    const [one, two] = backFromBath(SOCIABLE, SOCIABLE)
    run([one, two], 1, at(12), SPOTS2)
    expect(one.r.routine).toBe('greeting')
    holdStill(two.r, two.m, 'brushing')
    run([one, two], 2 * DT, at(12), SPOTS2)
    expect(one.r.routine).toBe('none')
    expect([one.greeted, two.greeted]).toEqual([0, 0])
    const [three, four] = backFromBath(SOCIABLE, SOCIABLE)
    run([three, four], 1, at(12), SPOTS2)
    run([three, four], DT, at(12), SPOTS2, undefined, undefined, { busy: true })
    run([three, four], DT, at(12), SPOTS2)
    expect([three.r.routine, four.r.routine]).toEqual(['none', 'none'])
  })
})

describe('playing together', () => {
  const KEEN = { ...BREEDS.beagle.defaultPersona, energy: 1, social: 0.9 },
    DULL = { ...BREEDS.shiba.defaultPersona, energy: 0.2, social: 0.1 }
  const PLAY = new Set(['inviting', 'sparring'])
  const WIDE = fitCamera(createCamera(), 2.1)
  const WIDE_SPOTS = computeSpots(WIDE, 2),
    WIDE_STARTS = startPlaces(WIDE, WIDE_SPOTS, 2)
  const wideClamp = (x: number, z: number) => clampPlay(WIDE, x, z)
  /** Two keen to play, left alone long enough, in the portrait room or a wide one. */
  const ready = (wide: boolean, a = KEEN, b = KEEN) => {
    const [l, r] = wide ? WIDE_STARTS : STARTS2
    // A body and more apart, as a game needs
    const d = Math.hypot(r!.x - l!.x, r!.z - l!.z)
    const one = pup(l!.x, l!.z),
      two = pup(l!.x + ((r!.x - l!.x) / d) * 1.1, l!.z + ((r!.z - l!.z) / d) * 1.1)
    one.persona = a
    two.persona = b
    for (const p of [one, two]) {
      p.r.playAgo = 90
      p.r.alone = 15
    }
    return [one, two] as const
  }
  /** Runs them and keeps how near they came, centre to centre. */
  const play = (
    pups: readonly [Pup, Pup],
    secs: number,
    wide: boolean,
    more: Partial<RoutineCtx> = {},
  ) => {
    let closest = Infinity
    run(
      [...pups],
      secs,
      at(12),
      wide ? WIDE_SPOTS : SPOTS2,
      () => {
        // From a second into the game: they start where they happened to stand
        const [a, b] = pups
        if (Math.min(a.r.playT, b.r.playT) < 1 || !PLAY.has(a.r.routine)) return
        closest = Math.min(closest, Math.hypot(a.m.pos.x - b.m.pos.x, a.m.pos.z - b.m.pos.z))
      },
      undefined,
      { random: () => 0, ...(wide && { clamp: wideClamp }), ...more },
    )
    return closest
  }

  it('one bows and they play in place, never closer than a body apart, in a room of any shape', () => {
    for (const wide of [false, true]) {
      const pups = ready(wide)
      const start = pups.map((p) => p.m.pos.clone())
      const closest = play(pups, 12, wide)
      for (const [i, p] of pups.entries()) {
        expect(p.seen).toContain('sparring')
        expect(p.played).toBe(1)
        // Not a step either way
        expect(p.m.pos.distanceTo(start[i]!)).toBeLessThan(0.05)
      }
      expect(pups.some((p) => p.seen.includes('inviting'))).toBe(true)
      expect(closest).toBeGreaterThan(0.85)
    }
  })

  it('two too close to play do not start a game', () => {
    const [l] = STARTS2
    const one = pup(l!.x, l!.z),
      two = pup(l!.x + 0.6, l!.z)
    for (const p of [one, two]) {
      p.persona = KEEN
      p.r.playAgo = 90
      p.r.alone = 15
    }
    run([one, two], 3, at(12), SPOTS2, undefined, undefined, { random: () => 0 })
    for (const p of [one, two]) expect(p.seen).not.toContain('inviting')
  })

  it('a game cut short by a touch puts off the next one', () => {
    const pups = ready(false)
    play(pups, 3, false)
    expect(pups[0].r.routine).toBe('sparring')
    touch(pups[0].r)
    play(pups, DT, false)
    expect(pups.map((p) => p.r.playAgo < 1)).toEqual([true, true])
  })

  it('one with no energy nor liking for company says no', () => {
    const pups = ready(false, KEEN, DULL)
    play(pups, 5, false, { random: () => 0.99 })
    for (const p of pups) expect(p.seen).not.toContain('sparring')
  })

  it('the ball or a touch ends the game for both, unplayed', () => {
    for (const end of ['ball', 'touch'] as const) {
      const pups = ready(true)
      play(pups, 3, true)
      expect(pups[0].r.routine).toBe('sparring')
      if (end === 'touch') touch(pups[0].r)
      play(pups, DT, true, end === 'ball' ? { busy: true } : {})
      play(pups, 2 * DT, true)
      expect(pups.map((p) => p.r.routine)).toEqual(['none', 'none'])
      expect(pups.map((p) => p.played)).toEqual([0, 0])
    }
  })
})

describe('following the other', () => {
  const NOSY = { ...BREEDS.shiba.defaultPersona, curious: 1, social: 1 },
    INCURIOUS = { ...BREEDS.shiba.defaultPersona, curious: 0, social: 1 }
  /** One standing by, the other (the nearer the mud) just off to it. */
  const offToMud = (persona: Persona) => {
    const mud = SPOTS2.mud.center
    const [far, near] = [...STARTS2].sort(
      (a, b) => Math.hypot(b.x - mud.x, b.z - mud.z) - Math.hypot(a.x - mud.x, a.z - mud.z),
    )
    const one = pup(far!.x, far!.z),
      two = pup(near!.x, near!.z)
    one.persona = persona
    one.r.mudAgo = MUD_EVERY
    goToMud(two.r, two.m, SPOTS2, clamp)
    return [one, two] as const
  }

  it('a curious one goes after the other to the mud, watches from behind, then has its own roll', () => {
    const [one, two] = offToMud(NOSY)
    let together = false,
      closest = Infinity
    run(
      [one, two],
      70,
      at(12),
      SPOTS2,
      () => {
        if (
          inMud(SPOTS2, one.m.pos.x, one.m.pos.z) > 0 &&
          inMud(SPOTS2, two.m.pos.x, two.m.pos.z) > 0
        )
          together = true
        closest = Math.min(
          closest,
          Math.hypot(one.m.pos.x - two.m.pos.x, one.m.pos.z - two.m.pos.z),
        )
      },
      undefined,
      { curious: 1, random: () => 0 },
    )
    expect(one.seen[0]).toBe('following')
    expect(one.seen.slice(one.seen.indexOf('toMud'))).toContain('splashing')
    expect(together).toBe(false)
    // Bodies side by side only touch at 0.33
    expect(closest).toBeGreaterThan(0.33)
  })

  it('it goes after the other to the garden too, and waits there', () => {
    const garden = SPOTS2.garden.center
    const [far, near] = [...STARTS2].sort(
      (a, b) =>
        Math.hypot(b.x - garden.x, b.z - garden.z) - Math.hypot(a.x - garden.x, a.z - garden.z),
    )
    const one = pup(far!.x, far!.z),
      two = pup(near!.x, near!.z)
    one.persona = NOSY
    two.care = { ...two.care, bladder: 1 }
    run([one, two], 10, at(12), SPOTS2, undefined, undefined, { curious: 1, random: () => 0 })
    expect(two.seen).toContain('toGarden')
    expect(one.seen).toContain('following')
    expect(one.seen).not.toContain('toMud')
  })

  it('one with no curiosity stays where it is', () => {
    const [one, two] = offToMud(INCURIOUS)
    run([one, two], 10, at(12), SPOTS2, undefined, undefined, { curious: 0, random: () => 0 })
    expect(one.seen).not.toContain('following')
  })

  it('it does not go after the other when it is the nearer of the two, in its way', () => {
    const mud = SPOTS2.mud.center
    const [far, near] = [...STARTS2].sort(
      (a, b) => Math.hypot(b.x - mud.x, b.z - mud.z) - Math.hypot(a.x - mud.x, a.z - mud.z),
    )
    const one = pup(near!.x, near!.z),
      two = pup(far!.x, far!.z)
    one.persona = NOSY
    one.r.mudAgo = MUD_EVERY
    goToMud(two.r, two.m, SPOTS2, clamp)
    run([one, two], 2, at(12), SPOTS2, undefined, undefined, { curious: 1, random: () => 0 })
    expect(one.seen).not.toContain('following')
  })

  it('never into the puddle while the other is in it, nor both at once', () => {
    const [one, two] = offToMud(NOSY)
    run([one, two], 6, at(12), SPOTS2, undefined, undefined, { curious: 0, random: () => 0 })
    expect(two.r.routine).toBe('splashing')
    one.r.idle = 25
    run([one, two], 1, at(12), SPOTS2, undefined, undefined, { curious: 1, random: () => 0.0001 })
    expect(one.seen).not.toContain('toMud')
    // Both due a roll and both choosing it in the same frame: only one goes
    const [l, r] = STARTS2
    const a = pup(l!.x, l!.z),
      b = pup(r!.x, r!.z)
    for (const p of [a, b]) {
      p.r.mudAgo = MUD_EVERY
      p.r.idle = 25
    }
    let together = 0
    run(
      [a, b],
      20,
      at(12),
      SPOTS2,
      () => {
        if (inMud(SPOTS2, a.m.pos.x, a.m.pos.z) > 0 && inMud(SPOTS2, b.m.pos.x, b.m.pos.z) > 0)
          together++
      },
      undefined,
      { curious: 1, random: () => 0 },
    )
    expect([a.seen.includes('splashing'), b.seen.includes('splashing')]).toContain(true)
    expect(together).toBe(0)
    // Set off in the same frame: the one in the second place gives way
    const c = pup(l!.x, l!.z),
      d = pup(r!.x, r!.z)
    goToMud(c.r, c.m, SPOTS2, clamp)
    goToMud(d.r, d.m, SPOTS2, clamp)
    run([c, d], 2 * DT, at(12), SPOTS2)
    expect([c.r.routine, d.r.routine]).toEqual(['toMud', 'none'])
  })

  it('a touch stops it following', () => {
    const [one, two] = offToMud(NOSY)
    run([one, two], 1, at(12), SPOTS2, undefined, undefined, { curious: 1, random: () => 0 })
    expect(one.r.routine).toBe('following')
    touch(one.r)
    run([one, two], DT, at(12), SPOTS2, undefined, undefined, { curious: 1, random: () => 0.99 })
    expect(one.r.routine).toBe('none')
  })
})

describe('napping near the other', () => {
  const LIVELY = { cuddly: 0.2, energy: 0.8 }
  const WIDE = fitCamera(createCamera(), 2.1)
  const WIDE_SPOTS = computeSpots(WIDE, 2),
    WIDE_STARTS = startPlaces(WIDE, WIDE_SPOTS, 2)
  const wide = { ...LIVELY, clamp: (x: number, z: number) => clampPlay(WIDE, x, z) }
  /** The first asleep on the floor, the second half a metre off it and due a nap too. */
  const nextTo = (spots: Spots, starts: typeof STARTS2, more: Partial<RoutineCtx>) => {
    const [l, r] = starts
    const d = Math.hypot(r!.x - l!.x, r!.z - l!.z)
    const one = pup(l!.x, l!.z),
      two = pup(l!.x + ((r!.x - l!.x) / d) * 0.5, l!.z + ((r!.z - l!.z) / d) * 0.5)
    one.r.alone = 200
    run([one, two], 12, at(12), spots, undefined, undefined, more)
    expect([one.r.routine, one.r.nap]).toEqual(['sleeping', 'floor'])
    two.r.alone = 200
    return [one, two] as const
  }

  it('with room, it walks off a body length from the other lying there before its own nap', () => {
    const [one, two] = nextTo(WIDE_SPOTS, WIDE_STARTS, wide)
    let closest = Infinity
    run(
      [one, two],
      20,
      at(12),
      WIDE_SPOTS,
      () => {
        closest = Math.min(
          closest,
          Math.hypot(one.m.pos.x - two.m.pos.x, one.m.pos.z - two.m.pos.z),
        )
      },
      undefined,
      wide,
    )
    expect(two.seen.indexOf('makingRoom')).toBeGreaterThanOrEqual(0)
    expect(two.seen.indexOf('settling')).toBeGreaterThan(two.seen.indexOf('makingRoom'))
    expect([two.r.routine, two.r.nap]).toEqual(['sleeping', 'floor'])
    expect(Math.hypot(one.m.pos.x - two.m.pos.x, one.m.pos.z - two.m.pos.z)).toBeGreaterThan(0.65)
    expect(closest).toBeGreaterThan(0.33)
  })

  it('in a narrow room it never lies down on the other: off it, or it stays up', () => {
    const [one, two] = nextTo(SPOTS2, STARTS2, LIVELY)
    run(
      [one, two],
      20,
      at(12),
      SPOTS2,
      () => {
        if (two.r.routine === 'settling' || two.r.routine === 'sleeping')
          expect(Math.hypot(one.m.pos.x - two.m.pos.x, one.m.pos.z - two.m.pos.z)).toBeGreaterThan(
            0.65,
          )
      },
      undefined,
      LIVELY,
    )
  })
})

describe('left alone by day', () => {
  /** Run untouched at noon, one second at a time, until `done` or `secs` are up. */
  const alone = (p: Pup, secs: number, more: Partial<RoutineCtx>, done?: () => boolean) => {
    let n = 0
    while (n < secs && !done?.()) {
      run([p], 1, at(12) + n * 1000, SPOTS, undefined, undefined, more)
      n++
    }
    return n
  }
  const CUDDLY = { cuddly: 0.9, energy: 0.5 },
    LIVELY = { cuddly: 0.2, energy: 0.8 }

  it('a cuddly puppy naps in its bed after about two minutes, not before', () => {
    const p = pup(0.12, -0.12)
    const secs = alone(p, 200, CUDDLY, () => p.r.routine === 'sleeping')
    expect(secs).toBeGreaterThan(120)
    expect(secs).toBeLessThan(160)
    expect(p.r.nap).toBe('bed')
    expect(inBed(p.m)).toBeLessThan(0.25)
  })

  it('a lively one lasts longer, then sits, lies down and sleeps where it stands', () => {
    const p = pup(0.12, -0.12)
    const secs = alone(p, 200, LIVELY, () => p.r.routine === 'settling')
    // 120 s scaled by its energy: 138
    expect(secs).toBeGreaterThanOrEqual(138)
    expect(secs).toBeLessThan(141)
    const where = p.m.pos.clone()
    const poses: string[] = []
    alone(p, 10, LIVELY, () => {
      if (poses.at(-1) !== p.m.pose) poses.push(p.m.pose)
      return p.r.routine === 'sleeping'
    })
    expect(poses).toEqual(['sit', 'lie', 'sleep'])
    expect(p.r.nap).toBe('floor')
    expect(p.m.pos.distanceTo(where)).toBeLessThan(0.05)
  })

  it('a touch wakes it with a stretch, and it stays up a while before the next nap', () => {
    const p = pup(0.12, -0.12)
    alone(p, 200, LIVELY, () => p.r.routine === 'sleeping')
    expect(touch(p.r)).toBe(true)
    alone(p, 5, LIVELY)
    expect([p.r.routine, p.m.pose, p.r.nap]).toEqual(['none', 'stand', null])
    expect(alone(p, 200, LIVELY, () => p.r.routine === 'settling')).toBeGreaterThan(130)
  })

  it('it wakes by itself after three minutes', () => {
    const p = pup(0.12, -0.12)
    alone(p, 200, LIVELY, () => p.r.routine === 'sleeping')
    expect(alone(p, 200, LIVELY, () => p.r.routine === 'stretch')).toBe(180)
    alone(p, 3, LIVELY)
    expect([p.r.routine, p.m.pose, p.r.nap]).toEqual(['none', 'stand', null])
  })

  it('the ball gets it up at once, from settling or asleep on the floor', () => {
    for (const asleep of [false, true]) {
      const p = pup(0.12, -0.12)
      alone(p, 200, LIVELY, () => p.r.routine === (asleep ? 'sleeping' : 'settling'))
      run([p], DT, at(12), SPOTS, undefined, undefined, { ...LIVELY, busy: true })
      expect([p.r.routine, p.r.nap]).toEqual(['none', null])
      run([p], 1, at(12), SPOTS, undefined, undefined, { ...LIVELY, busy: true })
      expect(p.m.pose).toBe('stand')
    }
  })

  it('a hungry one eats first, and at night it is the bed as ever', () => {
    const hungry = pup(0.12, -0.12, 0.8, 0.8, 1)
    hungry.r.alone = 200
    run([hungry], DT, at(12), SPOTS, undefined, undefined, CUDDLY)
    expect(hungry.r.routine).toBe('toBowl')
    const night = pup(0.12, -0.12)
    night.r.alone = 200
    run([night], DT, at(22), SPOTS, undefined, undefined, LIVELY)
    expect([night.r.routine, night.r.nap]).toEqual(['toBed', null])
  })

  it('bathed, brushed or weighed while settling or on its way, the nap is over', () => {
    const settle = () => {
      const p = pup(0.12, -0.12)
      alone(p, 200, LIVELY, () => p.r.routine === 'settling')
      return p
    }
    const bathed = settle()
    holdStill(bathed.r, bathed.m, 'bathing')
    expect(bathed.r.nap).toBeNull()
    letGo(bathed.r)
    expect(bathed.r.nap).toBeNull()
    const weighed = settle()
    goWeigh(weighed.r, weighed.m)
    expect(weighed.r.nap).toBeNull()
    const toBed = pup(0.12, -0.12)
    alone(toBed, 200, CUDDLY, () => toBed.r.routine === 'toBed')
    holdStill(toBed.r, toBed.m, 'brushing')
    expect(toBed.r.nap).toBeNull()
  })

  it('night falls on a nap: on the floor it gets up and goes to bed; in its bed it sleeps on', () => {
    const floor = pup(0.12, -0.12)
    alone(floor, 200, LIVELY, () => floor.r.routine === 'sleeping')
    run([floor], 30, at(20), SPOTS, undefined, undefined, LIVELY)
    expect([floor.r.routine, floor.r.nap]).toEqual(['sleeping', null])
    expect(inBed(floor.m)).toBeLessThan(0.25)
    const settling = pup(0.12, -0.12)
    alone(settling, 200, LIVELY, () => settling.r.routine === 'settling')
    run([settling], 30, at(20), SPOTS, undefined, undefined, LIVELY)
    expect(inBed(settling.m)).toBeLessThan(0.25)
    const bed = pup(0.12, -0.12)
    alone(bed, 200, CUDDLY, () => bed.r.routine === 'sleeping')
    run([bed], DT, at(20), SPOTS, undefined, undefined, CUDDLY)
    expect([bed.r.routine, bed.r.nap]).toEqual(['sleeping', null])
  })

  it('hungry with its bowl empty, it asks for food rather than nap', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 0)
    p.r.alone = 200
    p.r.begAgo = BEG_EVERY
    run([p], DT, at(12), SPOTS, undefined, undefined, LIVELY)
    expect(p.r.routine).toBe('toBowl')
    // Just asked, so not again yet: it waits awake all the same
    const asked = pup(0.12, -0.12, 0.8, 0.8, 0)
    asked.r.alone = 200
    asked.r.begAgo = 0
    run([asked], DT, at(12), SPOTS, undefined, undefined, LIVELY)
    expect([asked.r.routine, asked.r.nap]).toEqual(['none', null])
  })

  it('settling and asleep on the floor it is not pushed about; asleep in its bed it is as ever', () => {
    const floor = pup(0.12, -0.12)
    alone(floor, 200, LIVELY, () => floor.r.routine === 'settling')
    expect(staysPut(floor.r)).toBe(true)
    alone(floor, 10, LIVELY, () => floor.r.routine === 'sleeping')
    expect(staysPut(floor.r)).toBe(true)
    const bed = pup(0.12, -0.12)
    alone(bed, 200, CUDDLY, () => bed.r.routine === 'sleeping')
    expect(staysPut(bed.r)).toBe(staysPut({ ...bed.r, nap: null }))
  })

  it('asleep on the floor, its bed moving does not carry it', () => {
    const p = pup(0.12, -0.12)
    alone(p, 200, LIVELY, () => p.r.routine === 'sleeping')
    const where = p.m.pos.clone()
    followBed(p.r, [p.m.pos], 0.3, 0.3)
    expect(p.m.pos.distanceTo(where)).toBe(0)
  })
})

describe('a bed moved', () => {
  const moved = (routine: Routine, nap: RoutineState['nap']) => {
    const p = pup(1, 1)
    p.r.routine = routine
    p.r.nap = nap
    p.r.target.set(2, 0, 3)
    followBed(p.r, [p.m.pos], 0.5, 0.25)
    return [p.r.target.x, p.r.target.z, p.m.pos.x, p.m.pos.z]
  }

  it('carries the sleeper and sends the one on its way to the new place', () => {
    expect(moved('sleeping', null)).toEqual([2.5, 3.25, 1.5, 1.25])
    expect(moved('toBed', null)).toEqual([2.5, 3.25, 1, 1])
  })

  it('leaves alone one on the floor or doing anything else', () => {
    expect(moved('sleeping', 'floor')).toEqual([2, 3, 1, 1])
    expect(moved('toBed', 'floor')).toEqual([2, 3, 1, 1])
    expect(moved('eating', null)).toEqual([2, 3, 1, 1])
  })
})

describe('the piece a routine is about', () => {
  const places = routePlaces(SPOTS2)
  it.each([
    ['toBowl', 'bowls', 1],
    ['eating', 'bowls', 1],
    ['begging', 'bowls', 1],
    ['onScale', 'scale', 0],
    ['toMud', 'mud', 0],
    ['toGarden', 'garden', 0],
  ] as const)('%s is about its %s', (routine, piece, place) => {
    const r = createRoutineState()
    r.routine = routine
    const spot = piece === 'bowls' ? places.bowls[place] : places[piece]
    expect(routeSpot(r, places, place)).toBe(spot)
  })

  it('relieving is about the garden only when it went there; the rest, about none', () => {
    const r = createRoutineState()
    r.routine = 'relieving'
    expect(routeSpot(r, places, 0)).toBeNull()
    r.inGarden = true
    expect(routeSpot(r, places, 0)).toBe(places.garden)
    r.routine = 'sleeping'
    expect(routeSpot(r, places, 0)).toBeNull()
    r.routine = 'toBowl'
    expect(routeSpot(r, places, 7)).toBeNull()
  })
})

describe('the route forgotten', () => {
  const placesAt = (x: number) => {
    const places = routePlaces(SPOTS)
    places.bowls[0]!.center.set(x, 0, 0)
    return places
  }
  const after = (routine: Routine, was: RoutePlaces | null, now: RoutePlaces | null) => {
    const p = pup(0, 0)
    p.r.routine = routine
    forgetMovedRoute(p.r, p.m, was, now, 0)
    return p.r.routine
  }

  it('is not for a piece that barely moved, but for one that moved, came or went', () => {
    expect(after('toBowl', placesAt(0), placesAt(0.05))).toBe('toBowl')
    expect(after('toBowl', placesAt(0), placesAt(0.06))).toBe('none')
    expect(after('toBowl', placesAt(0), null)).toBe('none')
    expect(after('toBowl', null, placesAt(0))).toBe('none')
    expect(after('toBowl', null, null)).toBe('toBowl')
  })

  it('always ends a game, whatever moved', () => {
    expect(after('sparring', null, null)).toBe('none')
  })

  it.each([
    'none',
    'sleeping',
    'settling',
    'stretch',
    'bathing',
    'brushing',
    'toScale',
    'splashing',
  ] as const)('%s goes on as it was', (routine) => {
    const p = pup(0, 0)
    p.r.routine = routine
    p.m.goal = new THREE.Vector3(1, 0, 1)
    forgetRoute(p.r, p.m)
    expect(p.r.routine).toBe(routine)
    expect(p.m.goal).not.toBeNull()
  })

  it.each(['toBowl', 'eating', 'toBed', 'toMud', 'toGarden', 'onScale', 'greeting'] as const)(
    '%s stops, to choose again',
    (routine) => {
      const p = pup(0, 0)
      p.r.routine = routine
      p.m.goal = new THREE.Vector3(1, 0, 1)
      forgetRoute(p.r, p.m)
      expect([p.r.routine, p.m.goal, p.m.face]).toEqual(['none', null, null])
    },
  )
})

describe('the screen turned', () => {
  /** A hungry puppy run until it is eating from a full bowl, in a room of its own. */
  const eating = () => {
    const spots = computeSpots(cam, 1)
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    for (let n = 0; n < 20 / DT && p.r.routine !== 'eating'; n++) run([p], DT, at(12), spots)
    expect(p.r.routine).toBe('eating')
    return { p, spots }
  }

  it('eating, it eats on when its bowl barely moves, and chooses again when it truly moves', () => {
    for (const [by, after] of [
      [0.01, 'eating'],
      [0.3, 'none'],
    ] as const) {
      const { p, spots } = eating()
      const was = routePlaces(spots)
      spots.bowls[0]!.center.x += by
      forgetMovedRoute(p.r, p.m, was, routePlaces(spots), 0)
      expect(p.r.routine).toBe(after)
    }
  })

  it('on its way to its bowl, only the mud moving does not stop it', () => {
    const spots = computeSpots(cam, 1)
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([p], DT, at(12), spots)
    expect(p.r.routine).toBe('toBowl')
    const was = routePlaces(spots)
    spots.mud.center.x += 0.3
    spots.garden.center.z += 0.3
    forgetMovedRoute(p.r, p.m, was, routePlaces(spots), 0)
    expect(p.r.routine).toBe('toBowl')
  })

  it('relieving itself where it stands, the garden moving does not stop it', () => {
    const spots = computeSpots(cam, 1)
    const p = pup(0.12, -0.12)
    relieveNow(p.r, p.m, 'poop')
    const was = routePlaces(spots)
    spots.garden.center.x += 0.3
    forgetMovedRoute(p.r, p.m, was, routePlaces(spots), 0)
    expect(p.r.routine).toBe('relieving')
  })

  it('rolling in the mud, it finishes there and trots out instead of standing in it', () => {
    const p = pup(0.12, -0.12)
    p.r.mudAgo = MUD_EVERY
    const ctx = { curious: 1, random: () => 0 }
    for (let n = 0; n < 60 / DT && p.m.pose !== 'roll'; n++)
      run([p], DT, at(12), SPOTS, undefined, undefined, ctx)
    expect(wallowing(p.r, p.m)).toBe('roll')
    p.seen.length = 0
    forgetRoute(p.r, p.m)
    run([p], 8, at(12), SPOTS, undefined, undefined, ctx)
    expect(p.seen).toEqual(['splashing', 'none'])
    expect(inMud(SPOTS, p.m.pos.x, p.m.pos.z)).toBe(0)
  })
})

describe('two hungry puppies from where the review saw them stall', () => {
  /** Open floor 0.2 clear of every piece, two spots half a metre apart, as the review's probe drew them. */
  const starts = (framed: ReturnType<typeof fitCamera>, spots: Spots, random: () => number) => {
    const out: { x: number; z: number }[] = []
    for (let n = 0; out.length < 2 && n < 10000; n++) {
      const d = PLAY.near + 0.1 + random() * (PLAY.far - PLAY.near - 0.2)
      const [x, z] = playWorld(framed, d, (random() * 2 - 1) * playHalf(framed, d) * 0.9)
      if ([...spots.beds, ...spots.bowls, spots.scale].some((s) => inOval(s, x, z, 0.2))) continue
      if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.5)) continue
      out.push({ x, z })
    }
    return out
  }

  it.each([
    [0.65, 50],
    [0.65, 52],
  ])('both eat at aspect %f from seed %i', (aspect, seed) => {
    const framed = fitCamera(createCamera(), aspect)
    const spots = computeSpots(framed, 2)
    const pups = starts(framed, spots, seeded(seed * 7919 + Math.round(aspect * 1000))).map((p) =>
      pup(p.x, p.z, 0.8, 0.8, 1),
    )
    let done = -1,
      t = 0
    run(
      pups,
      30,
      at(12),
      spots,
      () => {
        t += DT
        if (done < 0 && pups.every((p) => p.fed === 1)) done = t
      },
      undefined,
      { clamp: (x, z) => clampPlay(framed, x, z) },
    )
    expect(done).toBeGreaterThan(0)
  })
})

describe('the scale', () => {
  const offScale = (p: Pup, spots: Spots = SPOTS) =>
    Math.hypot(p.m.pos.x - spots.scale.center.x, p.m.pos.z - spots.scale.center.z)

  it('«Pesar»: walks to the scale, stands on it still for 3 s, then steps off', () => {
    const p = pup(-0.3, -0.1)
    goWeigh(p.r, p.m)
    let on = 0,
      drift = 0
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine !== 'onScale') return
      on += DT
      drift = Math.max(drift, offScale(p))
    })
    expect(p.seen.slice(0, 3)).toEqual(['toScale', 'onScale', 'none'])
    expect(p.weighed).toBe(1)
    expect(on).toBeCloseTo(WEIGH_TIME, 1)
    expect(drift).toBeLessThan(0.08)
    expect(offScale(p)).toBeGreaterThan(SPOTS.scale.radius + 0.2)
    expect(weighing(p.r)).toBe(false)
  })

  it('comes out before the puppy gets there, and is put away once its reading is gone', () => {
    const p = pup(-0.3, -0.1)
    const d = createScaleDisplay()
    const frame = () =>
      showScale(d, null, p.r.routine === 'onScale' ? 4.2 : null, weighing(p.r), DT)
    run([p], 2, at(12), SPOTS, frame)
    expect(d.out).toBe(0)
    goWeigh(p.r, p.m)
    let outOnArrival = -1,
      off = -1,
      t = 0
    run([p], 20, at(12), SPOTS, () => {
      frame()
      t += DT
      if (p.r.routine === 'onScale' && outOnArrival < 0) outOnArrival = d.out
      if (outOnArrival >= 0 && p.r.routine !== 'onScale' && off < 0) off = t
      if (off >= 0 && d.out === 0 && t - off < READING_HOLD) throw new Error('away too soon')
    })
    expect(outOnArrival).toBe(1)
    expect(off).toBeGreaterThan(0)
    expect(t - off).toBeGreaterThan(READING_HOLD + SCALE_POP)
    expect(d.out).toBe(0)
  })

  it('stands side on, facing the room, so the display stays in view', () => {
    const p = pup(-0.3, -0.1)
    goWeigh(p.r, p.m)
    let heading: number | null = null
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine === 'onScale') heading ??= p.m.heading
    })
    const turn = Math.atan2(
      Math.sin(heading! - SPOTS.scale.facing),
      Math.cos(heading! - SPOTS.scale.facing),
    )
    expect(turn).toBeCloseTo(-1.2, 1)
  })

  it('a sleeper stretches first and then goes, even at night', () => {
    const p = pup(0.12, -0.12)
    tuckIn(p.r, p.m)
    goWeigh(p.r, p.m)
    expect(weighing(p.r)).toBe(true)
    run([p], 20, at(22))
    expect(p.seen.slice(0, 4)).toEqual(['stretch', 'toScale', 'onScale', 'none'])
    expect(p.weighed).toBe(1)
  })

  it('woken by «Pesar», a call while it stretches calls the weighing off', () => {
    const p = pup(0.12, -0.12)
    tuckIn(p.r, p.m)
    goWeigh(p.r, p.m)
    run([p], 0.5, at(12))
    expect(p.r.routine).toBe('stretch')
    touch(p.r)
    expect(weighing(p.r)).toBe(false)
    run([p], 5, at(12))
    expect(p.seen).not.toContain('toScale')
  })

  it('a call on the way, or once on the scale, calls it off; so does the ball', () => {
    const walking = pup(-0.3, -0.1)
    goWeigh(walking.r, walking.m)
    run([walking], 0.5, at(12))
    touch(walking.r)
    expect([walking.r.routine, weighing(walking.r)]).toEqual(['none', false])

    const called = pup(-0.3, -0.1)
    goWeigh(called.r, called.m)
    run([called], 20, at(12), SPOTS, () => {
      if (called.r.routine === 'onScale' && called.r.t > 1)
        called.m.goal = new THREE.Vector3(-0.3, 0, -0.1)
    })
    expect(called.seen.slice(0, 3)).toEqual(['toScale', 'onScale', 'none'])

    const played = pup(-0.3, -0.1)
    goWeigh(played.r, played.m)
    run([played], 0.5, at(12), SPOTS, undefined, undefined, { busy: true })
    expect([played.r.routine, weighing(played.r)]).toEqual(['none', false])
  })

  it('is dropped from a meal: what it ate counts', () => {
    const p = pup(0.12, -0.12, 0.8, 0.8, 1)
    run([p], 20, at(12), SPOTS, () => {
      if (p.r.routine === 'eating' && p.r.t > 1) goWeigh(p.r, p.m)
    })
    expect(p.seen.slice(0, 4)).toEqual(['toBowl', 'eating', 'toScale', 'onScale'])
    expect(p.care.hunger).toBeLessThan(0.75)
  })

  it('in portrait with two, the chosen one gets there from its start, and the other stays off', () => {
    const [l, r] = STARTS2
    const a = pup(l!.x, l!.z),
      b = pup(r!.x, r!.z)
    goWeigh(b.r, b.m)
    let closest = Infinity
    run([a, b], 20, at(12), SPOTS2, () => {
      // The other one is called right onto the scale meanwhile
      if (b.r.routine === 'toScale' && !a.m.goal) a.m.goal = SPOTS2.scale.center.clone()
      if (weighing(b.r)) closest = Math.min(closest, offScale(a, SPOTS2))
    })
    expect(b.seen.slice(0, 3)).toEqual(['toScale', 'onScale', 'none'])
    expect([a.weighed, b.weighed]).toEqual([0, 1])
    expect(a.seen).not.toContain('toScale')
    expect(closest).toBeGreaterThan(0.45)
  })

  it.each([0.46, 1, 1.23, 2.1].flatMap((aspect) => [0, 1].map((i) => [aspect, i] as const)))(
    '«Pesar» at aspect %f with two: the puppy at place %i gets from its start onto the scale',
    (aspect, i) => {
      const framed = fitCamera(createCamera(), aspect)
      const spots = computeSpots(framed, 2),
        framedClamp = (x: number, z: number) => clampPlay(framed, x, z)
      const pups = startPlaces(framed, spots, 2).map((p) => pup(p.x, p.z))
      const chosen = pups[i]!
      goWeigh(chosen.r, chosen.m)
      let drift = 0
      run(
        pups,
        25,
        at(12),
        spots,
        () => {
          if (chosen.r.routine === 'onScale') drift = Math.max(drift, offScale(chosen, spots))
        },
        undefined,
        { clamp: framedClamp },
      )
      expect(chosen.seen.slice(0, 3)).toEqual(['toScale', 'onScale', 'none'])
      expect(chosen.weighed).toBe(1)
      expect(drift).toBeLessThan(0.08)
    },
  )

  it.each([0.46, 1, 1.78])(
    'at aspect %f with two, weighing one never shoves the other off its meal',
    (aspect) => {
      const framed = fitCamera(createCamera(), aspect)
      const spots = computeSpots(framed, 2),
        framedClamp = (x: number, z: number) => clampPlay(framed, x, z)
      const [l, r] = startPlaces(framed, spots, 2)
      const a = pup(l!.x, l!.z),
        b = pup(r!.x, r!.z, 0.8, 0.8, 1)
      const meal = mealSpot(spots.bowls[1]!, MUZZLE)
      let eating = false,
        shoved = 0
      run(
        [a, b],
        25,
        at(12),
        spots,
        () => {
          if (b.r.routine === 'eating' && !eating) {
            eating = true
            goWeigh(a.r, a.m)
          }
          if (b.r.routine === 'eating')
            shoved = Math.max(shoved, Math.hypot(b.m.pos.x - meal.x, b.m.pos.z - meal.z))
        },
        undefined,
        { clamp: framedClamp },
      )
      expect(eating).toBe(true)
      expect(a.weighed).toBe(1)
      expect(b.fed).toBe(1)
      expect(shoved).toBeLessThan(0.08)
    },
  )

  it('in portrait with two, a walk from the start to the right-hand bed goes round the scale', () => {
    const [l, r] = STARTS2
    const a = pup(l!.x, l!.z),
      b = pup(r!.x, r!.z)
    let closest = Infinity
    run([a, b], 40, at(20), SPOTS2, () => (closest = Math.min(closest, offScale(b, SPOTS2))))
    expect(b.r.routine).toBe('sleeping')
    expect(inBed(b.m, SPOTS2.beds[1]!)).toBeLessThan(0.25)
    expect(closest).toBeGreaterThan(SPOTS2.scale.radius + 0.1)
  })
})

describe('giveWay', () => {
  const framed = fitCamera(createCamera(), 0.65),
    spots = computeSpots(framed, 2),
    framedClamp = (x: number, z: number) => clampPlay(framed, x, z)
  const apart = (a: Pup, b: Pup) => Math.hypot(a.m.pos.x - b.m.pos.x, a.m.pos.z - b.m.pos.z)

  it('one standing on the other’s bowl in a corner gets out of its way: neither squeezes through', () => {
    const bowl = spots.bowls[1]!
    const [cx, cz] = framedClamp(bowl.center.x + 0.3, bowl.center.z + 0.3)
    // Nose to nose across the room: the one in the corner faces the hungry one coming for its bowl
    const idle = pup(cx, cz),
      hungry = pup(-0.5, 0.19, 0.8, 0.8, 1)
    idle.m.heading = Math.atan2(hungry.m.pos.x - cx, hungry.m.pos.z - cz)
    let closest = Infinity
    run(
      [idle, hungry],
      40,
      at(12),
      spots,
      () => (closest = Math.min(closest, apart(idle, hungry))),
      undefined,
      {
        clamp: framedClamp,
      },
    )
    expect(hungry.fed).toBe(1)
    expect(idle.r.backedOff + hungry.r.backedOff).toBeGreaterThan(0)
    // Two shibas that only touch, head to tail and offset, stand 0.324 apart
    expect(closest).toBeGreaterThan(0.32)
  })
})

describe('approach', () => {
  it('walks to the target and says so once there and still', () => {
    const p = pup(0, 0)
    p.r.target.set(0.5, 0, 0.2)
    const ctx: RoutineCtx = { ...base, now: at(12), care: p.care, spots: SPOTS, place: 0, bowl: 0 }
    let there = false
    for (let n = 0; n < 20 / DT && !there; n++) {
      there = approach(p.r, p.m, ctx, SPOTS.bowls[0]!)
      stepPoses(p.m, DT)
      stepLocomotion(p.m, p.legs, DT)
    }
    expect(there).toBe(true)
    expect(Math.hypot(p.m.pos.x - 0.5, p.m.pos.z - 0.2)).toBeLessThan(0.06)
  })
})

describe('the way approach takes', () => {
  const free = (x: number, z: number): [number, number] => [x, z]
  type Options = {
    pieces?: Circle[][]
    clamp?: (x: number, z: number) => [number, number]
    clampTo?: ClampTo
    dt?: number
    tweak?: (p: Pup) => void
  }
  /** One step of `approach` from the origin to `to`, round `pieces` on the way. */
  const walkTo = (to: [number, number], { pieces = [], dt = 0, ...o }: Options = {}) => {
    const p = pup(0, 0)
    p.r.target.set(to[0], 0, to[1])
    o.tweak?.(p)
    const ctx: RoutineCtx = {
      ...base,
      clamp: o.clamp ?? free,
      clampTo: o.clampTo,
      now: at(12),
      care: p.care,
      spots: { ...SPOTS, walk: [[], [], [], pieces] },
      place: 0,
      bowl: 0,
    }
    const arrived = approach(p.r, p.m, ctx, SPOTS.mud, dt)
    return { p, arrived, via: [p.r.via.x, p.r.via.z] }
  }
  const piece = (x: number, z: number, r: number): Circle => ({ x, z, r })
  const ahead: [number, number] = [0, 4]

  it.each([
    ['on the shorter side of one a little to the right', [[piece(0.1, 2, 0.3)]], [-0.5, 2]],
    ['on the shorter side of one a little to the left', [[piece(-0.1, 2, 0.3)]], [0.5, 2]],
    ['on the right of one dead ahead', [[piece(0, 2, 0.3)]], [-0.6, 2]],
    ['round one overlapping its start', [[piece(0.2, 0.3, 0.5)]], [-0.6, 0.3]],
    ['straight past one too far off to the side', [[piece(1, 2, 0.3)]], ahead],
    ['straight past one just clear of its width', [[piece(0.5, 2, 0.38)]], ahead],
    ['straight past one level with the target', [[piece(0.5, 4, 0.4)]], ahead],
    ['straight past one level with itself', [[piece(0.3, 0, 0.5)]], ahead],
    [
      'round a group on the side with less to pass',
      [[piece(0.1, 2, 0.3), piece(-1, 1, 0.5)]],
      [0.7, 2],
    ],
    [
      'round a group by its farthest reach on the side it takes',
      [[piece(0.1, 2, 0.3), piece(0, 3, 0.3)]],
      [-0.6, 3],
    ],
    [
      'round a group ignoring one right behind',
      [[piece(0.1, 2, 0.3), piece(-1, -1, 0.5)]],
      [-0.5, 2],
    ],
    [
      'round a group ignoring one just behind',
      [[piece(0.1, 2, 0.3), piece(-1, -0.5, 0.5)]],
      [-0.5, 2],
    ],
    [
      'by the first of two pieces equally far to the right',
      [[piece(0.1, 1.5, 0.3), piece(0.1, 2.5, 0.3)]],
      [-0.5, 1.5],
    ],
    [
      'by the first of two pieces equally far to the left',
      [[piece(-0.1, 1.5, 0.3), piece(-0.1, 2.5, 0.3)]],
      [0.5, 1.5],
    ],
    ['round the nearer of two groups', [[piece(0.1, 3, 0.3)], [piece(0.1, 2, 0.3)]], [-0.5, 2]],
    [
      'round the first of two groups equally near',
      [[piece(0.1, 2, 0.3)], [piece(0.2, 2, 0.3)]],
      [-0.5, 2],
    ],
    [
      'past a group that is not in the way, to the nearer one',
      [[piece(1, 1, 0.3)], [piece(0.1, 2, 0.3)]],
      [-0.5, 2],
    ],
  ] as const)('goes %s', (_name, pieces, via) => {
    const { p, arrived } = walkTo(ahead, { pieces: pieces.map((g) => [...g]) })
    expect(arrived).toBe(false)
    expect(p.r.via.x).toBeCloseTo(via[0])
    expect(p.r.via.z).toBeCloseTo(via[1])
    expect(p.m.goal!.x).toBeCloseTo(via[0])
    expect(p.m.goal!.z).toBeCloseTo(via[1])
  })

  it('walks in among pieces gathered round the place it is going to', () => {
    expect(walkTo([2, 4], { pieces: [[piece(2, 3.5, 1)]] }).via).toEqual([2, 4])
    expect(walkTo([2, 4], { pieces: [[piece(2, 3, 1)]] }).via).not.toEqual([2, 4])
  })

  it('walks straight when already there, keeping the piece it was walking round', () => {
    const { via, p } = walkTo([0, 0], {
      pieces: [[piece(0, 0.0000005, 0.0000001)]],
      tweak: (q) => {
        q.m.goal = new THREE.Vector3(1, 0, 1)
        Object.assign(q.r.around, { x: 1, z: 2, side: 1 })
      },
    })
    expect(via).toEqual([0, 0])
    expect(p.r.around.x).toBe(1)
    const tiny = walkTo([0.000001, 0], {
      pieces: [[piece(0.0000005, 0, 0.0000001)]],
      tweak: (q) => (q.m.goal = new THREE.Vector3(1, 0, 1)),
    })
    expect(tiny.via[1]).toBeCloseTo(0.3)
  })

  it('keeps the side it chose round a piece while it is the same one, and chooses again for another', () => {
    const chosen = (x: number, z: number) =>
      walkTo(ahead, {
        pieces: [[piece(0.1, 2, 0.3)]],
        tweak: (p) => Object.assign(p.r.around, { x, z, side: -1 }),
      })
    expect(chosen(0.1, 2).via[0]).toBeCloseTo(0.7)
    expect(chosen(0.1, 9).via[0]).toBeCloseTo(-0.5)
    expect(chosen(9, 2).via[0]).toBeCloseTo(-0.5)
    expect(chosen(0.1, 2).p.r.around).toMatchObject({ x: 0.1, z: 2, side: -1 })
    expect(chosen(0.1, 9).p.r.around).toMatchObject({ x: 0.1, z: 2, side: 1 })
  })

  it('forgets the piece once nothing is in its way', () => {
    const { p } = walkTo(ahead, {
      pieces: [[piece(1, 2, 0.3)]],
      tweak: (q) => Object.assign(q.r.around, { x: 1, z: 2, side: 1 }),
    })
    expect(p.r.around.x).toBeNaN()
    expect(p.r.around.z).toBeNaN()
  })

  it('walks round one that will not get out of its way, for as long as it is told to', () => {
    const blocked = (blockT: number, dt: number) =>
      walkTo(ahead, {
        dt,
        tweak: (p) => {
          p.r.blocker = [piece(0.1, 2, 0.3)]
          p.r.blockT = blockT
        },
      })
    const round = blocked(1, 0.25)
    expect(round.via[0]).toBeCloseTo(-0.5)
    expect(round.p.r.blockT).toBeCloseTo(0.75)
    expect(round.p.r.around.x).toBe(Infinity)
    expect(blocked(0.25, 0.25).via).toEqual(ahead)
    expect(blocked(0.1, 1).p.r.blockT).toBe(0)
  })

  const edge = (left: number, right: number) => (x: number, z: number) =>
    [Math.min(right, Math.max(left, x)), z] as [number, number]
  const inPlace =
    (clamp: (x: number, z: number) => [number, number]): ClampTo =>
    (p) => {
      ;[p.x, p.z] = clamp(p.x, p.z)
    }
  const near = [[piece(0.1, 2, 0.3)]]

  it.each([
    ['clamp', (c: ReturnType<typeof edge>) => ({ clamp: c })],
    ['clampTo', (c: ReturnType<typeof edge>) => ({ clamp: free, clampTo: inPlace(c) })],
  ])('with %s, takes the other side when the edge leaves no way round on the first', (_n, how) => {
    expect(walkTo(ahead, { pieces: near, ...how(edge(-0.3, 9)) }).via[0]).toBeCloseTo(0.7)
    expect(walkTo(ahead, { pieces: near, ...how(edge(-0.38, 9)) }).via[0]).toBeCloseTo(-0.5)
    expect(walkTo(ahead, { pieces: near, ...how(edge(-0.3, 0.58)) }).via[0]).toBeCloseTo(0.7)
  })

  it('goes straight on when hemmed in against the edge both ways', () => {
    const { via } = walkTo(ahead, { pieces: near, clamp: edge(-0.3, 0.3) })
    expect(via).toEqual(ahead)
  })

  it('waits for the one it made way for while that walks, and no longer once it has stopped', () => {
    const waiting = (yieldTo: RoutineState | null, waitT = 1) =>
      walkTo(ahead, {
        dt: 0.25,
        tweak: (p) => {
          p.r.waitT = waitT
          p.r.yieldTo = yieldTo
          p.r.stuckT = 1
          p.r.nearest = 3
        },
      })
    const walker = createRoutineState()
    walker.routine = 'toBowl'
    const sitter = createRoutineState()
    sitter.routine = 'eating'
    const stays = waiting(walker)
    expect([stays.arrived, stays.p.r.waitT, stays.p.m.goal]).toEqual([false, 0.75, null])
    const goes = waiting(sitter)
    expect([goes.p.r.waitT, goes.p.r.yieldTo]).toEqual([0, null])
    expect(goes.p.m.goal).not.toBeNull()
    expect(waiting(null).p.r.waitT).toBe(0.75)
    // Not waiting at all: what it knows of the way carries on
    expect(waiting(null, 0).p.r.stuckT).toBeCloseTo(1.25)
  })

  it('is there only within 6 cm, still, and counts getting 5 cm nearer as progress', () => {
    expect(walkTo([0.06, 0]).arrived).toBe(true)
    expect(walkTo([0.0601, 0]).arrived).toBe(false)
    const stuck = (from: number) => walkTo([1, 0], { dt: 0.25, tweak: (p) => (p.r.nearest = from) })
    expect([stuck(1.05).p.r.stuckT, stuck(1.0501).p.r.stuckT]).toEqual([0.25, 0])
  })

  it('sets a new goal only when the way has moved more than 2 cm from the last', () => {
    const goalAt = (dx: number) =>
      walkTo([1, 3], { tweak: (p) => (p.m.goal = new THREE.Vector3(1 + dx, 0, 3)) }).p.m.goal!.x
    expect([goalAt(0.01), goalAt(0.03)]).toEqual([1.01, 1])
    const exactly = walkTo([0, 3], { tweak: (p) => (p.m.goal = new THREE.Vector3(0.02, 0, 3)) })
    expect(exactly.p.m.goal!.x).toBe(0.02)
    const lengthways = walkTo([1, 3], { tweak: (p) => (p.m.goal = new THREE.Vector3(1, 0, 3.01)) })
    expect(lengthways.p.m.goal!.z).toBe(3.01)
  })
})

/** One frame from `routine`, in the room alone unless `ctx` brings the other, with `tweak` setting the scene. */
function frame(
  routine: Routine,
  tweak: (p: Pup) => void = () => {},
  ctx: Partial<RoutineCtx> = {},
  { now = at(12), dt = DT } = {},
) {
  const p = pup(0.12, -0.12)
  p.r.routine = routine
  tweak(p)
  const ev = stepRoutine(
    p.r,
    p.m,
    { ...base, now, care: p.care, spots: SPOTS, place: 0, bowl: 0, ...ctx },
    dt,
  )
  return { p, ev }
}

describe('on its way to bed', () => {
  const tired =
    (energy: number, more: Partial<Care> = {}) =>
    (p: Pup) => {
      p.care = { ...p.care, energy, ...more }
    }
  const stillGoing = (tweak: (p: Pup) => void, ctx: Partial<RoutineCtx> = {}) =>
    frame('toBed', tweak, ctx).p.r.routine === 'toBed'

  it('goes on while it is sleepy and not hungry, and gives up the walk otherwise', () => {
    expect(stillGoing(tired(0.19))).toBe(true)
    expect(stillGoing(tired(0.2))).toBe(false)
    expect(stillGoing(tired(0.89, { hunger: 0.3 }), { bowl: 0 })).toBe(false)
    expect(stillGoing(tired(0.8), {})).toBe(false)
    expect(stillGoing(tired(0.8), { now: at(23) })).toBe(true)
    const napping = (nap: 'bed' | 'floor', t = 0) =>
      stillGoing((p) => {
        tired(0.8)(p)
        p.r.nap = nap
        p.r.t = t
      })
    expect([napping('bed'), napping('floor'), napping('bed', 200)]).toEqual([true, true, true])
  })

  it('wakes more tired than it went to bed, if it was tired', () => {
    const awake = (energy: number) =>
      stillGoing((p) => {
        tired(energy)(p)
        p.r.tired = true
      })
    expect([awake(0.89), awake(0.9)]).toEqual([true, false])
  })

  it('gives it up for a full bowl it is hungry for, at hunger 0.3', () => {
    const hungry = (hunger: number, bowl: number) => stillGoing(tired(0.1, { hunger }), { bowl })
    expect([hungry(0.29, 1), hungry(0.3, 1), hungry(1, 0)]).toEqual([true, false, true])
  })

  it('stops dead when it gives up, or has no bed', () => {
    const goal = (tweak: (p: Pup) => void, ctx: Partial<RoutineCtx> = {}) => {
      const { p } = frame(
        'toBed',
        (q) => {
          q.m.goal = new THREE.Vector3(1, 0, 1)
          tweak(q)
        },
        ctx,
      )
      return [p.r.routine, p.m.goal]
    }
    expect(goal(tired(0.5))).toEqual(['none', null])
    expect(goal(tired(0.1), { spots: { ...SPOTS, beds: [] } })).toEqual(['none', null])
  })

  it('turns once round on the spot when there, ending at the slot heading', () => {
    const there = (tweak: (p: Pup) => void) =>
      frame('toBed', (p) => {
        tired(0.1)(p)
        p.r.target.copy(p.m.pos)
        tweak(p)
      }).p
    const arrived = there((p) => {
      p.m.heading = 0.5
      p.r.heading = 1.5
      p.m.pose = 'sit'
      p.m.poseT = 3
    })
    expect(arrived.r.turnLeft).toBeCloseTo(Math.PI * 2 + 1)
    expect(arrived.m.face).toBeCloseTo(0.5 + 0.8)
    expect([arrived.m.pose, arrived.m.poseT]).toEqual(['stand', 0])
    const standing = there((p) => {
      p.r.turnLeft = 3
      p.m.poseT = 3
    })
    expect(standing.m.poseT).toBe(3)
    const turning = there((p) => {
      p.r.turnLeft = 3
      p.r.lastHeading = 0.1
      p.m.heading = 0.35
    })
    expect(turning.r.turnLeft).toBeCloseTo(2.75)
    expect(turning.r.lastHeading).toBe(0.35)
    expect(turning.m.face).toBeCloseTo(0.35 + 0.8)
    const almost = there((p) => {
      p.r.turnLeft = 0.06
      p.r.lastHeading = p.m.heading
    })
    expect([almost.r.routine, almost.m.face]).toEqual(['sleeping', null])
  })
})

describe('a nap on the floor', () => {
  const napper = (p: Pup) => {
    p.r.nap = 'floor'
    p.care = { ...p.care, energy: 0.8 }
  }
  const after = (
    routine: Routine,
    tweak: (p: Pup) => void,
    ctx: Partial<RoutineCtx> = {},
    at12 = {},
  ) =>
    frame(
      routine,
      (p) => {
        napper(p)
        tweak(p)
      },
      ctx,
      at12,
    ).p

  it('wakes after three minutes asleep, not a moment before', () => {
    const asleep = (t: number) =>
      after(
        'sleeping',
        (p) => {
          p.m.pose = 'sleep'
          p.r.t = t
        },
        {},
        { dt: 0.5 },
      ).r.routine
    expect([asleep(179.4), asleep(179.5)]).toEqual(['sleeping', 'stretch'])
  })

  it('makes room for the other lying there, and settles once there', () => {
    const p = after('makingRoom', (q) => q.r.target.copy(q.m.pos))
    expect(p.r.routine).toBe('settling')
  })

  it('gives up making room after 8 s, staying up a while', () => {
    const room = (t: number) =>
      after(
        'makingRoom',
        (p) => {
          p.r.t = t
          p.r.alone = 50
          p.m.goal = new THREE.Vector3(1, 0, 1)
        },
        {},
        { dt: 0.5 },
      )
    expect([room(7.5).r.routine, room(7.5).r.alone]).toEqual(['makingRoom', 50.5])
    const over = room(7.6)
    expect([over.r.routine, over.r.alone, over.m.goal]).toEqual(['none', 0, null])
  })

  it('stops making room for a meal it is hungry for, or once no longer sleepy', () => {
    const stops = (tweak: (p: Pup) => void, ctx: Partial<RoutineCtx> = {}) => {
      const p = after(
        'makingRoom',
        (q) => {
          q.m.goal = new THREE.Vector3(1, 0, 1)
          tweak(q)
        },
        ctx,
      )
      return [p.r.routine, p.m.goal]
    }
    expect(stops((p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 })).toEqual(['none', null])
    expect(stops((p) => (p.r.nap = null))).toEqual(['none', null])
  })

  it('sits, then lies, then sleeps, a few seconds each', () => {
    const settling = (t: number, tweak: (p: Pup) => void = () => {}) =>
      after(
        'settling',
        (p) => {
          p.r.t = t
          tweak(p)
        },
        {},
        { dt: 0.5 },
      )
    const sat = settling(1.4)
    expect([sat.m.pose, sat.m.poseDur]).toEqual(['sit', 3])
    const lay = settling(1.5)
    expect([lay.m.pose, lay.m.poseDur]).toEqual(['lie', 4])
    expect(settling(4.4).m.pose).toBe('lie')
    const asleep = settling(4.5)
    expect([asleep.r.routine, asleep.m.pose]).toEqual(['sleeping', 'sleep'])
    const sitting = settling(1, (p) => {
      setPose(p.m, 'sit', 99)
    })
    expect([sitting.m.pose, sitting.m.poseDur]).toEqual(['sit', 99])
    const lying = settling(3, (p) => {
      setPose(p.m, 'lie', 99)
    })
    expect([lying.m.pose, lying.m.poseDur]).toEqual(['lie', 99])
  })

  it('stands up from settling for a meal it is hungry for, or at night', () => {
    const up = (ctx: Partial<RoutineCtx>, now = at(12), hunger = 0.3) =>
      after(
        'settling',
        (p) => {
          setPose(p.m, 'sit', 99)
          p.care = { ...p.care, hunger }
          p.m.poseT = 5
        },
        ctx,
        { now },
      )
    for (const p of [up({ bowl: 1 }), up({}, at(23))]) {
      expect([p.r.routine, p.m.pose]).toEqual(['none', 'stand'])
    }
    const standing = after(
      'settling',
      (p) => {
        p.care = { ...p.care, hunger: 0.5 }
        p.m.poseT = 5
      },
      { bowl: 1 },
    )
    expect(standing.m.poseT).toBe(5)
  })
})

describe('napping off the other lying there', () => {
  const WIDE = fitCamera(createCamera(), 2.1)
  const room = {
    spots: computeSpots(WIDE, 1),
    clamp: (x: number, z: number) => clampPlay(WIDE, x, z),
  }
  const lying = (x: number, z: number, heading: number) => {
    const peer = createPeer(BREEDS.shiba.defaultPersona)
    peer.pos.set(x, 0, z)
    peer.heading = heading
    peer.pose = 'sleep'
    peer.routine = 'sleeping'
    return peer
  }
  const nap = (peer: Peer, [x, z]: [number, number], more: Partial<RoutineCtx> = {}) =>
    frame(
      'none',
      (p) => {
        p.m.pos.set(x, 0, z)
        p.r.alone = 200
        p.care = { ...p.care, energy: 0.8, hunger: 0.3 }
      },
      { ...room, cuddly: 0.2, energy: 0.8, peer, random: () => 0.9, ...more },
    ).p.r

  // The spot 0.9 from the middle of the other, on the near side and the nearest one that is 0.7 clear of it
  it.each([
    [lying(0, 0, 0), [0.12, -0.12], [0.45, -0.5744]],
    [lying(0, 0, Math.PI / 2), [0.3, 0.1], [-0.245, 0.7794]],
    [lying(0.2, 0.1, 2.3), [0, 0.5], [-0.4266, 0.4134]],
    [lying(0, 0, 0), [0.12, 0.8], [-0.7794, 0.655]],
    [lying(0.3, -0.5, 0.7), [0.4, -0.4], [0.432, -1.2432]],
    [lying(0.6, 0, 0), [0.3, 0.205], [-0.3, 0.205]],
  ] as const)('goes to the one nearest, on its own side', (peer, from, to) => {
    const r = nap(peer, [...from])
    expect(r.routine).toBe('makingRoom')
    expect(r.target.x).toBeCloseTo(to[0], 3)
    expect(r.target.z).toBeCloseTo(to[1], 3)
  })

  it('skips one with no room to stand, or stays up when there is none anywhere', () => {
    const edge = (x: number, z: number): [number, number] => [Math.min(x, 0.3), z]
    const r = nap(lying(0, 0, 0), [0.12, -0.12], { clamp: edge })
    expect([r.target.x, r.target.z].map((v) => Math.round(v * 1e4) / 1e4)).toEqual([
      -0.7794, -0.245,
    ])
    const none = nap(lying(0, 0, 0), [0.12, -0.12], { clamp: () => [100, 100] })
    expect([none.routine, none.alone]).toEqual(['none', 0])
  })

  it('looks only on its own side of the other, none if that is all shut', () => {
    const shut = (x: number, z: number): [number, number] => [x, Math.max(z, 0.9)]
    const stays = (peer: Peer, from: [number, number]) => {
      const r = nap(peer, from, { clamp: shut })
      return [r.routine, r.alone]
    }
    expect(stays(lying(0, 0, 0), [0.12, -0.12])).toEqual(['none', 0])
    expect(stays(lying(0, 0, 0), [0, 0.205])).toEqual(['none', 0])
    expect(stays(lying(0.5, 0.3, 0), [0.5, -0.2])).toEqual(['none', 0])
  })
})

/** The other, standing at (x, z) turned to `heading`, doing `routine`. */
const standing = (x: number, z: number, heading: number, routine: Routine = 'none'): Peer => {
  const peer = createPeer(BREEDS.shiba.defaultPersona)
  peer.pos.set(x, 0, z)
  peer.heading = heading
  peer.routine = routine
  return peer
}
const noEdge = (x: number, z: number): [number, number] => [x, z]

describe('going up to greet', () => {
  const greet = (
    peer: Peer | undefined,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) => frame('greeting', tweak, { peer, clamp: noEdge, ...more }, opts)
  /** At its place by the other, at (0, 1.15) from it and turned to it. */
  const there = (p: Pup) => {
    p.m.pos.set(0, 0, 1.15)
    p.m.heading = Math.PI
    p.r.target.set(0, 0, 1.15)
  }

  it.each([
    ['no longer there', undefined],
    ['busy', Object.assign(standing(0, 0, 0, 'greeted'), { busy: true })],
    ['sitting', Object.assign(standing(0, 0, 0, 'greeted'), { pose: 'sit' as const })],
    ['at something else', standing(0, 0, 0, 'eating')],
  ])('gives it up when the other is %s', (_name, peer) => {
    const { p, ev } = greet(peer, (q) => {
      q.m.goal = new THREE.Vector3(1, 0, 1)
      q.r.greetDue = 5
    })
    expect([p.r.routine, p.m.goal, ev.greeted]).toEqual(['none', null, undefined])
    expect([p.r.greetDue, p.m.bowGoal]).toEqual([0, 0])
  })

  it('gives it up for a meal it is hungry for, or when sleepy', () => {
    const peer = standing(0, 0, 0, 'greeted')
    const hungry = greet(peer, (p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 })
    const sleepy = greet(peer, (p) => (p.care = { ...p.care, energy: 0.1 }))
    expect([hungry.p.r.routine, sleepy.p.r.routine]).toEqual(['none', 'none'])
  })

  it('waits only a second for the other to turn to be greeted, ten for itself to get there', () => {
    const peer = standing(3, 3, 0)
    const after = (t: number, other: Peer) => greet(other, (p) => (p.r.t = t), {}, { dt: 0.5 }).p.r
    expect([after(0.4, peer).routine, after(0.5, peer).routine]).toEqual(['greeting', 'none'])
    const greeted = standing(3, 3, 0, 'greeted')
    expect([after(9.5, greeted).routine, after(9.6, greeted).routine]).toEqual(['greeting', 'none'])
  })

  it('walks up to a spot head to head with the other, from the side it comes from', () => {
    const peer = standing(0.5, 0.3, 0, 'greeted')
    const { p } = greet(peer, (q) => {
      q.m.pos.set(2.3, 0, 2.7)
      q.r.target.set(5, 0, 5)
      q.r.there = true
    })
    expect([p.r.target.x, p.r.target.z]).toEqual([1.19, 1.22].map((v) => expect.closeTo(v, 5)))
    expect([p.r.there, p.r.sniffT]).toEqual([false, -1])
    expect(p.m.goal).not.toBeNull()
    const stacked = greet(peer, (q) => q.m.pos.set(0.5, 0, 0.3)).p
    expect([stacked.r.target.x, stacked.r.target.z]).toEqual([0.5, 0.3])
  })

  it('keeps the spot it chose unless the other moved it more than 6 cm', () => {
    const peer = standing(0, 0, 0, 'greeted')
    const target = (dx: number) =>
      greet(peer, (q) => {
        q.m.pos.set(1.8, 0, 2.4)
        q.r.target.set(0.69 + dx, 0, 0.92)
      }).p.r.target.x
    expect(target(0.03)).toBeCloseTo(0.72)
    expect(target(0.07)).toBeCloseTo(0.69)
    const exactly = greet(peer, (q) => q.r.target.set(0, 0, 0), { clamp: () => [0.06, 0] })
    expect(exactly.p.r.target.x).toBe(0)
  })

  it('begins sniffing once there, each turned to the other, and not before', () => {
    const peer = standing(0, 0, 0, 'greeted')
    const sniffT = (tweak: (p: Pup) => void, other = peer) =>
      greet(other, (p) => {
        there(p)
        tweak(p)
      }).p.r.sniffT
    expect(sniffT(() => {})).toBeCloseTo(DT)
    expect(sniffT((p) => (p.m.heading = 0))).toBe(-1)
    expect(sniffT(() => {}, standing(0, 0, 1, 'greeted'))).toBe(-1)
  })

  it('sniffs noses three seconds, bowing and bobbing, turned to the other', () => {
    const peer = standing(0, 0, 0, 'greeted')
    const sniff = (sniffT: number, dt: number) =>
      greet(
        peer,
        (p) => {
          there(p)
          p.r.sniffT = sniffT
          p.r.heading = 9
          p.m.bowGoal = 1
        },
        {},
        { dt },
      )
    const up = sniff(0.1, 0.1)
    expect([up.p.r.sniffT, up.p.m.bowGoal, up.p.r.heading]).toEqual([
      expect.closeTo(0.2),
      0.225,
      Math.PI,
    ])
    expect(sniff(0.9, 0.1).p.m.bowGoal).toBe(0)
    const under = sniff(2.4, 0.5)
    expect([under.p.r.routine, under.ev.greeted]).toEqual(['greeting', undefined])
    const done = sniff(2.5, 0.5)
    expect([done.p.r.routine, done.ev.greeted, done.p.r.greetAgo]).toEqual(['none', true, 0])
  })

  it('goes on sniffing from the moment it began, even a step off its spot', () => {
    const { p } = greet(
      standing(0, 0, 0, 'greeted'),
      (q) => {
        q.m.pos.set(0, 0, 3)
        q.r.target.set(0, 0, 1.15)
        q.r.sniffT = 0
      },
      {},
      { dt: 0.1 },
    )
    expect(p.r.sniffT).toBeCloseTo(0.1)
  })
})

describe('being greeted', () => {
  const greeted = (
    peer: Peer | undefined,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) =>
    frame(
      'greeted',
      (p) => {
        p.m.pos.set(0, 0, 0)
        tweak(p)
      },
      { peer, ...more },
      opts,
    )
  const towards = standing(0, 1.15, Math.PI, 'greeting')

  it.each([
    ['gone', undefined, () => {}],
    ['at something else', standing(0, 1.15, Math.PI, 'none'), () => {}],
    ['called away', towards, (p: Pup) => (p.m.goal = new THREE.Vector3(1, 0, 1))],
    ['hungry', towards, (p: Pup) => (p.care = { ...p.care, hunger: 0.5 })],
    ['sleepy', towards, (p: Pup) => (p.care = { ...p.care, energy: 0.1 })],
  ])('gives it up when %s, glad of it only once the sniff was long enough', (_n, peer, tweak) => {
    const over = (sniffT: number) =>
      greeted(
        peer,
        (p) => {
          p.r.sniffT = sniffT
          tweak(p)
        },
        { bowl: 1 },
      )
    expect([over(2.7).p.r.routine, over(2.7).ev.greeted]).toEqual(['none', undefined])
    expect([over(2.75).p.r.routine, over(2.75).ev.greeted]).toEqual(['none', true])
  })

  it('counts the sniff only while near, facing and faced', () => {
    const sniffT = (peer: Peer, heading = 0) =>
      greeted(peer, (p) => (p.m.heading = heading)).p.r.sniffT
    expect(sniffT(towards)).toBeCloseTo(DT)
    expect(sniffT(standing(0, 1.4, Math.PI, 'greeting'))).toBe(-1)
    expect(sniffT(towards, 1)).toBe(-1)
    expect(sniffT(towards, -0.4)).toBe(-1)
    expect(sniffT(standing(0, 1.15 + 0.2, Math.PI, 'greeting'))).toBe(-1)
    expect(sniffT(standing(0, 1.15, 0, 'greeting'))).toBe(-1)
    const m = { x: 0.5, z: 0.3 },
      o = { x: 1, z: 1.1 }
    const diagonal = standing(o.x, o.z, Math.atan2(m.x - o.x, m.z - o.z), 'greeting')
    const sideways = greeted(diagonal, (p) => {
      p.m.pos.set(m.x, 0, m.z)
      p.m.heading = Math.atan2(o.x - m.x, o.z - m.z)
    })
    expect(sideways.p.r.sniffT).toBeCloseTo(DT)
  })

  it('bobs while the other is near, by the beat of its own time', () => {
    const bow = (peer: Peer, t: number) =>
      greeted(
        peer,
        (p) => {
          p.r.t = t
          p.m.bowGoal = 0.5
        },
        {},
        { dt: 0.5 },
      ).p.m.bowGoal
    const far = standing(0, 3, Math.PI, 'greeting')
    expect([bow(towards, -0.5), bow(towards, 0), bow(far, -0.5)]).toEqual([0.225, 0, 0])
  })
})

describe('asking to play', () => {
  const invite = (
    peer: Peer | undefined,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) =>
    frame(
      'inviting',
      (p) => {
        p.r.playAgo = 40
        tweak(p)
      },
      { peer, ...more },
      opts,
    )
  const other = standing(1, 1, 0)

  it('joins in as soon as the other starts sparring, and gives up with no other', () => {
    expect(invite(standing(1, 1, 0, 'sparring')).p.r.routine).toBe('sparring')
    expect(invite(undefined).p.r.routine).toBe('none')
  })

  it('bows to the other for up to two seconds', () => {
    const asking = invite(other, (p) => (p.r.t = 1.5), {}, { dt: 0.5 })
    expect([asking.p.r.routine, asking.p.m.bowGoal]).toEqual(['inviting', 1])
    expect(asking.p.r.heading).toBeCloseTo(Math.atan2(1 - 0.12, 1 + 0.12))
    const over = invite(
      other,
      (p) => {
        p.r.t = 1.6
        p.m.goal = new THREE.Vector3(1, 0, 1)
        p.m.bowGoal = 1
        p.m.face = 1
      },
      {},
      { dt: 0.5 },
    )
    expect([
      over.p.r.routine,
      over.p.r.playAgo,
      over.p.m.goal,
      over.p.m.face,
      over.p.m.bowGoal,
      over.ev.played,
    ]).toEqual(['none', 0, null, null, 0, undefined])
  })

  it('gives it up when the other is busy or not standing, or for a meal or sleep', () => {
    const ends = (peer: Peer, tweak: (p: Pup) => void = () => {}, more: Partial<RoutineCtx> = {}) =>
      invite(peer, tweak, more).p.r.routine
    expect([
      ends(Object.assign(standing(1, 1, 0), { busy: true })),
      ends(Object.assign(standing(1, 1, 0), { pose: 'sit' as const })),
      ends(other, (p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 }),
      ends(other, (p) => (p.care = { ...p.care, energy: 0.1 })),
    ]).toEqual(['none', 'none', 'none', 'none'])
  })

  it('with both asking at once, the one in the second place answers instead, keeping its pause', () => {
    const both = standing(1, 1, 0, 'inviting')
    const second = invite(both, (p) => (p.m.bowGoal = 1), { place: 1 })
    expect([second.p.r.routine, second.p.m.bowGoal, second.p.r.playAgo]).toEqual([
      'none',
      0,
      expect.closeTo(40, 1),
    ])
    expect(invite(both, () => {}, { place: 0 }).p.r.routine).toBe('inviting')
    expect(invite(other, () => {}, { place: 1 }).p.r.routine).toBe('inviting')
  })
})

describe('playing in place', () => {
  const play = (
    peer: Peer | undefined,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) => frame('sparring', tweak, { peer, ...more }, opts)
  const mate = standing(1, 1, 0, 'sparring')

  it('ends at eight seconds, and counts as played if the other ended it within half a second', () => {
    const at = (playT: number, peer = mate) =>
      play(peer, (p) => (p.r.playT = playT), {}, { dt: 0.5 })
    expect(at(7.4).p.r.routine).toBe('sparring')
    const done = at(7.5)
    expect([done.p.r.routine, done.ev.played, done.p.r.playAgo]).toEqual(['none', true, 0])
    const early = at(6.9, standing(1, 1, 0))
    expect([early.p.r.routine, early.ev.played]).toEqual(['none', undefined])
    expect(at(7, standing(1, 1, 0)).ev.played).toBe(true)
    expect(play(undefined, (p) => (p.r.playT = 7.5), {}, { dt: 0.5 }).ev.played).toBe(true)
  })

  it('ends for a busy other, a meal or sleep, whatever the time', () => {
    const ends = (peer: Peer, tweak: (p: Pup) => void = () => {}, more: Partial<RoutineCtx> = {}) =>
      play(peer, tweak, more).p.r.routine
    expect([
      ends(Object.assign(standing(1, 1, 0, 'sparring'), { busy: true })),
      ends(standing(1, 1, 0, 'eating')),
      ends(mate, (p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 }),
      ends(mate, (p) => (p.care = { ...p.care, energy: 0.1 })),
    ]).toEqual(['none', 'none', 'none', 'none'])
  })

  // [place, seconds in before, step, bows, swings to]: a beat of 1.6 s, the second half a beat behind
  it.each([
    [0, 0, 0.4, true, 0],
    [0, 0.3, 0.5, false, -1],
    [0, 0.7, 0.5, false, -1],
    [0, 1.1, 0.5, true, 0],
    [0, 2.1, 0.5, false, 1],
    [0, 3.7, 0.5, false, -1],
    [1, 0, 0.4, false, -1],
    [1, 0.7, 0.5, true, 0],
  ])('place %i, %f s in, %f later: bows %s, swings %i', (place, before, dt, bows, swing) => {
    const { p } = play(mate, (q) => (q.r.playT = before), { place }, { dt })
    const toOther = Math.atan2(1 - 0.12, 1 + 0.12)
    expect(p.m.bowGoal).toBe(bows ? 1 : 0)
    expect(p.m.face).toBeCloseTo(toOther + swing * 0.6)
    expect(p.m.goal).toBeNull()
  })
})

describe('a few steps behind the other', () => {
  const BIG = fitCamera(createCamera(), 2.1)
  const big = { spots: computeSpots(BIG, 1), clamp: (x: number, z: number) => clampPlay(BIG, x, z) }
  const follow = (
    peer: Peer | undefined,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) =>
    frame(
      'following',
      (p) => {
        p.r.toMudToo = true
        tweak(p)
      },
      { ...big, peer, ...more },
      opts,
    )
  const toMud = standing(0, 0, 0, 'toMud')
  const far = (p: Pup) => p.m.pos.set(2, 0, -2)

  it.each([
    ['gone', undefined, 0],
    ['busy', Object.assign(standing(0, 0, 0, 'toMud'), { busy: true }), 0],
    ['done and clear of the puddle', standing(0, 0, 0, 'none'), 0],
    ['gone for good', toMud, 31],
  ])('stops when the other is %s', (_name, peer, t) => {
    const { p } = follow(
      peer,
      (q) => {
        far(q)
        q.r.t = t
        q.m.goal = new THREE.Vector3(1, 0, 1)
        q.m.face = 1
        q.m.bowGoal = 1
      },
      {},
    )
    expect([p.r.routine, p.m.goal, p.m.face, p.m.bowGoal]).toEqual(['none', null, null, 0])
  })

  it('goes on while the other is still out there, until thirty seconds are up', () => {
    const at = (t: number, peer = toMud) =>
      follow(
        peer,
        (q) => {
          far(q)
          q.r.t = t
        },
        {},
        { dt: 0.5 },
      ).p.r.routine
    expect([at(29.5), at(29.6)]).toEqual(['following', 'none'])
    expect(at(0, standing(-1.479, -0.57 + 0.2, 0, 'none'))).toBe('following')
  })

  it('stops for a meal it is hungry for, or when sleepy', () => {
    const stops = (tweak: (p: Pup) => void, more: Partial<RoutineCtx> = {}) =>
      follow(
        toMud,
        (p) => {
          far(p)
          tweak(p)
        },
        more,
      ).p.r.routine
    expect([
      stops((p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 }),
      stops((p) => (p.care = { ...p.care, energy: 0.1 })),
    ]).toEqual(['none', 'none'])
  })

  it('walks to a spot 1.2 behind the other on the way to the mud, or to the garden', () => {
    const behind = (toMudToo: boolean, peer: Peer) => {
      const { p } = follow(peer, (q) => {
        far(q)
        q.r.toMudToo = toMudToo
        q.r.there = true
        q.r.heading = 9
      })
      return { to: [p.r.target.x, p.r.target.z], goal: p.m.goal, there: p.r.there }
    }
    const mud = behind(true, standing(0, -1, 0, 'toMud'))
    expect(mud.to[0]).toBeCloseTo(1.1525, 3)
    expect(mud.to[1]).toBeCloseTo(-1.3344, 3)
    expect(mud.goal).not.toBeNull()
    expect(mud.there).toBe(false)
    const garden = behind(false, standing(0.5, -1, 0, 'toGarden'))
    expect(garden.to[0]).toBeCloseTo(1.4265, 3)
    expect(garden.to[1]).toBeCloseTo(-1.7626, 3)
    expect(garden.goal).not.toBeNull()
  })

  it('stands watching once within 1.4 of the other, or when there is no room behind it', () => {
    const peer = standing(0.5, -1, 0, 'toGarden')
    const watch = (d: number, more: Partial<RoutineCtx> = {}) =>
      follow(
        peer,
        (q) => {
          q.r.toMudToo = false
          q.m.pos.set(0.5 + d, 0, -1)
          q.m.goal = new THREE.Vector3(1, 0, 1)
          q.r.t = 0.4
          q.r.heading = 9
        },
        more,
        { dt: 0.5 },
      ).p
    for (const p of [watch(1.4), watch(1.2), watch(3, { clamp: () => [100, 100] })]) {
      expect(p.m.goal).toBeNull()
      expect(p.r.heading).toBeCloseTo(-Math.PI / 2)
      expect(p.m.bowGoal).toBe(0.45)
    }
    expect(watch(1.5).m.goal).not.toBeNull()
  })

  it('bobs its head to the beat while it watches', () => {
    const bob = (t: number) =>
      follow(
        toMud,
        (q) => {
          q.m.pos.set(1, 0, 0)
          q.r.t = t
        },
        {},
        { dt: 0.5 },
      ).p.m.bowGoal
    expect([bob(0.4), bob(-0.4)]).toEqual([0.45, 0])
  })
})

describe('stretching', () => {
  const stretch = (tweak: (p: Pup) => void, opts: { dt?: number; now?: number } = {}) =>
    frame('stretch', tweak, {}, opts)

  it('stands up, and starts the stretch with a bow that lasts 0.9 s', () => {
    const sitting = stretch((p) => setPose(p.m, 'sit', 99))
    expect(sitting.p.m.pose).toBe('stand')
    expect(stretch((p) => (p.m.poseT = 5)).p.m.poseT).toBe(5)
    const bow = (t: number) => stretch((p) => (p.r.t = t), { dt: 0.5 }).p.m.bowGoal
    expect([bow(0.3), bow(0.4)]).toEqual([1, 0])
  })

  it('yawns once, as half a second goes by', () => {
    const yawn = (t: number, dt: number) => stretch((p) => (p.r.t = t), { dt }).ev.yawn
    expect([yawn(0, 0.5), yawn(0.4, 0.1), yawn(0.5, 0.5), yawn(0, 0.4)]).toEqual([
      true,
      true,
      undefined,
      undefined,
    ])
  })

  it('is over after a second and a half, tired no longer and ready to go on', () => {
    const over = (t: number, tweak: (p: Pup) => void = () => {}) =>
      stretch(
        (p) => {
          p.r.t = t
          p.r.tired = true
          tweak(p)
        },
        { dt: 0.5 },
      )
    const still = over(0.9)
    expect([still.p.r.routine, still.p.r.tired, still.ev.woke]).toEqual([
      'stretch',
      true,
      undefined,
    ])
    const up = over(1)
    expect([up.p.r.routine, up.p.r.tired, up.ev.woke]).toEqual(['none', false, true])
  })

  it('after a nap it stays up a while, not if it was woken by the night', () => {
    const woken = (nap: 'bed' | 'floor' | null, now = at(12)) =>
      stretch(
        (p) => {
          p.r.t = 1
          p.r.nap = nap
          p.r.alone = 50
          p.r.idle = 50
        },
        { dt: 0.5, now },
      ).p.r
    expect([woken('floor').alone, woken('floor').idle]).toEqual([0, 0])
    expect([woken(null).alone, woken(null).idle]).toEqual([50.5, 50.5])
    expect([woken('floor', at(23)).alone, woken('floor', at(23)).idle]).toEqual([0, 50.5])
  })
})

describe('on its way to the bowl', () => {
  const walkTo = (tweak: (p: Pup) => void, more: Partial<RoutineCtx> = { bowl: 1 }) =>
    frame(
      'toBowl',
      (p) => {
        p.r.target.copy(p.m.pos)
        p.care = { ...p.care, hunger: 0.5 }
        tweak(p)
      },
      more,
    ).p

  it('eats once there and settled, begs instead if it came to beg', () => {
    expect(walkTo(() => {}).r.routine).toBe('eating')
    const faced = (off: number) => walkTo((p) => (p.r.heading = off)).r.routine
    expect([faced(0.07999999999999999), faced(0.0801)]).toEqual(['eating', 'toBowl'])
    const settled = (yawRate: number) => walkTo((p) => (p.m.yawRate = yawRate)).r.routine
    expect([settled(0.3), settled(0.31), settled(-0.31)]).toEqual(['eating', 'toBowl', 'toBowl'])
    const begs = walkTo(
      (p) => {
        p.r.beg = true
        p.m.yawRate = 2
        p.r.begAgo = 5
      },
      { bowl: 0 },
    )
    expect([begs.r.routine, begs.r.begAgo, begs.m.pose, begs.m.poseDur]).toEqual([
      'begging',
      0,
      'sit',
      4,
    ])
  })

  it('stops a beg for a bowl that was filled', () => {
    expect(walkTo((p) => (p.r.beg = true)).r.beg).toBe(false)
    expect(walkTo((p) => (p.r.beg = true), { bowl: 0 }).r.beg).toBe(true)
  })

  it('gives up when its bowl is empty and it is not begging, or there is no bowl', () => {
    const stops = (tweak: (p: Pup) => void, more: Partial<RoutineCtx>) =>
      walkTo((p) => {
        p.m.goal = new THREE.Vector3(1, 0, 1)
        p.m.face = 1
        tweak(p)
      }, more)
    for (const p of [
      stops(() => {}, { bowl: 0 }),
      stops(() => {}, { bowl: 1, spots: { ...SPOTS, bowls: [] } }),
    ]) {
      expect([p.r.routine, p.m.goal, p.m.face]).toEqual(['none', null, null])
    }
    expect(stops((p) => (p.r.beg = true), { bowl: 0 }).r.routine).not.toBe('none')
  })

  it('stands up to walk', () => {
    expect(walkTo((p) => setPose(p.m, 'sit', 99)).m.pose).toBe('stand')
    expect(walkTo((p) => (p.m.poseT = 5)).m.poseT).toBe(5)
  })
})

describe('eating and begging', () => {
  const eat = (
    tweak: (p: Pup) => void,
    more: Partial<RoutineCtx> = { bowl: 1 },
    opts: { dt?: number } = {},
  ) => frame('eating', tweak, more, opts)

  it('stops for a call or a trick, even when still on its feet or without a goal', () => {
    const stops = (tweak: (p: Pup) => void) => eat(tweak).p.r.routine
    expect([
      stops((p) => (p.m.goal = new THREE.Vector3(1, 0, 1))),
      stops((p) => setPose(p.m, 'sit', 99)),
      stops(() => {}),
    ]).toEqual(['none', 'none', 'eating'])
  })

  it('turns to its bowl and leans over it', () => {
    const { p } = eat((q) => (q.r.heading = 1))
    expect(p.m.face).toBeCloseTo(0.8)
    expect(p.m.bowGoal).toBe(0.6)
  })

  it('is fed when the last of the bowl goes, and not before', () => {
    const left = (bowl: number, dt: number) => eat(() => {}, { bowl }, { dt }).ev
    expect(left(2e-9, 4e-9)).toMatchObject({ bowl: 0, fed: true })
    expect(left(3e-9, 4e-9).fed).toBeUndefined()
    expect(left(0.5, 0.5).bowl).toBe(0.375)
  })

  it('goes back to the bowl for a full one, hungry', () => {
    const { p } = frame(
      'begging',
      (q) => {
        setPose(q.m, 'sit', 99)
        q.r.beg = true
        q.care = { ...q.care, hunger: 0.5 }
      },
      { bowl: 1 },
    )
    expect([p.r.routine, p.m.pose, p.r.beg]).toEqual(['toBowl', 'stand', false])
  })

  it('begs sitting four seconds, then gives it up', () => {
    const begs = (t: number, tweak: (p: Pup) => void = () => {}) =>
      frame(
        'begging',
        (p) => {
          setPose(p.m, 'sit', 99)
          p.care = { ...p.care, hunger: 0.5 }
          p.r.t = t
          p.r.begAgo = 5
          tweak(p)
        },
        { bowl: 0 },
        { dt: 0.5 },
      ).p
    expect(begs(3.4).r.routine).toBe('begging')
    const over = begs(3.5)
    expect([over.r.routine, over.r.begAgo]).toEqual(['none', 0])
    expect(begs(0, (p) => setPose(p.m, 'stand')).r.routine).toBe('none')
  })
})

describe('on its way to the mud', () => {
  const walk = (tweak: (p: Pup) => void = () => {}, more: Partial<RoutineCtx> = {}) =>
    frame(
      'toMud',
      (p) => {
        p.r.target.copy(p.m.pos)
        tweak(p)
      },
      more,
    ).p

  it('stamps about in it once there and facing it', () => {
    expect(walk().r.routine).toBe('splashing')
    expect(walk((p) => (p.r.heading = 1)).r.routine).toBe('toMud')
    expect(walk((p) => setPose(p.m, 'sit', 99)).m.pose).toBe('stand')
    expect(walk((p) => (p.m.poseT = 5)).m.poseT).toBe(5)
  })

  it('gives it up for a meal it is hungry for, or sleepy, or when the other set off first', () => {
    const stops = (tweak: (p: Pup) => void, more: Partial<RoutineCtx> = {}) => {
      const p = walk((q) => {
        q.m.goal = new THREE.Vector3(1, 0, 1)
        tweak(q)
      }, more)
      return [p.r.routine, p.m.goal]
    }
    const other = standing(0, 0, 0, 'toMud')
    expect(stops((p) => (p.care = { ...p.care, hunger: 0.5 }), { bowl: 1 })).toEqual(['none', null])
    expect(stops((p) => (p.care = { ...p.care, energy: 0.1 }))).toEqual(['none', null])
    expect(stops(() => {}, { peer: other, place: 1 })).toEqual(['none', null])
    expect(stops(() => {}, { peer: other, place: 0 })[0]).toBe('toMud')
    expect(stops(() => {}, { peer: standing(0, 0, 0, 'none'), place: 1 })[0]).toBe('toMud')
  })
})

describe('in the mud', () => {
  const splash = (
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) =>
    frame(
      'splashing',
      (p) => {
        p.r.heading = 0.5
        p.m.bowGoal = 0.1
        tweak(p)
      },
      more,
      opts,
    ).p

  it('stops for a call or a trick, but not for rolling or digging as it chose', () => {
    const stops = (tweak: (p: Pup) => void) => {
      const p = splash((q) => {
        q.m.face = 1
        tweak(q)
      })
      return [p.r.routine, p.m.face]
    }
    expect(stops((p) => (p.m.goal = new THREE.Vector3(1, 0, 1)))).toEqual(['none', null])
    expect(stops((p) => setPose(p.m, 'sit', 99))).toEqual(['none', null])
    expect(
      stops((p) => {
        setPose(p.m, 'roll')
        p.r.wallow = 'roll'
        p.r.t = 3
      })[0],
    ).toBe('splashing')
    expect(
      stops((p) => {
        setPose(p.m, 'roll')
        p.r.wallow = 'dig'
        p.r.t = 3
      })[0],
    ).toBe('none')
  })

  it('stamps from foot to foot, sniffing at it, for 2.1 s', () => {
    const stamp = (before: number, dt: number) => splash((p) => (p.r.t = before), {}, { dt })
    // Turns a little to one side then the other every 0.7 s
    expect(stamp(0, 0.35).m.face).toBeCloseTo(0.5 - 0.4)
    expect(stamp(0.5, 0.3).m.face).toBeCloseTo(0.5 + 0.4)
    expect(stamp(1, 0.5).m.face).toBeCloseTo(0.5 - 0.4)
    // Bowing to it now and then
    expect([stamp(0, 0.5).m.bowGoal, stamp(0, 0.1).m.bowGoal, stamp(0, 0.2).m.bowGoal]).toEqual([
      0.45, 0, 0.45,
    ])
    expect(stamp(1.5, 0.5).r.wallow).toBeNull()
    expect(stamp(1.6, 0.5).r.wallow).not.toBeNull()
  })

  it('then rolls or digs, as likely, and keeps its head down to dig', () => {
    const pick = (random: number) => splash((p) => (p.r.t = 2.5), { random: () => random })
    expect([pick(0.49).r.wallow, pick(0.5).r.wallow]).toEqual(['roll', 'dig'])
    expect([pick(0.49).m.pose, pick(0.5).m.pose, pick(0.49).m.face]).toEqual(['roll', 'dig', null])
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.9)
    try {
      expect(pick(0.1).r.wallow).toBe('roll')
    } finally {
      spy.mockRestore()
    }
    const digging = splash((p) => {
      p.r.t = 3
      p.r.wallow = 'dig'
      setPose(p.m, 'dig')
    })
    const rolling = splash((p) => {
      p.r.t = 3
      p.r.wallow = 'roll'
      setPose(p.m, 'roll')
    })
    expect([digging.m.bowGoal, rolling.m.bowGoal]).toEqual([0.35, 0.1])
  })

  it('comes out when it is done, trotting back to where it set off from', () => {
    const p = splash(
      (q) => {
        q.r.t = 3
        q.r.wallow = 'roll'
        q.r.mudAgo = 50
        q.r.from.set(1, 0, 2)
      },
      { clamp: noEdge },
    )
    expect([p.r.routine, p.r.mudAgo, p.m.goal?.x, p.m.goal?.z, p.m.next]).toEqual([
      'none',
      0,
      1,
      2,
      'trot',
    ])
  })
})

describe('on its way to the garden', () => {
  it('stands up to walk, and squats once there', () => {
    const walk = (tweak: (p: Pup) => void) =>
      frame('toGarden', (p) => {
        p.r.target.copy(p.m.pos)
        tweak(p)
      }).p
    expect(walk(() => {}).r.routine).toBe('relieving')
    expect(walk((p) => setPose(p.m, 'sit', 99)).m.pose).toBe('stand')
    expect(walk((p) => (p.m.poseT = 5)).m.poseT).toBe(5)
    expect(walk((p) => p.r.target.set(3, 0, 3)).r.routine).toBe('toGarden')
  })
})

describe('squatting', () => {
  const squat = (tweak: (p: Pup) => void = () => {}, opts: { dt?: number } = {}) =>
    frame(
      'relieving',
      (p) => {
        p.r.relieved = true
        p.m.bowGoal = 0.7
        tweak(p)
      },
      { clamp: noEdge },
      opts,
    )

  it('leaves what it left a little behind it, outside the garden only', () => {
    const first = (inGarden: boolean) =>
      frame(
        'relieving',
        (p) => {
          p.m.heading = 1
          p.m.pos.set(2, 0, 3)
          p.r.inGarden = inGarden
          p.r.kind = 'poop'
        },
        { clamp: noEdge },
      ).ev
    const mess = first(false).mess!
    expect([mess.kind, mess.x, mess.z]).toEqual([
      'poop',
      expect.closeTo(2 - Math.sin(1) * 0.33, 5),
      expect.closeTo(3 - Math.cos(1) * 0.33, 5),
    ])
    expect(first(true).mess).toBeUndefined()
  })

  it('squats lower for a poop than a pee, hunched over', () => {
    const kind = (k: 'pee' | 'poop') => squat((p) => (p.r.kind = k)).p.m
    expect([kind('pee').sitGoal, kind('pee').bowGoal]).toEqual([0.5, 0])
    expect([kind('poop').sitGoal, kind('poop').bowGoal]).toEqual([0.75, 0.3])
  })

  it('takes three seconds, then walks a few steps on', () => {
    const at = (t: number) =>
      squat(
        (p) => {
          p.r.t = t
          p.m.sitGoal = 0.5
        },
        { dt: 0.5 },
      ).p
    const still = at(2.4)
    expect([still.r.routine, still.m.sitGoal]).toEqual(['relieving', 0.5])
    const done = at(2.5)
    expect([done.r.routine, done.m.sitGoal, done.m.bowGoal]).toEqual(['none', 0, 0])
    expect(done.m.goal).not.toBeNull()
  })

  it('walks off to the side that leaves what it did in view', () => {
    const facing = SPOTS.garden.facing
    const away = (turn: number) => {
      const { p } = squat(
        (q) => {
          q.r.t = 2.5
          q.m.heading = facing + turn
          q.m.pos.set(0.12, 0, -0.12)
        },
        { dt: 0.5 },
      )
      return [p.m.goal!.x, p.m.goal!.z]
    }
    const to = (heading: number) => [
      0.12 + Math.sin(heading) * 0.45,
      -0.12 + Math.cos(heading) * 0.45,
    ]
    expect(away(0)).toEqual(to(facing - 0.9).map((v) => expect.closeTo(v, 5)))
    expect(away(1)).toEqual(to(facing + 1 + 0.9).map((v) => expect.closeTo(v, 5)))
    expect(away(-1)).toEqual(to(facing - 1 - 0.9).map((v) => expect.closeTo(v, 5)))
  })

  it('stops short for a call or a trick', () => {
    const stops = (tweak: (p: Pup) => void) => {
      const { p } = squat((q) => {
        q.m.sitGoal = 0.5
        tweak(q)
      })
      return [p.r.routine, p.m.sitGoal, p.m.bowGoal]
    }
    expect(stops((p) => (p.m.goal = new THREE.Vector3(1, 0, 1)))).toEqual(['none', 0, 0])
    expect(stops((p) => setPose(p.m, 'sit', 99))).toEqual(['none', 0, 0])
  })
})

describe('on the scale', () => {
  const { scale } = SPOTS
  const toScale = (tweak: (p: Pup) => void = () => {}) =>
    frame('toScale', (p) => {
      p.m.pos.set(scale.center.x, 0, scale.center.z)
      p.m.heading = scale.facing - 1.2
      p.r.weigh = true
      tweak(p)
    })

  it('steps on it once there and side on, weighed then and no longer asked for', () => {
    const { p, ev } = toScale()
    expect([p.r.routine, p.r.weigh, ev.weighed]).toEqual(['onScale', false, true])
    const turning = toScale((q) => (q.m.heading = 0))
    expect([turning.p.r.routine, turning.p.r.weigh, turning.ev.weighed]).toEqual([
      'toScale',
      true,
      undefined,
    ])
    expect(toScale((q) => setPose(q.m, 'sit', 99)).p.m.pose).toBe('stand')
    expect(toScale((q) => (q.m.poseT = 5)).p.m.poseT).toBe(5)
  })

  const weigh = (tweak: (p: Pup) => void, opts: { dt?: number } = {}) =>
    frame('onScale', tweak, { clamp: noEdge }, opts).p

  it('is taken off it by a call or a trick', () => {
    const stops = (tweak: (p: Pup) => void) => {
      const p = weigh((q) => {
        q.m.face = 1
        tweak(q)
      })
      return [p.r.routine, p.m.face]
    }
    expect(stops((p) => (p.m.goal = new THREE.Vector3(1, 0, 1)))).toEqual(['none', null])
    expect(stops((p) => setPose(p.m, 'sit', 99))).toEqual(['none', null])
    expect(weigh(() => {}).r.routine).toBe('onScale')
  })

  it('stands there three seconds, then steps off ahead', () => {
    const off = (t: number) =>
      weigh(
        (p) => {
          p.r.t = t
          p.m.heading = 1
          p.m.pos.set(0.12, 0, -0.12)
        },
        { dt: 0.5 },
      )
    expect(off(2.4).r.routine).toBe('onScale')
    const done = off(2.5)
    expect(done.r.routine).toBe('none')
    expect(done.m.goal!.x).toBeCloseTo(0.12 + Math.sin(1) * 0.55)
    expect(done.m.goal!.z).toBeCloseTo(-0.12 + Math.cos(1) * 0.55)
  })
})

describe('held still for its coat', () => {
  it.each(['bathing', 'brushing'] as const)('%s: it stands, with nowhere to go', (routine) => {
    const { p } = frame(routine, (q) => {
      q.m.goal = new THREE.Vector3(1, 0, 1)
      q.m.face = 1
      q.m.sitGoal = q.m.bowGoal = 1
      setPose(q.m, 'sit', 99)
    })
    expect([p.m.goal, p.m.face, p.m.sitGoal, p.m.bowGoal, p.m.pose]).toEqual([
      null,
      null,
      0,
      0,
      'stand',
    ])
    expect(frame(routine, (q) => (q.m.poseT = 5)).p.m.poseT).toBe(5)
  })
})

describe('choosing what to do', () => {
  const choose = (
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number } = {},
  ) =>
    frame(
      'none',
      (p) => {
        p.r.touchedAgo = 50
        tweak(p)
      },
      { clamp: noEdge, ...more },
      opts,
    ).p
  const persona = (social: number) => ({ ...BREEDS.shiba.defaultPersona, social })
  const other = (routine: Routine, x = 1, z = 1, social = 0.5) =>
    Object.assign(standing(x, z, 0, routine), { persona: persona(social) })
  const sequence = (...values: number[]) => {
    let i = 0
    return () => values[Math.min(i++, values.length - 1)]!
  }

  describe('greeting', () => {
    const greeted = (tweak: (p: Pup) => void = () => {}, peer = other('greeting')) => {
      const p = choose(
        (q) => {
          q.r.sniffT = 5
          tweak(q)
        },
        { peer },
        { dt: 0.5 },
      )
      return [p.r.routine, p.r.sniffT]
    }
    it('stands to be greeted by the one coming up to it, if not just touched or called', () => {
      expect(greeted()).toEqual(['greeted', -1])
      expect(greeted((p) => (p.r.touchedAgo = 4.5))).toEqual(['greeted', -1])
      expect(greeted((p) => (p.r.touchedAgo = 4.4))[0]).toBe('none')
      expect(greeted((p) => (p.m.goal = new THREE.Vector3(1, 0, 1)))[0]).toBe('none')
      expect(greeted((p) => setPose(p.m, 'sit', 99))[0]).toBe('none')
    })

    // The spot head to head with the other, at (1, 1), from where the puppy stands
    const spotX = (p: Pup) =>
      1 + ((p.m.pos.x - 1) / Math.hypot(p.m.pos.x - 1, p.m.pos.z - 1)) * 1.15
    const spotZ = (p: Pup) =>
      1 + ((p.m.pos.z - 1) / Math.hypot(p.m.pos.x - 1, p.m.pos.z - 1)) * 1.15
    const goesUp = (
      tweak: (p: Pup) => void = () => {},
      random = 0.5,
      peer = other('none', 1, 1, 0.5),
    ) => {
      const p = choose(
        (q) => {
          q.r.greetDue = 10
          q.r.greetLead = true
          q.r.greetAgo = 59.5
          q.r.sniffT = 5
          q.r.target.set(spotX(q) + 0.03, 0, spotZ(q))
          tweak(q)
        },
        { peer, random: () => random, social: 0.5 },
        { dt: 0.5 },
      )
      return p
    }
    it('goes up to the other that is free, once a minute, as likely as it is sociable', () => {
      const up = goesUp()
      expect([up.r.routine, up.r.sniffT, up.r.greetDue]).toEqual(['greeting', -1, 0])
      expect([up.r.target.x, up.r.target.z]).toEqual(
        [spotX(up), spotZ(up)].map((v) => expect.closeTo(v, 5)),
      )
      expect(goesUp((p) => (p.r.greetAgo = 59.4)).r.routine).toBe('none')
      expect(goesUp((p) => (p.r.greetLead = false)).r.routine).toBe('none')
      expect(goesUp((p) => (p.r.greetDue = 0)).r.routine).toBe('none')
      expect(goesUp(() => {}, 0.64).r.routine).toBe('greeting')
      expect(goesUp(() => {}, 0.66).r.routine).toBe('none')
      const busy = goesUp(() => {}, 0.5, other('eating'))
      expect([busy.r.routine, busy.r.greetDue, busy.r.greetAgo]).toEqual(['none', 9.5, 60])
      expect(goesUp(() => {}, 0.5, Object.assign(other('none'), { free: false })).r.routine).toBe(
        'none',
      )
      expect(goesUp(() => {}, 0.3, other('none', 1, 1, 0)).r.routine).toBe('none')
      expect(goesUp(() => {}, 0.29, other('none', 1, 1, 0)).r.routine).toBe('greeting')
    })
  })

  describe('following the other', () => {
    const follows = (
      peerRoutine: Routine,
      tweak: (p: Pup) => void = () => {},
      more: Partial<RoutineCtx> = {},
      peerAt: [number, number] = [-1, -0.5],
    ) => {
      const p = choose(
        (q) => {
          q.r.mudAgo = 119.5
          q.r.toMudToo = true
          tweak(q)
        },
        {
          peer: standing(peerAt[0], peerAt[1], 0, peerRoutine),
          curious: 0.5,
          social: 0.8,
          random: () => 0.39,
          ...more,
        },
        { dt: 0.5 },
      )
      return p
    }
    it('goes after the other setting off for the mud, or the garden', () => {
      const mud = follows('toMud')
      expect([mud.r.routine, mud.r.toMudToo]).toEqual(['following', true])
      const garden = follows('toGarden', () => {}, {}, [-0.5, -0.2])
      expect([garden.r.routine, garden.r.toMudToo]).toEqual(['following', false])
      expect(follows('eating', () => {}, {}, [-0.5, -0.2]).r.routine).toBe('none')
      expect(follows('eating', () => {}, {}, [-0.5, -0.2]).r.toMudToo).toBe(true)
    })

    it('not for the mud straight after a roll of its own, and not unless curious and sociable', () => {
      expect(follows('toMud', (p) => (p.r.mudAgo = 119.4)).r.routine).toBe('none')
      expect(follows('toGarden', (p) => (p.r.mudAgo = 0), {}, [-0.5, -0.2]).r.routine).toBe(
        'following',
      )
      expect(follows('toMud', () => {}, { random: () => 0.41 }).r.routine).toBe('none')
      expect(follows('toMud', () => {}, { social: undefined, random: () => 0.24 }).r.routine).toBe(
        'following',
      )
      expect(follows('toMud', () => {}, { social: undefined, random: () => 0.26 }).r.routine).toBe(
        'none',
      )
      expect(follows('toMud', (p) => setPose(p.m, 'sit', 99)).r.routine).toBe('none')
    })

    it('not when it is no farther from there than the other', () => {
      expect(follows('toMud', () => {}, {}, [0.12, -0.12]).r.routine).toBe('none')
    })
  })

  describe('playing', () => {
    const near = (apart: number, routine: Routine) => other(routine, apart, 0)
    const answers = (
      tweak: (p: Pup) => void = () => {},
      random = 0.5,
      apart = 0.9,
      more: Partial<RoutineCtx> = {},
    ) => {
      const p = choose(
        (q) => {
          q.m.pos.set(0, 0, 0)
          q.r.playAgo = 89.5
          q.care = { ...q.care, energy: 0.5 }
          tweak(q)
        },
        { peer: near(apart, 'inviting'), random: () => random, energy: 0.6, social: 0.8, ...more },
        { dt: 0.5 },
      )
      return p
    }
    it('answers one asking it to play, by its energy and liking for company', () => {
      const yes = answers()
      expect([yes.r.routine, yes.r.playT, yes.r.answered]).toEqual(['sparring', 0.5, true])
      expect(answers(() => {}, 0.62).r.routine).toBe('sparring')
      expect(answers(() => {}, 0.65).r.routine).toBe('none')
      // With no energy to play, only the one chance in three
      expect(answers(() => {}, 0.3, 0.9, { energy: 0 }).r.routine).toBe('none')
      expect(answers(() => {}, 0.29, 0.9, { energy: 0 }).r.routine).toBe('sparring')
      const sitting = answers((p) => setPose(p.m, 'sit', 99))
      expect([sitting.r.routine, sitting.r.answered]).toEqual(['none', false])
    })
    it('says no when too close, too tired or just done playing, and answers once', () => {
      for (const no of [
        answers(() => {}, 0.5, 0.89),
        answers((p) => (p.care = { ...p.care, energy: 0.49 })),
        answers((p) => (p.r.playAgo = 80)),
      ]) {
        expect([no.r.routine, no.r.answered]).toEqual(['none', true])
      }
      const again = answers((p) => (p.r.answered = true))
      expect(again.r.routine).toBe('none')
    })

    const asks = (tweak: (p: Pup) => void = () => {}, random = 0.019, peer = near(0.9, 'none')) =>
      choose(
        (q) => {
          q.m.pos.set(0, 0, 0)
          q.r.playAgo = 89.5
          q.r.alone = 14.5
          q.care = { ...q.care, energy: 0.5 }
          q.r.playT = 5
          tweak(q)
        },
        { peer, random: () => random, energy: 1, social: 0.5 },
        { dt: 0.5 },
      )
    it('now and then asks the other to play, when left alone a while', () => {
      const bow = asks()
      expect([bow.r.routine, bow.r.playT]).toEqual(['inviting', 0])
      expect(asks(() => {}, 0.02).r.routine).toBe('none')
      expect(asks((p) => (p.r.alone = 14.4)).r.routine).toBe('none')
      expect(asks((p) => (p.r.playAgo = 80)).r.routine).toBe('none')
      expect(asks((p) => (p.care = { ...p.care, energy: 0.49 })).r.routine).toBe('none')
      expect(asks(() => {}, 0.019, near(0.89, 'none')).r.routine).toBe('none')
      expect(asks(() => {}, 0.019, near(0.9, 'eating')).r.routine).toBe('none')
    })
  })

  describe('a nap by day', () => {
    const naps = (tweak: (p: Pup) => void = () => {}, more: Partial<RoutineCtx> = {}) =>
      choose(
        (q) => {
          q.r.alone = 119.5
          q.r.begAgo = 0
          q.care = { ...q.care, hunger: 0.69, energy: 0.8 }
          tweak(q)
        },
        { cuddly: 0, energy: 0.5, random: () => 0.9, ...more },
        { dt: 0.5 },
      )
    it('falls after two minutes alone, when not hungry', () => {
      expect(naps().r.routine).toBe('settling')
      expect(naps((p) => (p.r.alone = 119.4)).r.routine).toBe('none')
      expect(naps((p) => (p.care = { ...p.care, hunger: 0.7 })).r.routine).toBe('none')
    })
    it('is in its bed if cuddly or tired, else where it stands', () => {
      const where = (cuddly: number, energy: number) => {
        const p = naps((q) => (q.care = { ...q.care, energy }), { cuddly })
        return [p.r.routine, p.r.nap]
      }
      expect(where(0.6, 0.8)).toEqual(['toBed', 'bed'])
      expect(where(0.59, 0.8)).toEqual(['settling', 'floor'])
      expect(where(0, 0.4)).toEqual(['settling', 'floor'])
      expect(where(0, 0.39)).toEqual(['toBed', 'bed'])
    })
    it('lies down on either side, as it happens', () => {
      expect([0.49, 0.5].map((random) => naps(() => {}, { random: () => random }).r.side)).toEqual([
        -1, 1,
      ])
    })
    it('settles by the other lying only when too near it', () => {
      const lie = (peer: Peer) => naps((p) => p.m.pos.set(0, 0, 0), { peer }).r.routine
      expect(lie(standing(3, 3, 0))).toBe('settling')
      expect(lie(Object.assign(standing(0, 0.7, 0), { pose: 'sleep' as const }))).toBe('settling')
      expect(lie(Object.assign(standing(0, 0.69, 0), { pose: 'sleep' as const }))).not.toBe(
        'settling',
      )
    })
  })

  describe('hungry', () => {
    const asks = (tweak: (p: Pup) => void = () => {}, more: Partial<RoutineCtx> = {}) => {
      const p = choose(
        (q) => {
          q.r.begAgo = 29.5
          q.care = { ...q.care, hunger: 0.7 }
          tweak(q)
        },
        more,
        { dt: 0.5 },
      )
      return [p.r.routine, p.r.beg]
    }
    it('goes to ask at its empty bowl, from hunger 0.7 and every thirty seconds', () => {
      expect(asks()).toEqual(['toBowl', true])
      expect(asks((p) => (p.care = { ...p.care, hunger: 0.69 }))[0]).toBe('none')
      expect(asks((p) => (p.r.begAgo = 29.4))[0]).toBe('none')
    })
    it('with no bowl to go to, carries on with what else it does', () => {
      const wanders = (more: Partial<RoutineCtx>) => {
        const p = choose(
          (q) => {
            q.r.mudAgo = 150
            q.r.idle = 50
            q.r.begAgo = 50
            q.care = { ...q.care, hunger: 0.8 }
            q.m.pos.set(0, 0, 0)
          },
          { spots: { ...SPOTS, bowls: [] }, curious: 1, random: () => 0, ...more },
        )
        return [p.r.target.x, p.r.target.z]
      }
      const mud = [SPOTS.mud.center.x, SPOTS.mud.center.z].map((v) => expect.closeTo(v, 5))
      expect(wanders({ bowl: 1 })).toEqual(mud)
    })
  })

  describe('wandering into the mud', () => {
    const wanders = (
      tweak: (p: Pup) => void = () => {},
      more: Partial<RoutineCtx> = {},
      dt = 0.5,
    ) =>
      choose(
        (q) => {
          q.r.mudAgo = 119.5
          q.r.idle = 19.5
          tweak(q)
        },
        { curious: 0.5, random: () => 0.008, ...more },
        { dt },
      ).r.routine
    it('now and then, by day, left alone and not just after a roll', () => {
      expect(wanders()).toBe('toMud')
      expect(wanders((p) => (p.r.mudAgo = 119.4))).toBe('none')
      expect(wanders((p) => (p.r.idle = 19.4))).toBe('none')
      expect(wanders(() => {}, { random: () => 0.009 })).toBe('none')
      expect(wanders(() => {}, { curious: 1, random: () => 1 / 30 }, 1)).toBe('none')
      expect(wanders(() => {}, { curious: 1, random: () => 0.0333 }, 1)).toBe('toMud')
    })
    it('not while the other is on its way there or in it', () => {
      const room = (peer: Peer) => wanders(() => {}, { peer })
      expect(room(standing(2, 2, 0, 'toMud'))).toBe('none')
      expect(room(standing(2, 2, 0, 'splashing'))).toBe('none')
      const inIt = standing(SPOTS.mud.center.x, SPOTS.mud.center.z, 0, 'none')
      expect(room(inIt)).toBe('none')
      expect(room(standing(2, 2, 0, 'none'))).toBe('toMud')
    })
  })

  describe('going to bed at night', () => {
    const night = (tweak: (p: Pup) => void) => {
      const p = frame(
        'none',
        (q) => {
          q.r.idle = 89.5
          q.r.touchedAgo = 50
          tweak(q)
        },
        { clamp: noEdge },
        { now: at(23), dt: 0.5 },
      ).p
      return [p.r.routine, p.r.tired]
    }
    it('after a minute and a half untouched, tired if it has little energy', () => {
      expect(night(() => {})).toEqual(['toBed', false])
      expect(night((p) => (p.r.idle = 89.4))[0]).toBe('none')
      const energy = (e: number) => night((p) => (p.care = { ...p.care, energy: e }))[1]
      expect([energy(0.19), energy(0.2), energy(0.5)]).toEqual([true, false, false])
    })
  })

  describe('relieving itself', () => {
    const goes = (tweak: (p: Pup) => void = () => {}, ...random: number[]) => {
      const p = choose(
        (q) => {
          q.care = { ...q.care, bladder: 1 }
          tweak(q)
        },
        { random: sequence(...random) },
      )
      return [p.r.routine, p.r.kind]
    }
    it('squats where it is, unless the garden comes up in three of ten', () => {
      expect(goes(() => {}, 0.3, 0.5)[0]).toBe('relieving')
      expect(goes(() => {}, 0.29, 0.5)[0]).toBe('toGarden')
    })
    it('poops oftener in the half hour after a meal', () => {
      expect(goes((p) => (p.r.fedAgo = 1799.5), 0.5, 0.5)[1]).toBe('poop')
      expect(goes((p) => (p.r.fedAgo = 1800), 0.5, 0.5)[1]).toBe('pee')
      const exactlyHalfAnHour = choose(
        (q) => {
          q.care = { ...q.care, bladder: 1 }
          q.r.fedAgo = 1800
        },
        { random: sequence(0.5, 0.5) },
        { dt: 0 },
      )
      expect(exactlyHalfAnHour.r.kind).toBe('pee')
    })
  })
})

describe('being held, weighed, or just left', () => {
  it('holding still ends a pending weighing, and stops what it was doing', () => {
    const r = createRoutineState()
    r.routine = 'eating'
    r.weigh = true
    r.idle = r.alone = 50
    const m = createMotionState()
    m.goal = new THREE.Vector3(1, 0, 1)
    m.face = 1
    m.sitGoal = m.bowGoal = 1
    holdStill(r, m, 'bathing')
    expect([r.routine, r.held, r.weigh, r.idle, r.alone]).toEqual([
      'bathing',
      'bathing',
      false,
      0,
      0,
    ])
    expect([m.goal, m.face, m.sitGoal, m.bowGoal]).toEqual([null, null, 0, 0])
  })

  it('holding still wakes a sleeper with a stretch, and waits for a stretch to finish', () => {
    const r = createRoutineState()
    const m = createMotionState()
    r.routine = 'sleeping'
    holdStill(r, m, 'brushing')
    expect(r.routine).toBe('stretch')
    m.goal = new THREE.Vector3(1, 0, 1)
    holdStill(r, m, 'brushing')
    expect([r.routine, m.goal]).toEqual(['stretch', expect.anything()])
  })

  it('letting go frees one held, and leaves a different routine as it is', () => {
    for (const [routine, after] of [
      ['bathing', 'none'],
      ['brushing', 'none'],
      ['eating', 'eating'],
    ] as const) {
      const r = createRoutineState()
      r.routine = routine
      r.held = 'bathing'
      r.idle = r.alone = 50
      letGo(r)
      expect([r.routine, r.held, r.idle, r.alone]).toEqual([after, null, 0, 0])
    }
  })

  it.each([
    ['held', (r: RoutineState) => (r.held = 'bathing')],
    ['eating', (r: RoutineState) => (r.routine = 'eating')],
    ['on the scale', (r: RoutineState) => (r.routine = 'onScale')],
    ['in the mud', (r: RoutineState) => (r.routine = 'splashing')],
    ['settling', (r: RoutineState) => (r.routine = 'settling')],
    [
      'asleep on the floor',
      (r: RoutineState) => Object.assign(r, { routine: 'sleeping', nap: 'floor' }),
    ],
    ['being greeted', (r: RoutineState) => (r.routine = 'greeted')],
    [
      'turning in at its bowl',
      (r: RoutineState) => Object.assign(r, { routine: 'toBowl', there: true }),
    ],
    ['making way', (r: RoutineState) => (r.waitT = 1)],
  ])('nobody shoves one %s', (_name, set) => {
    const r = createRoutineState()
    set(r)
    expect(staysPut(r)).toBe(true)
  })

  it.each([
    ['walking', (r: RoutineState) => (r.routine = 'toBowl')],
    [
      'asleep in its bed',
      (r: RoutineState) => Object.assign(r, { routine: 'sleeping', nap: 'bed' }),
    ],
    ['asleep at night', (r: RoutineState) => (r.routine = 'sleeping')],
    [
      'at the place it follows to',
      (r: RoutineState) => Object.assign(r, { routine: 'following', there: true }),
    ],
    [
      'on its way to its bed, to nap on the floor',
      (r: RoutineState) => Object.assign(r, { routine: 'toBed', nap: 'floor' }),
    ],
    ['free', () => {}],
  ])('one %s is pushed about as ever', (_name, set) => {
    const r = createRoutineState()
    set(r)
    expect(staysPut(r)).toBe(false)
  })
})

describe('making way for a while', () => {
  const aside = (tweak: (p: Pup) => void, dt = 0.5) =>
    frame(
      'none',
      (p) => {
        p.m.pos.set(0, 0, 0)
        p.r.asideT = 1
        tweak(p)
      },
      { clamp: noEdge },
      { dt },
    ).p

  it('walks to its place off to the side, once, for as long as it was told to', () => {
    const p = aside((q) => q.r.aside.set(1, 0, 2))
    expect([p.r.asideT, p.m.goal?.x, p.m.goal?.z]).toEqual([0.5, 1, 2])
    const going = aside((q) => {
      q.r.aside.set(1, 0, 2)
      q.m.goal = new THREE.Vector3(5, 0, 5)
    })
    expect(going.m.goal!.x).toBe(5)
  })

  it('is done once within 6 cm of it', () => {
    const at = (x: number, z: number) =>
      aside((q) => {
        q.m.pos.set(0.5, 0, 0.5)
        q.r.aside.set(0.5 + x, 0, 0.5 + z)
      })
    expect([at(0.04, 0.04).r.asideT, at(0.07, 0).r.asideT]).toEqual([0, 0.5])
    expect(aside((q) => q.r.aside.set(0.06, 0, 0)).r.asideT).toBe(0)
    expect(
      aside((q) => {
        q.m.pos.set(0, 0, 0.5)
        q.r.aside.set(0.5, 0, 0)
      }).m.goal,
    ).not.toBeNull()
    expect(
      aside((q) => {
        q.m.pos.set(0.5, 0, 0)
        q.r.aside.set(0, 0, 0.5)
      }).m.goal,
    ).not.toBeNull()
  })
})

/** Walkers heading for places, stuck and getting no nearer, and a frame of `giveWay` for them. */
const walkers = (...specs: [[number, number], [number, number]][]) =>
  specs.map(([from, to]) => {
    const p = pup(from[0], from[1])
    p.r.routine = 'toBowl'
    p.r.target.set(to[0], 0, to[1])
    p.r.via.copy(p.r.target)
    p.r.stuckT = STUCK
    p.r.around.side = 1
    return p
  })
const give = (
  pups: Pup[],
  {
    free,
    clamp = noEdge,
    spots,
  }: { free?: boolean[]; clamp?: (x: number, z: number) => [number, number]; spots?: Spots } = {},
) => {
  const ms = pups.map((p) => p.m)
  const bodies = ms.map((m) => bodyOf(m.pos, m.heading, m.pose, SHAPE, createBody()))
  giveWay(
    pups.map((p) => p.r),
    ms,
    bodies,
    free ?? pups.map(() => false),
    clamp,
    spots,
  )
}

describe('making way for each other', () => {
  const goal = (p: Pup) => (p.m.goal ? [p.m.goal.x, p.m.goal.z] : null)

  it('the one further from its place steps aside, waits, and goes the other way round after twice', () => {
    const [a, b] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    give([a!, b!])
    expect([a!.r.waitT, a!.r.yieldTo, goal(a!), a!.r.yields, a!.r.around.side]).toEqual([
      4,
      b!.r,
      [-1, 0.6],
      1,
      1,
    ])
    expect([b!.r.waitT, b!.r.stuckT, b!.r.nearest, a!.r.backedOff]).toEqual([0, 0, Infinity, 0])
    a!.r.waitT = 0
    a!.r.stuckT = STUCK
    b!.r.stuckT = STUCK
    give([a!, b!])
    expect([a!.r.yields, a!.r.around.side]).toEqual([0, -1])
  })

  it('of two as far, the first steps aside', () => {
    const [a, b] = walkers(
      [
        [0, 0],
        [0.5, 0],
      ],
      [
        [0.25, 0],
        [-0.25, 0],
      ],
    )
    give([a!, b!])
    expect([a!.r.waitT, b!.r.waitT]).toEqual([4, 0])
  })

  it('backs off along the other’s way when there is no room to step aside', () => {
    const [a, b] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    give([a!, b!], { clamp: () => [-1, 0] })
    expect([a!.r.waitT, a!.r.backedOff, a!.m.goal]).toEqual([4, 1, null])
  })

  it('does not act before STUCK seconds, nor for one standing or already waiting', () => {
    const waits = (tweak: (p: Pup) => void, both = true) => {
      const [a, b] = walkers(
        [
          [-1, 0],
          [1, 0],
        ],
        [
          [-0.7, 0],
          [-0.4, 0],
        ],
      )
      tweak(a!)
      if (both) tweak(b!)
      give([a!, b!])
      return [a!.r.waitT, b!.r.waitT]
    }
    expect(waits((p) => (p.r.stuckT = STUCK - 0.01))).toEqual([0, 0])
    expect(waits((p) => (p.r.routine = 'eating'))).toEqual([0, 0])
    expect(waits((p) => (p.r.waitT = 1))).toEqual([1, 1])
    expect(waits((p) => (p.r.routine = 'eating'), false)).toEqual([0, 0])
  })

  it('makes way again for one that waits on it in its way, which is told it is no nearer', () => {
    const [a, b] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    b!.r.waitT = 2
    give([a!, b!])
    expect([a!.r.waitT, a!.r.stuckT, a!.r.nearest, b!.r.backedOff]).toEqual([0, 0, Infinity, 0])
    expect(b!.m.goal).not.toBeNull()
    const [c, d] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    d!.r.waitT = 2
    give([c!, d!], { clamp: () => [-0.7, 0] })
    expect(d!.r.backedOff).toBe(1)
  })

  it('walks round the one that moved aside while it does, and drops it when it is gone', () => {
    const [a, b] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    a!.r.blockedBy = b!.m
    a!.r.blockT = 2
    a!.r.stuckT = 0
    give([a!, b!])
    const body = bodyOf(b!.m.pos, b!.m.heading, b!.m.pose, SHAPE, createBody())
    expect(a!.r.blocker[0]).toEqual({ x: body.chest.x, z: body.chest.z, r: reachOf(body) })
    const [c, d] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    c!.r.blockedBy = createMotionState()
    c!.r.blockT = 2
    c!.r.stuckT = 0
    give([c!, d!])
    expect(c!.r.blockT).toBe(0)
    const [e, f] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.4, 0],
      ],
    )
    f!.r.blockedBy = e!.m
    f!.r.blockT = 2
    f!.r.stuckT = 0
    e!.r.stuckT = 0
    give([e!, f!])
    expect([f!.r.blockT, f!.r.blocker[0].x]).toEqual([2, e!.m.pos.x])
    expect(e!.r.blocker[0]).toEqual({ x: 0, z: 0, r: 0 })
  })
})

describe('one standing in the way', () => {
  const standingBy = (at: [number, number]) => {
    const [a, b] = walkers(
      [
        [0, 0],
        [3, 0],
      ],
      [at, at],
    )
    b!.r.routine = 'none'
    b!.r.stuckT = 0
    return [a!, b!] as const
  }
  const goal = (p: Pup) => (p.m.goal ? [p.m.goal.x, p.m.goal.z] : null)

  it('is asked to step aside from where the ball is, and the walker walks round it meanwhile', () => {
    const [a, b] = standingBy([1.5, 0])
    give([a, b], { free: [false, true] })
    expect(goal(b)).toEqual([expect.closeTo(0.9, 5), expect.closeTo(0, 5)])
    expect([a.r.asked, a.r.blockedBy, a.r.blockT, a.r.stuckT, a.r.waitT]).toEqual([1, b.m, 4, 0, 0])
    expect([b.r.aside.x, b.r.aside.z, b.r.asideT]).toEqual([b.m.goal!.x, b.m.goal!.z, 3])
  })

  it('is pushed off away from the walker when it is pressed against it, not in its way', () => {
    const [a, b] = standingBy([0, 0.6])
    give([a, b], { free: [false, true] })
    expect(goal(b)).toEqual([expect.closeTo(0, 5), expect.closeTo(1.2, 5)])
    expect([a.r.asked, a.r.blockedBy]).toEqual([1, b.m])
    const [c, d] = standingBy([0, 3])
    give([c, d], { free: [false, true] })
    expect([c.r.blockedBy, c.r.asked, d.m.goal]).toEqual([null, 0, null])
  })

  it('leaves alone one that cannot step aside, one not free, and a walker not yet stuck', () => {
    const [a, b] = standingBy([1.5, 0])
    give([a, b], { free: [false, false] })
    expect([a.r.blockedBy, b.m.goal]).toEqual([null, null])
    const [c, d] = standingBy([1.5, 0])
    c.r.stuckT = STUCK - 0.01
    give([c, d], { free: [false, true] })
    expect([c.r.blockedBy, d.m.goal]).toEqual([null, null])
    const [e, f] = standingBy([1.5, 0])
    e.r.waitT = 1
    give([e, f], { free: [false, true] })
    expect([e.r.blockedBy, f.m.goal]).toEqual([null, null])
  })

  it('asked again for nothing, the walker backs straight off and waits a moment', () => {
    const [a, b] = standingBy([1.5, 0])
    give([a, b], { free: [false, true] })
    a.r.stuckT = STUCK
    a.r.nearest = 1
    give([a, b], { free: [false, true] })
    expect([a.r.asked, a.r.nearest, a.r.backedOff, a.r.waitT, a.r.yieldTo]).toEqual([
      0,
      Infinity,
      1,
      2,
      null,
    ])
    expect(goal(a)).toEqual([expect.closeTo(-0.6, 5), expect.closeTo(0, 5)])
    expect([b.r.aside.x, b.r.aside.z]).toEqual([expect.closeTo(1.5, 5), expect.closeTo(0.6, 5)])
  })

  it('goes back to where it stood, when the other has nowhere to step off to', () => {
    const [a, b] = standingBy([1.5, 0])
    const pinned = (x: number, z: number): [number, number] =>
      x === 0 || z === 0 ? [x, z] : [1.5, 0]
    give([a, b], { free: [false, true], clamp: pinned })
    a.r.stuckT = STUCK
    give([a, b], { free: [false, true], clamp: () => [1.5, 0] })
    expect([b.r.aside.x, b.r.aside.z]).toEqual([a.m.pos.x, a.m.pos.z])
  })
})

describe('a frame of the routine', () => {
  const one = (
    routine: Routine,
    tweak: (p: Pup) => void = () => {},
    more: Partial<RoutineCtx> = {},
    opts: { dt?: number; now?: number } = {},
  ) =>
    frame(
      routine,
      (p) => {
        p.r.touchedAgo = 50
        tweak(p)
      },
      { clamp: noEdge, ...more },
      { dt: 0.5, ...opts },
    )

  it('keeps the answer to an ask to play only while the other still asks', () => {
    const answered = (peer?: Peer) =>
      one('eating', (p) => (p.r.answered = true), { peer }).p.r.answered
    expect([
      answered(),
      answered(standing(1, 1, 0, 'none')),
      answered(standing(1, 1, 0, 'inviting')),
    ]).toEqual([false, false, true])
  })

  it('goes back to its place if pushed more than 6 cm off it while turning in there', () => {
    const pushed = (off: number) =>
      one(
        'sleeping',
        (p) => {
          p.m.pose = 'sleep'
          p.r.nap = null
          p.r.there = true
          p.r.turnLeft = 3
          p.m.face = 1
          p.m.pos.set(0, 0, 0)
          p.r.target.set(off, 0, 0)
        },
        {},
        { now: at(23) },
      ).p
    const back = pushed(0.07)
    expect([back.r.there, back.r.turnLeft, back.m.face]).toEqual([false, null, null])
    const stays = pushed(0.06)
    expect([stays.r.there, stays.r.turnLeft, stays.m.face]).toEqual([true, 3, 1])
  })

  it('counts what it does for the care, and writes it up every ten seconds', () => {
    const counts = (counter: 'awake' | 'sulking' | 'passing' | 'moving', before: number) => {
      const { p } = one('bathing', (q) => {
        q.r[counter] = before
        if (counter === 'sulking')
          q.care = addMess(q.care, { kind: 'pee', x: 0, z: 0, createdAt: 0 })
        if (counter === 'moving') q.m.speed = 0.1
      })
      return p.r[counter]
    }
    for (const counter of ['awake', 'sulking', 'passing', 'moving'] as const) {
      expect([counts(counter, 9.4), counts(counter, 9.5)]).toEqual([9.9, 0])
    }
  })

  it('writes up nothing while there is nothing counted, and tires only moving faster than 0.05', () => {
    const quiet = one('bathing')
    expect(quiet.ev.care).toBe(quiet.p.care)
    const slow = one('bathing', (p) => (p.m.speed = 0.05))
    expect(slow.ev.care).toBe(slow.p.care)
    expect(slow.p.r.moving).toBe(0)
    const fast = one('bathing', (p) => (p.m.speed = 0.06))
    expect(fast.ev.care).not.toBe(fast.p.care)
    expect(fast.p.r.moving).toBe(0.5)
  })

  it('counts a meal once it is over, however it ended', () => {
    const fed = (routine: Routine, eaten: number) =>
      one(
        routine,
        (p) => {
          p.r.eaten = eaten
          p.r.fedAgo = 100
        },
        { bowl: 1 },
      ).p.r
    expect([fed('none', 0.5).eaten, fed('none', 0.5).fedAgo]).toEqual([0, 0])
    expect([fed('eating', 0.5).eaten, fed('eating', 0.5).fedAgo]).toEqual([0.625, 100.5])
    expect([fed('none', 0).eaten, fed('none', 0).fedAgo]).toEqual([0, 100.5])
  })

  it('remembers what the other was doing, as nothing when it is gone', () => {
    expect(one('eating', () => {}, { peer: standing(1, 1, 0, 'toMud') }).p.r.peerWas).toBe('toMud')
    expect(one('eating').p.r.peerWas).toBe('none')
  })

  describe('with the ball', () => {
    const ball = (routine: Routine, tweak: (p: Pup) => void = () => {}) =>
      one(
        routine,
        (p) => {
          p.m.face = 1
          p.m.bowGoal = 0.7
          p.r.weigh = true
          tweak(p)
        },
        { busy: true, bowl: 1 },
      ).p

    it('drops everything it was doing, and a weighing it was asked for', () => {
      const p = ball('toBowl', (q) => (q.r.t = 5))
      expect([p.r.routine, p.r.weigh, p.r.idle, p.r.alone]).toEqual(['none', false, 0, 0])
      expect(ball('none', (q) => (q.r.t = 5)).r.t).toBe(5.5)
    })

    it('but a very hungry puppy at its meal, or one held for its coat, goes on', () => {
      const hungry = (q: Pup) => (q.care = { ...q.care, hunger: 0.7 })
      expect(ball('eating', hungry).r.routine).toBe('eating')
      expect(ball('eating').r.routine).toBe('none')
      expect(ball('bathing', (q) => (q.r.held = 'bathing')).r.routine).toBe('bathing')
    })

    it('gets up from a nap at once, and only from a nap', () => {
      const pose = (nap: 'floor' | null, start: 'sit' | 'stand') =>
        ball('settling', (q) => {
          q.r.nap = nap
          if (start === 'sit') setPose(q.m, 'sit', 99)
          q.m.poseT = 5
        }).m
      expect(pose('floor', 'sit').pose).toBe('stand')
      expect(pose(null, 'sit').pose).toBe('sit')
      expect(pose('floor', 'stand').poseT).toBe(5)
    })

    it('stops turning to the other or the puddle, but not elsewhere', () => {
      const face = (routine: Routine) => ball(routine).m.face
      expect(
        ['inviting', 'sparring', 'following', 'splashing', 'toMud'].map((r) => face(r as Routine)),
      ).toEqual([null, null, null, null, null])
      expect(['greeting', 'toBowl', 'eating'].map((r) => face(r as Routine))).toEqual([1, 1, 1])
    })

    it('gets up from rolling, but not from sitting, and straightens from the squat', () => {
      const rolling = ball('splashing', (q) => {
        setPose(q.m, 'roll')
        q.r.wallow = 'roll'
      })
      expect(rolling.m.pose).toBe('stand')
      const other = ball('splashing', (q) => setPose(q.m, 'sit', 99))
      expect(other.m.pose).toBe('sit')
      const squat = ball('relieving', (q) => (q.m.sitGoal = 0.5))
      expect([squat.m.sitGoal, squat.m.bowGoal]).toEqual([0, 0])
      expect([ball('eating').m.bowGoal, ball('eating').m.sitGoal]).toEqual([0.7, 0])
    })
  })

  describe('making way', () => {
    const aside = (routine: Routine, more: Partial<RoutineCtx> = {}) =>
      one(
        routine,
        (p) => {
          p.r.asideT = 1
          p.r.aside.set(2, 0, 2)
        },
        more,
      ).p
    it('goes where it was asked to while free and doing nothing, and gives it up otherwise', () => {
      expect(aside('none').r.asideT).toBe(0.5)
      expect(aside('none').m.goal).not.toBeNull()
      expect(aside('none', { busy: true }).r.asideT).toBe(0)
      expect(aside('bathing').r.asideT).toBe(0)
    })
  })
})

describe('being weighed', () => {
  it('stops what it was doing, stretching first if asleep, and counts as weighing from then', () => {
    const asked = (routine: Routine) => {
      const r = createRoutineState()
      const m = createMotionState()
      r.routine = routine
      r.idle = r.alone = 50
      m.goal = new THREE.Vector3(1, 0, 1)
      goWeigh(r, m)
      return [r.routine, r.weigh, r.idle, m.goal]
    }
    expect(asked('eating')).toEqual(['toScale', true, 0, null])
    expect(asked('sleeping')[0]).toBe('stretch')
    const stretching = asked('stretch')
    expect([stretching[0], stretching[3]]).toEqual(['stretch', expect.anything()])
  })

  it.each([
    ['toScale', false, true],
    ['onScale', false, true],
    ['stretch', true, true],
    ['stretch', false, false],
    ['none', true, false],
  ] as const)('%s, asked: %s, is weighing: %s', (routine, weigh, weighed) => {
    const r = createRoutineState()
    r.routine = routine
    r.weigh = weigh
    expect(weighing(r)).toBe(weighed)
  })
})

describe('setting off for the mud', () => {
  it('remembers where it came from, to go back to', () => {
    const r = createRoutineState()
    const m = createMotionState()
    m.pos.set(0.3, 0, -0.4)
    goToMud(r, m, SPOTS, noEdge)
    expect([r.routine, r.from.x, r.from.z]).toEqual(['toMud', 0.3, -0.4])
  })
})

/** Furniture all over the room, so there is nowhere clear to step aside to. */
const hugeBed = { ...SPOTS.beds[0]!, center: new THREE.Vector3(0, 0, 0), radius: 50, depth: 50 }
const packedRoom: Spots = { ...SPOTS, beds: [hugeBed], bowls: [], scale: hugeBed }

describe('backing off', () => {
  /** Two walkers touching, each as [x, z, toX, toZ]; the first is further from its place. */
  const two = (a: number[], b: number[]) =>
    walkers(
      [
        [a[0]!, a[1]!],
        [a[2]!, a[3]!],
      ],
      [
        [b[0]!, b[1]!],
        [b[2]!, b[3]!],
      ],
    ) as [Pup, Pup]
  const goal = (p: Pup) => (p.m.goal ? [p.m.goal.x, p.m.goal.z] : null)
  const packed = packedRoom

  it('backs along the other’s way when no spot is clear of the furniture to step aside to', () => {
    const [a, b] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([a, b], { spots: packed })
    expect([a.r.waitT, a.r.backedOff]).toEqual([4, 1])
    expect(goal(a)).toEqual([expect.closeTo(-0.4, 5), expect.closeTo(0, 5)])
  })

  it('backs away from the other when it is already at its place', () => {
    const [a, b] = two([-1, 0, 1, 0], [-0.7, 0, -0.7, 0])
    give([a, b], { spots: packed })
    expect(goal(a)).toEqual([expect.closeTo(-1.6, 5), expect.closeTo(0, 5)])
  })

  it('stands still when it is on top of the other, and when there is no room at all', () => {
    const [a, b] = two([-0.7, 0, 1, 0], [-0.7, 0, -0.7, 0])
    give([a, b], { spots: packed })
    expect([a.r.backedOff, goal(a)]).toEqual([1, null])
    const [c, d] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([c, d], { spots: packed, clamp: () => [-1, 0] })
    expect([c.r.backedOff, goal(c)]).toEqual([1, null])
    const [e, f] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([e, f], { spots: packed, clamp: (x, z) => [x, Math.max(z, -0.15)] })
    expect(goal(e)).not.toBeNull()
  })

  it('turns off along the edge when the way straight back is shut', () => {
    const [a, b] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([a, b], { spots: packed, clamp: (x, z) => [Math.min(x, -0.9), z] })
    expect(goal(a)).toEqual([expect.closeTo(-1, 3), expect.closeTo(0.6, 3)])
    const [c, d] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([c, d], {
      spots: packed,
      clamp: (x, z) => [Math.min(x, -0.9), Math.max(-0.3, Math.min(z, 0.3))],
    })
    expect(goal(c)).toEqual([expect.closeTo(-0.9, 3), expect.closeTo(0.3, 3)])
  })
})

describe('making way, more', () => {
  const two = (a: number[], b: number[]) =>
    walkers(
      [
        [a[0]!, a[1]!],
        [a[2]!, a[3]!],
      ],
      [
        [b[0]!, b[1]!],
        [b[2]!, b[3]!],
      ],
    ) as [Pup, Pup]
  const standingBy = (at: [number, number]) => {
    const [a, b] = two([0, 0, 3, 0], [...at, ...at])
    b.r.routine = 'none'
    b.r.stuckT = 0
    return [a, b] as const
  }

  it('of two stuck, the further from its place steps aside, whichever it is', () => {
    const [a, b] = two([-0.7, 0, -0.4, 0], [-1, 0, 1, 0])
    give([a, b])
    expect([a.r.waitT, b.r.waitT]).toEqual([0, 4])
  })

  it('having stepped aside, it does not also push another about', () => {
    const [a, b] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    give([a, b], { free: [false, true] })
    expect([a.r.waitT, a.r.blockedBy, b.r.asideT]).toEqual([4, null, 0])
    const [c, d] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    d.r.waitT = 2
    give([c, d], { free: [false, true] })
    expect([c.r.blockedBy, d.r.asideT]).toEqual([null, 0])
  })

  it('no longer walks round one it has stopped asking, whatever it was told before', () => {
    const [a, b] = two([-1, 0, 1, 0], [-0.7, 0, -0.4, 0])
    a.r.blockedBy = b.m
    a.r.blockT = 0
    a.r.stuckT = 0
    give([a, b])
    expect(a.r.blocker[0]).toEqual({ x: 0, z: 0, r: 0 })
  })

  it('asks the one at index 0 too', () => {
    const [a, b] = standingBy([1.5, 0])
    give([b, a], { free: [true, false] })
    expect([a.r.blockedBy, b.m.goal]).toEqual([b.m, expect.anything()])
    expect(b.r.blockedBy).toBeNull()
  })

  it('pressed against a free one not in its way, it asks that one off, not itself', () => {
    const [a, b] = standingBy([0, 0.6])
    give([a, b], { free: [true, true] })
    expect([a.r.blockedBy, a.m.goal]).toEqual([b.m, null])
    const [c, d] = standingBy([0, 0.6])
    give([c, d], { free: [false, false] })
    expect([c.r.blockedBy, d.m.goal]).toEqual([null, null])
  })

  it('backs off at once when the other cannot get away, asks first when it just can', () => {
    const [a, b] = standingBy([1, 0])
    give([a, b], { free: [false, true], clamp: () => [1, 0] })
    expect([a.r.asked, a.r.backedOff, a.r.waitT]).toEqual([0, 1, 2])
    const [c, d] = standingBy([1, 0])
    give([c, d], { free: [false, true], clamp: (x, z) => (x < 0.5 ? [0.6, 0] : [x, z]) })
    expect([c.r.asked, c.r.backedOff, c.r.waitT]).toEqual([1, 0, 0])
  })
})

describe('backing off, turning its head the way that clears the other', () => {
  const backs = (
    heading: number,
    clamp: (x: number, z: number) => [number, number],
    other: [number, number] = [1.5, 0],
    from: [number, number] = [0, 0],
  ) => {
    const [a, b] = walkers([from, other], [other, other]) as [Pup, Pup]
    b.r.routine = 'none'
    b.r.stuckT = 0
    a.r.asked = 1
    a.m.heading = heading
    give([a, b], { free: [false, true], clamp })
    return [a.m.goal!.x, a.m.goal!.z].map((v) => Math.round(v * 1000) / 1000 + 0)
  }
  const wall = (x: number, z: number): [number, number] => [Math.max(x, -0.3), z]

  it('goes straight back unless that swings its head into the other', () => {
    expect(backs(0, noEdge)).toEqual([-0.6, 0])
    expect(backs(1, noEdge)).toEqual([-0.6, 0])
    expect(backs(1.57, noEdge)).toEqual([-0.424, -0.424])
    expect(backs(2.2, noEdge, [0.9, -0.9])).toEqual([-0.6, 0])
    expect(backs(1.57, noEdge, [1.7, 0.3], [0.2, 0.3])).toEqual([-0.224, -0.124])
    expect(backs(-1.57, noEdge, [-1.2, -0.3])).toEqual([0.514, -0.309])
  })

  it('turns off along the wall, to the side that swings its head clear', () => {
    expect(backs(0, wall)).toEqual([0, -0.6])
    expect(backs(0.5, wall)).toEqual([0, 0.6])
  })

  it('off in both directions at once, off the other way the other is walking', () => {
    const [a, b] = walkers(
      [
        [-1, 0.4],
        [1, 0],
      ],
      [
        [-0.7, 0.1],
        [-0.4, -0.2],
      ],
    ) as [Pup, Pup]
    give([a, b], { spots: packedRoom })
    expect([a.m.goal!.x, a.m.goal!.z].map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([
      -0.576, -0.024,
    ])
    const [c, d] = walkers(
      [
        [-1, 0.4],
        [1, 0],
      ],
      [
        [-0.7, 0.1],
        [-0.7, 0.1],
      ],
    ) as [Pup, Pup]
    give([c, d], { spots: packedRoom })
    expect([c.m.goal!.x, c.m.goal!.z].map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([
      -1.424, 0.824,
    ])
    const [e, f] = walkers(
      [
        [-1, 0.4],
        [1, 0],
      ],
      [
        [-0.7, 0.1],
        [-0.4, -0.2],
      ],
    ) as [Pup, Pup]
    give([e, f], { spots: packedRoom, clamp: (x, z) => [Math.min(x, -0.9), z] })
    expect([e.m.goal!.x, e.m.goal!.z].map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([
      -1, -0.2,
    ])
  })

  it('does not back off at all from a distance of a hair’s breadth', () => {
    const [a, b] = walkers(
      [
        [-0.7 + 1e-6, 0],
        [1, 0],
      ],
      [
        [-0.7, 0],
        [-0.7, 0],
      ],
    ) as [Pup, Pup]
    give([a, b], { spots: packedRoom })
    expect(a.m.goal).not.toBeNull()
  })
})

describe('stepping aside for the other, to where there is room', () => {
  const aside = (
    bFrom: [number, number],
    bTo: [number, number],
    via: [number, number],
    options: Parameters<typeof give>[1] = {},
  ) => {
    const [a, b] = walkers(
      [
        [-1, 0],
        [1, 0],
      ],
      [bFrom, bTo],
    ) as [Pup, Pup]
    b.r.via.set(via[0], 0, via[1])
    give([a, b], options)
    return [a.m.goal!.x, a.m.goal!.z, a.r.backedOff].map((v) => Math.round(v * 1e4) / 1e4)
  }
  const bar = (x: number, z: number, r = 0.1) => ({
    ...SPOTS.beds[0]!,
    center: new THREE.Vector3(x, 0, z),
    radius: r,
    depth: r,
  })
  const farBar = bar(50, 50)
  const room = (spots: Partial<Spots>): Spots => ({
    ...SPOTS,
    beds: [],
    bowls: [],
    scale: farBar,
    ...spots,
  })
  const clear = [-1, 0.6, 0]
  const round = [-0.7704, -0.5543, 0]

  it('goes straight to the side, a step away, when there is nothing in the way', () => {
    expect(aside([-0.7, 0], [-0.4, 0], [-0.4, 0])).toEqual(clear)
    expect(aside([-0.7, 0.1], [-0.7, 0.1], [-0.7, 0.1])).toEqual(clear)
  })

  it('steps aside from wherever it stands, not only from the origin', () => {
    const [a, b] = walkers(
      [
        [-1, 0.2],
        [1, 0.2],
      ],
      [
        [-0.7, 0.2],
        [-0.4, 0.2],
      ],
    ) as [Pup, Pup]
    give([a, b])
    expect([a.m.goal!.x, a.m.goal!.z]).toEqual([expect.closeTo(-1, 5), expect.closeTo(0.8, 5)])
  })

  it('keeps clear of the way the other walks, by 0.5', () => {
    expect(aside([-0.7, 0], [-0.4, 0], [-1, 0.6])).toEqual(round)
    expect(aside([-0.9, 0.3], [-0.9, 0.3], [-0.9, 0.3])).toEqual([-0.4, 0, 0])
    expect(aside([-0.7, 0.2], [0.3, 0.1], [-0.2, 0.6])).toEqual([-0.5757, -0.4243, 0])
    expect(aside([-0.7, -0.2], [-0.2, 0.9], [-0.9, 0.3])).toEqual([-1.2296, -0.5543, 0])
  })

  it('keeps clear of the furniture, the scale too once it is out', () => {
    expect(
      aside([-0.7, 0], [-0.4, 0], [-0.4, 0], { spots: room({ bowls: [bar(-1, 0.6)] }) }),
    ).toEqual(round)
    expect(
      aside([-0.7, 0], [-0.4, 0], [-0.4, 0], { spots: room({ beds: [bar(-1, 0.6)] }) }),
    ).toEqual(round)
    expect(
      aside([-0.7, 0], [-0.4, 0], [-0.4, 0], { spots: room({ scale: bar(-1, 0.6) }) }),
    ).toEqual(round)
    const away = room({ scale: bar(-1, 0.6), scaleAway: true })
    expect(aside([-0.7, 0], [-0.4, 0], [-0.4, 0], { spots: away })).toEqual(clear)
  })

  it('takes only a spot the play area lets it reach nearly all the way', () => {
    const walls = (x: number, z: number): [number, number] => [
      Math.max(x, -1.2),
      Math.max(-0.5, Math.min(z, 0.5)),
    ]
    expect(aside([-0.7, 0], [-0.4, 0], [-0.4, 0], { clamp: walls })).toEqual([-0.7704, 0.5, 0])
  })
})

describe('backing off, to the hair', () => {
  const two = (a: number[], b: number[]) =>
    walkers(
      [
        [a[0]!, a[1]!],
        [a[2]!, a[3]!],
      ],
      [
        [b[0]!, b[1]!],
        [b[2]!, b[3]!],
      ],
    ) as [Pup, Pup]
  const goal = (p: Pup) => (p.m.goal ? [p.m.goal.x, p.m.goal.z] : null)

  it('goes along the other’s way when that is a hair longer than nothing, away from it otherwise', () => {
    const [a, b] = two([-0.3, 0, 1, 0], [0, 0, 1e-6, 0])
    give([a, b], { spots: packedRoom })
    expect(goal(a)).toEqual([expect.closeTo(0.3, 5), expect.closeTo(0, 5)])
    const [c, d] = two([1e-6, 0, 1, 0], [0, 0, 0, 0])
    give([c, d], { spots: packedRoom })
    expect(goal(c)).not.toBeNull()
  })

  it('takes the first way that gets it all but the whole step back, and no later one', () => {
    const [a, b] = two([0, 0, 1, 0], [0.3, 0, 0.6, 0])
    const short = (x: number, z: number): [number, number] =>
      Math.abs(x - 0.6) < 1e-9 && Math.abs(z) < 1e-9 ? [0.6 - 0.05, 0] : [x, z]
    give([a, b], { spots: packedRoom, clamp: short })
    expect(goal(a)![0]).toBeCloseTo(0.55, 5)
  })
})

describe('walking', () => {
  it.each([
    'toBed',
    'toBowl',
    'toMud',
    'toGarden',
    'toScale',
    'greeting',
    'following',
    'makingRoom',
  ] as const)('is %s on its way, and not once there', (routine) => {
    const r = createRoutineState()
    r.routine = routine
    expect(walking(r)).toBe(true)
    r.there = true
    expect(walking(r)).toBe(false)
  })

  it('is not eating, asleep or free', () => {
    const r = createRoutineState()
    const walks = (['none', 'eating', 'sleeping', 'greeted', 'sparring'] as const).map(
      (routine) => {
        r.routine = routine
        return walking(r)
      },
    )
    expect(walks).toEqual([false, false, false, false, false])
  })
})

describe('clearing the other', () => {
  const bodies = (
    own: [number, number],
    heading: number,
    other: [number, number],
    otherHeading = 0,
  ) => {
    const a = createMotionState(),
      b = createMotionState()
    a.pos.set(own[0], 0, own[1])
    a.heading = heading
    b.pos.set(other[0], 0, other[1])
    b.heading = otherHeading
    return [
      a,
      b,
      bodyOf(a.pos, a.heading, a.pose, SHAPE, createBody()),
      bodyOf(b.pos, b.heading, b.pose, SHAPE, createBody()),
    ] as const
  }

  it.each<[[number, number], number, [number, number], number, number?]>([
    [[0, 0], -1.9, [1.2, 0.5], 1],
    [[0, 0], -2.7, [0.5, 1.2], 1],
    [[0, 0], 2, [-1.2, 0.6], -1],
    [[0, 0], -0.9, [0.8, -0.9], -1],
    [[2, 1], -1.9, [3.2, 1.5], 1],
    [[-2, -1.5], 2, [-3.2, -0.9], -1],
    [[0.5, 2], 0.6, [-0.6, 2.4], 1],
    [
      [1.7608179654926062, -0.33516629971563816],
      2.4337290013208985,
      [1.3279043212532995, 0.11261516325175758],
      1,
      1.4436768754385412,
    ],
    [
      [-1.820883760228753, 2.439813882112503],
      -1.3552414742298424,
      [-2.15091268196702, 2.8651170596480373],
      1,
      -2.9764757151715457,
    ],
  ])(
    'from %j facing %f, the head turns %i against %j',
    (own, heading, other, turn, otherHeading) => {
      const [, , a, b] = bodies(own, heading, other, otherHeading)
      expect(clearTurn(heading, a, b)).toBe(turn)
    },
  )

  it('backs straight off when the head barely swings, whichever way it would turn', () => {
    const [a, b, bodyA, bodyB] = bodies([0, 0], -1.9, [1.2, 0.5])
    backOff(createRoutineState(), a, b, a.pos, noEdge, [bodyA, bodyB])
    expect([a.goal!.x, a.goal!.z]).toEqual([expect.closeTo(-0.5538, 3), expect.closeTo(-0.2308, 3)])
  })
})

describe('stepping aside from beside a wall', () => {
  it('counts how far the wall let it go from where it stood, whatever the depth', () => {
    const [a, b] = walkers(
      [
        [-1, 0.2],
        [1, 0.2],
      ],
      [
        [-0.7, 0.2],
        [-0.4, 0.2],
      ],
    ) as [Pup, Pup]
    give([a, b], { clamp: (x, z) => [x, Math.min(z, 0.7)] })
    expect([a.m.goal!.x, a.m.goal!.z]).not.toEqual([-1, 0.7])
    expect(Math.hypot(a.m.goal!.x + 1, a.m.goal!.z - 0.2)).toBeGreaterThan(0.25)
  })
})

describe('how far a point is from a path', () => {
  it.each([
    [[1, 1], [0, 0, 2, 0], 1],
    [[-1, 1], [0, 0, 2, 0], Math.SQRT2],
    [[3, 1], [0, 0, 2, 0], Math.SQRT2],
    [[2, 0], [0, 0, 1, 2], Math.hypot(1.6, 0.8)],
    [[3, 1], [1, 1, 2, 3], Math.hypot(1.6, 0.8)],
    [[4, 5], [1, 1, 1, 1], 5],
    [[0.5, 0.5], [0, 0, 1e-7, 0], Math.SQRT1_2],
    [[2, 2], [1, 1, 3, 1], 1],
    [[0, 3], [-2, 1, 4, 1], 2],
  ] as const)('%j from %j is %f', (point, seg, far) => {
    expect(offSegment(point[0], point[1], seg[0], seg[1], seg[2], seg[3])).toBeCloseTo(far, 6)
  })
})

describe('bedSlots', () => {
  it('puts each puppy in the middle of its own bed, left first, inside the play area', () => {
    const [one] = bedSlots(SPOTS)
    const bed = SPOTS.beds[0]!
    expect(Math.hypot(one!.x - bed.center.x, one!.z - bed.center.z)).toBeLessThan(1e-9)
    expect(one!.heading).toBeCloseTo(bed.facing)
    const [l, r] = bedSlots(SPOTS2)
    expect(Math.hypot(l!.x - r!.x, l!.z - r!.z)).toBeGreaterThanOrEqual(0.45)
    expect(playLocal(cam, l!.x, l!.z).side).toBeLessThan(playLocal(cam, r!.x, r!.z).side)
    // Each curls its head outwards, so neither hides the other
    expect([one!.side, l!.side, r!.side]).toEqual([1, -1, 1])
    ;[l!, r!].forEach((s, i) => {
      const [x, z] = clamp(s.x, s.z)
      expect(Math.hypot(x - s.x, z - s.z)).toBeLessThan(1e-9)
      const m = createMotionState()
      m.pos.set(s.x, 0, s.z)
      expect(inBed(m, SPOTS2.beds[i]!)).toBeLessThan(1e-9)
    })
  })
})

describe('bedSlots turns', () => {
  const beds = (facing: number, z0: number, dx: number, dz: number): Spots => {
    const bed = (x: number, z: number) => ({
      ...SPOTS.beds[0]!,
      center: new THREE.Vector3(x, 0, z),
      facing,
    })
    return { ...SPOTS, beds: [bed(0.3, z0), bed(0.3 + dx, z0 + dz)] }
  }
  const f = Math.PI / 4
  // [facing, the first bed's depth, shift of the second bed, turn of the first, turn of the second]
  it.each([
    ['side by side', f, 0.2, Math.cos(f), -Math.sin(f), 0.25, 0.25],
    ['one behind the other', f, 0.2, Math.sin(f), Math.cos(f), 0.9, 0.25],
    ['just short of a hand behind', 0, 0, 0, 0.01, 0.25, 0.25],
    ['just over a hand behind', 0, 0, 0, 0.0101, 0.9, 0.25],
  ])('%s', (_name, facing, z0, dx, dz, first, second) => {
    const [a, b] = bedSlots(beds(facing, z0, dx, dz))
    expect(a!.heading).toBeCloseTo(facing - first)
    expect(b!.heading).toBeCloseTo(facing + second)
  })
})

describe('tuckIn', () => {
  it('starts a puppy already curled up asleep', () => {
    const p = pup(0, 0)
    tuckIn(p.r, p.m)
    expect([p.r.routine, p.m.pose, p.m.fk, p.m.sleepW]).toEqual(['sleeping', 'sleep', 1, 1])
    expect(p.m.legPose.map((lp) => lp.slice(0, 3))).toEqual([
      POSES.sleep.front,
      POSES.sleep.front,
      POSES.sleep.hind,
      POSES.sleep.hind,
    ])
  })
})

describe('stepAside', () => {
  const at = (d: number, side: number) => {
    const q = playLocal(cam, cam.target.x, cam.target.z)
    return clamp(cam.target.x + q.fx * d - q.fz * side, cam.target.z + q.fz * d + q.fx * side)
  }

  it('walks a short way straight off from the ball when there is room', () => {
    const m = createMotionState()
    const [x, z] = at(0.6, 0)
    m.pos.set(x, 0, z + 0.3)
    stepAside(m, x, z, clamp)
    expect(m.goal).not.toBeNull()
    expect(m.goal!.x).toBeCloseTo(x)
    expect(m.goal!.z).toBeCloseTo(z + 0.9)
    expect(m.next).toBe('walk')
  })

  it('backed into a corner, turns off along the edge rather than stay', () => {
    const m = createMotionState()
    const [cx, cz] = at(PLAY.near, 9)
    m.pos.set(cx, 0, cz)
    const [bx, bz] = at(PLAY.near + 0.3, 0)
    stepAside(m, bx, bz, clamp)
    const g = m.goal!
    expect(Math.hypot(g.x - cx, g.z - cz)).toBeGreaterThanOrEqual(0.4)
    const [gx, gz] = clamp(g.x, g.z)
    expect(Math.hypot(gx - g.x, gz - g.z)).toBeLessThan(1e-9)
  })

  it('goes straight off from where the ball is, or along the way when it is right on it', () => {
    const goal = (x: number, z: number, ball: [number, number]) => {
      const m = createMotionState()
      m.pos.set(x, 0, z)
      stepAside(m, ball[0], ball[1], noEdge)
      return [m.goal!.x, m.goal!.z].map((v) => Math.round(v * 1e6) / 1e6)
    }
    expect(goal(0, 0, [-0.3, -0.4])).toEqual([0.36, 0.48])
    expect(goal(0, 0, [0, 0])).toEqual([0.6, 0])
    expect(goal(-1e-6, 0, [0, 0])).toEqual([0.599999, 0])
    expect(goal(0, 1e-6, [0, 0])).toEqual([0.6, 0.000001])
  })

  it('turns off to the first way that gets it 0.4 away, else to the one that gets it furthest', () => {
    const goal = (clamp: (x: number, z: number) => [number, number]) => {
      const m = createMotionState()
      stepAside(m, -1, 0, clamp)
      return [m.goal!.x, m.goal!.z].map((v) => Math.round(v * 1e6) / 1e6)
    }
    // Shut on the right: the next way, a sixth of a turn round
    expect(goal((x, z) => [Math.min(x, 0), z])).toEqual([0, 0.519615])
    // The way straight on gives exactly 0.4, which will do
    expect(goal((x, z) => (x > 0.5 ? [0.4, 0] : [x, z]))).toEqual([0.4, 0])
    // None gets it 0.4 away, all equally far: the first stays (and is clamped again as it goes)
    expect(goal((x, z) => [x / 2, z / 2])).toEqual([0.15, 0])
  })

  it('turns off from the ball in both directions of the plane, not only along one', () => {
    const m = createMotionState()
    m.pos.set(0, 0, 0)
    const blocked = (x: number, z: number): [number, number] =>
      Math.abs(x - 0.36) < 1e-9 ? [0, 0] : [x, z]
    stepAside(m, -0.6, -0.8, blocked)
    expect([m.goal!.x, m.goal!.z]).toEqual([expect.closeTo(-0.2359, 3), expect.closeTo(0.552, 3)])
  })

  it('stands a puppy up to walk off', () => {
    const m = createMotionState()
    setPose(m, 'sit')
    stepAside(m, 1, 0, clamp)
    expect(m.pose).toBe('stand')
  })
})
