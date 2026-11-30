import type { ToyId } from '@/domain/shop'
// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import type { Vec3 } from '@/engine/math'
import { createFetchState, stepFetch } from '@/engine/motion/fetch'
import { legRigs } from '@/engine/motion/ik'
import {
  createLegStates,
  createMotionState,
  stepLocomotion,
  type MotionState,
} from '@/engine/motion/locomotion'
import { setPose, stepPoses } from '@/engine/motion/poses'
import { stepAside } from '@/engine/motion/routine'
import { anatomy } from '@/engine/puppy/anatomy'
import {
  BALL_R,
  bounceOff,
  createBall,
  rollOut,
  stepBall,
  throwVelocity,
  type BallState,
} from '@/engine/room/ball'
import { bodyOf, bodyShape, createBody, sphereAt, SPHERES, type Body } from '@/engine/room/bodies'
import {
  clampPlay,
  clampPlayTo,
  createCamera,
  fitCamera,
  playWorld,
  PLAY,
} from '@/engine/room/camera'
import { APART_STEP, type ClampTo } from '@/engine/room/apart'
import { claimBall, inTheWay, separate } from '@/engine/room/crowd'
import { seeded } from '../seeded'

const DT = 1 / 60
const A = anatomy(BREEDS.beagle)
const REACH = A.tongue[2] - 0.12

function puppy(x: number, z: number, heading = 0) {
  const m = createMotionState()
  m.pos.set(x, 0, z)
  m.heading = heading
  const legs = createLegStates(legRigs(A), m)
  const mouth = (out: Vec3) =>
    out.set(
      m.pos.x + Math.sin(m.heading) * REACH,
      A.tongue[1],
      m.pos.z + Math.cos(m.heading) * REACH,
    )
  return { m, legs, mouth, f: createFetchState() }
}

/**
 * The most two bodies may overlap for the few frames `keepApart` takes to part them, a step at a
 * time, where the edge holds them and walkers keep coming.
 */
const OVERLAP = 0.03
/** …and for at most this many frames in a row. */
const OVERLAP_FRAMES = 20

describe('separate goals', () => {
  /** Two puppies far apart, so only their goals meet; returns the goals after the pass. */
  function spread(a: [number, number], b: [number, number], clamp?: ClampTo) {
    const ms = [createMotionState(), createMotionState()]
    ms[0]!.pos.set(0, 0, 5)
    ms[1]!.pos.set(0, 0, -5)
    ms[0]!.goal = new THREE.Vector3(a[0], 0, a[1])
    ms[1]!.goal = new THREE.Vector3(b[0], 0, b[1])
    separate(
      ms,
      ms.map((m) => placed(m)),
      clamp,
    )
    return ms.map((m) => [m.goal!.x, m.goal!.z])
  }

  it.each([
    ['sideways when on the same spot', [1, 1], [1, 1], [0.775, 1], [1.225, 1]],
    ['sideways when a hair apart', [0, 0], [0, 1e-6], [-0.225, 0], [0.225, 1e-6]],
  ] as const)('moves goals %s', (_, a, b, wantA, wantB) => {
    const [ga, gb] = spread([...a], [...b])
    expect(ga![0]).toBeCloseTo(wantA[0], 3)
    expect(ga![1]).toBeCloseTo(wantA[1], 3)
    expect(gb![0]).toBeCloseTo(wantB[0], 3)
    expect(gb![1]).toBeCloseTo(wantB[1], 3)
  })

  const atLeast0: ClampTo = (p) => {
    p.x = Math.max(0, p.x)
  }
  const atMost01: ClampTo = (p) => {
    p.x = Math.min(0.1, p.x)
  }

  it.each([
    ['the first, slantwise', atLeast0, [0, 0], [0.1, 0.1], [0, -0.1091], [0.2581, 0.2581]],
    ['the second, slantwise', atMost01, [0, 0], [0.1, 0.1], [-0.1581, -0.1581], [0.1, 0.2091]],
  ] as const)(
    'leaves the rest to the other when the edge holds %s',
    (_, clamp, a, b, wantA, wantB) => {
      const [ga, gb] = spread([...a], [...b], clamp)
      expect(ga![0]).toBeCloseTo(wantA[0], 3)
      expect(ga![1]).toBeCloseTo(wantA[1], 3)
      expect(gb![0]).toBeCloseTo(wantB[0], 3)
      expect(gb![1]).toBeCloseTo(wantB[1], 3)
    },
  )
})

const SHAPE = bodyShape(A)

const placed = (m: MotionState, out: Body = createBody()) =>
  bodyOf(m.pos, m.heading, m.pose, SHAPE, out)

/** How far the nearest spheres of two bodies are from touching: negative while overlapping. */
function clearance(a: Body, b: Body) {
  let least = Infinity
  for (let i = 0; i < SPHERES; i++)
    for (let k = 0; k < SPHERES; k++) {
      const p = sphereAt(a, i),
        q = sphereAt(b, k)
      least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) - p.r - q.r)
    }
  return least
}

describe('inTheWay', () => {
  const chaser = createMotionState()
  const ball = { x: 2, z: 0 }

  it('picks the free puppy in the corridor to the ball nearest it, never the chaser', () => {
    const near = createMotionState(),
      far = createMotionState(),
      aside = createMotionState()
    near.pos.set(1.5, 0, 0.1)
    far.pos.set(0.8, 0, 0)
    aside.pos.set(1.9, 0, 1.2)
    const states = [chaser, far, near, aside]
    const bodies = states.map((m) => placed(m))
    expect(inTheWay(states, bodies, [true, true, true, true], 0, ball)).toBe(2)
    // Out of the corridor, however near the ball
    expect(inTheWay([chaser, aside], [bodies[0]!, bodies[3]!], [true, true], 0, ball)).toBe(-1)
  })
})

describe('inTheWay by geometry', () => {
  /** A body of one sphere at (x, z), the other two far away. */
  const bodyAt = (x: number, z: number, r: number): Body => {
    const b = createBody()
    Object.assign(b.head, { x, z, r })
    for (const far of [b.chest, b.rump]) Object.assign(far, { x: 100, z: 100, r: 0.01 })
    return b
  }
  function inWay(
    chase: [number, number],
    ball: [number, number],
    ...others: [number, number, number][]
  ) {
    const chaser = createMotionState()
    chaser.pos.set(chase[0], 0, chase[1])
    const states = [chaser, ...others.map(() => createMotionState())]
    return inTheWay(
      states,
      [bodyAt(100, 100, 0.01), ...others.map(([x, z, r]) => bodyAt(x, z, r))],
      states.map(() => true),
      0,
      { x: ball[0], z: ball[1] },
    )
  }

  it.each([['on the line', 2.5, 3, 0.1, 1]])(
    'finds one %s of a chase from (1, 1) to (4, 5)',
    (_, x, z, r, want) => {
      expect(inWay([1, 1], [4, 5], [x, z, r])).toBe(want)
    },
  )

  it('counts a sphere whose edge is exactly the corridor away', () => {
    expect(inWay([0, 0], [4, 0], [2, 0.45, 0.25])).toBe(1)
  })

  it('reaches only round the chaser when it is on the ball', () => {
    expect(inWay([4, 5], [4, 5], [4.1, 5.1, 0.05])).toBe(1)
    expect(inWay([4, 5], [4, 5], [6, 5, 0.1])).toBe(-1)
  })

  const big = [2.22, 2.96, 0.5] as const,
    small = [2.4, 3.2, 0.05] as const,
    bigBelow = [2.58, -3.44, 0.2] as const,
    smallBelow = [2.28, -3.04, 0.05] as const
  it.each([
    ['nearest last', [3, 4], [small, big], 2],
    ['one apiece', [3, 4], [small, small], 1],
    ['nearest first, below', [3, -4], [bigBelow, smallBelow], 1],
  ] as const)('takes the one whose edge is nearest the ball, %s', (_, ball, others, want) => {
    expect(
      inWay([0, 0], [...ball], ...others.map(([x, z, r]) => [x, z, r] as [number, number, number])),
    ).toBe(want)
  })
})

describe('fetch games', () => {
  it.each([1, 31, 37])(
    'never lets two puppies chasing the ball for 10 minutes overlap or get stuck (seed %i)',
    (seed) => {
      const { worst, throws, grabbed, longest, step, gaveUp, overlapFor } = play(10, false, seed)
      expect(worst).toBeGreaterThanOrEqual(-OVERLAP)
      expect(step).toBeLessThanOrEqual(APART_STEP + 1e-9)
      expect(gaveUp).toBeLessThanOrEqual(1)
      expect(overlapFor).toBeLessThanOrEqual(OVERLAP_FRAMES)
      expect(longest).toBeLessThan(STUCK)
      expect(throws).toBeGreaterThan(40)
      expect(grabbed).toBeGreaterThan(throws * 0.8)
    },
  )

  it.each([
    ['plush', 5],
    ['plush', 23],
  ] as const)('plays as well with the %s, which bounces less and slides (seed %i)', (toy, seed) => {
    const { worst, throws, grabbed, longest, step, gaveUp, overlapFor } = play(10, false, seed, toy)
    expect(worst).toBeGreaterThanOrEqual(-OVERLAP)
    expect(step).toBeLessThanOrEqual(APART_STEP + 1e-9)
    // A toy that stops where it lands, against a puppy, is given up on a little more often
    expect(gaveUp).toBeLessThanOrEqual(2)
    expect(overlapFor).toBeLessThanOrEqual(OVERLAP_FRAMES)
    expect(longest).toBeLessThan(STUCK)
    expect(throws).toBeGreaterThan(40)
    expect(grabbed).toBeGreaterThan(throws * 0.8)
  })

  it.each([2])(
    'never moves a sleeper the chase goes past, nor lets the chaser into it or stick (seed %i)',
    (seed) => {
      const { worst, throws, sleeperMoved, longest, step, gaveUp, overlapFor } = play(
        10,
        true,
        seed,
      )
      expect(worst).toBeGreaterThanOrEqual(-OVERLAP)
      expect(step).toBeLessThanOrEqual(APART_STEP + 1e-9)
      expect(gaveUp).toBeLessThanOrEqual(1)
      expect(overlapFor).toBeLessThanOrEqual(OVERLAP_FRAMES)
      expect(sleeperMoved).toBe(0)
      expect(longest).toBeLessThan(STUCK)
      expect(throws).toBeGreaterThan(40)
    },
  )
})

/** Longer than this without a throw, or with a chaser busy, the game is stuck. */
const STUCK = 30

/**
 * Seeded fetch games for `minutes` in a portrait room: two puppies chase every throw and one
 * brings it back, or with `sleeper` one chases while the other sleeps at the far edge. The next
 * throw comes once the chasers are free and the ball lies still, and the room does what
 * tickPuppies does: bounces and rolls the ball out, and asks one in the way to step aside.
 * `worst` is the closest any two bodies came (negative: overlapping); `longest` the most seconds
 * between throws or with a chaser busy; `step` the most `separate` moved a puppy in a frame;
 * `gaveUp` the chases given up; `overlapFor` the most frames in a row any two bodies overlapped.
 */
function play(minutes: number, sleeper: boolean, seed: number, toy: ToyId = 'ball') {
  const cam = fitCamera(createCamera(), 0.46)
  const clamp = (x: number, z: number) => clampPlay(cam, x, z)
  const clampTo: ClampTo = (p) => clampPlayTo(cam, p)
  const random = seeded(seed)
  const chasers = [puppy(...playWorld(cam, 0.3, -0.3))]
  if (!sleeper) chasers.push(puppy(...playWorld(cam, 0.3, 0.3)))
  const dogs = sleeper ? [...chasers, puppy(...playWorld(cam, PLAY.far, 0))] : chasers
  const bed = dogs[1]?.m.pos.clone()
  if (sleeper) setPose(dogs[1]!.m, 'sleep')
  const motions = dogs.map((p) => p.m),
    bodies = dogs.map((p) => placed(p.m))
  const ball = { ...createBall(), toy }
  let worst = Infinity,
    grabbed = 0,
    throws = 0,
    sleeperMoved = 0,
    sinceThrow = 0,
    longest = 0,
    step = 0,
    gaveUp = 0,
    overlapRun = 0,
    overlapFor = 0
  const busy = chasers.map(() => 0)
  const ctxs = chasers.map((p) => ({
    reach: REACH,
    cam,
    mouthWorld: p.mouth,
    mood: { happy: 0.5 },
    energy: 0.5,
    random,
  }))
  const before = dogs.map(() => new THREE.Vector3())
  for (let n = 0; n < 60 * 60 * minutes; n++) {
    const still = ball.state === 'none' || (ball.state === 'air' && ball.vel.length() < 0.05)
    if (still && chasers.every((p) => p.f.task === 'free')) {
      const [hx, hz] = playWorld(cam, PLAY.near + 0.1, 0)
      ball.pos.set(hx, 0.3, hz)
      ball.vel.copy(throwVelocity(cam, { vx: (random() - 0.5) * 900, vy: 400 + random() * 1600 })!)
      ball.state = 'air'
      for (const p of chasers) {
        p.f.task = 'chase'
        p.f.taskT = 0
      }
      claimBall(
        chasers.map((p) => p.f),
        chasers.map((p) => p.m),
        ball,
        { random, energies: [0.5, 0.8], mouths: chasers.map((p) => p.mouth(new THREE.Vector3())) },
      )
      throws++
      sinceThrow = 0
    }
    let catcher = -1
    const blocked: number[] = []
    chasers.forEach((p, i) => {
      const ctx = ctxs[i]!
      const ev = stepFetch(p.f, p.m, ball, ctx, DT)
      if (ev.grabbed) grabbed++
      if (ev.blocked) blocked.push(i)
      if (ev.gaveUp) gaveUp++
      if (p.f.holding || p.f.task === 'grab' || p.f.task === 'present') catcher = i
    })
    for (const p of dogs) {
      stepPoses(p.m, DT)
      stepLocomotion(p.m, p.legs, DT)
    }
    dogs.forEach((p, i) => placed(p.m, bodies[i]))
    dogs.forEach((p, i) => before[i]!.copy(p.m.pos))
    separate(motions, bodies, clampTo, null, DT)
    dogs.forEach((p, i) => (step = Math.max(step, p.m.pos.distanceTo(before[i]!))))
    stepBall(ball, cam, DT)
    bounceOff(ball, bodies, catcher)
    rollOut(ball, bodies, catcher, cam, DT)
    for (const i of blocked) {
      const free = motions.map((m) => m.pose === 'stand')
      const k = inTheWay(motions, bodies, free, i, ball.pos)
      if (k >= 0) stepAside(motions[k]!, ball.pos.x, ball.pos.z, clamp)
    }
    sinceThrow += DT
    longest = Math.max(longest, sinceThrow)
    for (let i = 0; i < chasers.length; i++) {
      busy[i] = chasers[i]!.f.task === 'free' ? 0 : busy[i]! + DT
      longest = Math.max(longest, busy[i]!)
    }
    let least = Infinity
    for (let i = 0; i < dogs.length; i++)
      for (let j = i + 1; j < dogs.length; j++)
        least = Math.min(least, clearance(bodies[i]!, bodies[j]!))
    worst = Math.min(worst, least)
    overlapRun = least < -1e-6 ? overlapRun + 1 : 0
    overlapFor = Math.max(overlapFor, overlapRun)
    if (sleeper && bed) sleeperMoved = Math.max(sleeperMoved, dogs[1]!.m.pos.distanceTo(bed))
  }
  return { worst, throws, grabbed, sleeperMoved, longest, step, gaveUp, overlapFor }
}

/** Never races (the roll is above 0.3) and picks the first chaser that outweighs a third. */
const calm = { random: () => 0.31 }

describe('claimBall', () => {
  it('never sends a puppy that is not chasing', () => {
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0, BALL_R, 1)
    const dogs = [puppy(-0.5, 0), puppy(0.5, 0)]
    dogs[1]!.f.task = 'chase'
    for (const random of [() => 0.1, () => 0.9, () => 0.5]) {
      dogs[1]!.f.task = 'chase'
      const w = claimBall(
        dogs.map((p) => p.f),
        dogs.map((p) => p.m),
        ball,
        { random, energies: [0.5, 0.5] },
      )
      expect(w).toBe(1)
      expect(dogs[0]!.f.task).toBe('free')
    }
  })

  it('sends the puppy whose mouth is nearest; the other watches it go', () => {
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0, BALL_R, 1)
    // Same body distance from the ball, but one faces it and the other faces away
    const away = puppy(0, 0.45, Math.PI),
      facing = puppy(0, 1.55, Math.PI)
    for (const p of [away, facing]) p.f.task = 'chase'
    const winner = claimBall([away.f, facing.f], [away.m, facing.m], ball, {
      ...calm,
      energies: [0.5, 0.5],
      mouths: [away.mouth(new THREE.Vector3()), facing.mouth(new THREE.Vector3())],
    })
    expect(winner).toBe(1)
    expect(facing.f.task).toBe('chase')
    expect(away.f.task).toBe('free')
    expect(away.f.watch).toBe(true)
  })

  /** The winner among chasers at the given spots (energy 0.5 each), with a ball at `ball`. */
  function claimAt(spots: [number, number][], ball: [number, number], random: () => number) {
    const b: BallState = { ...createBall(), state: 'air' }
    b.pos.set(ball[0], BALL_R, ball[1])
    const dogs = spots.map(([x, z]) => puppy(x, z))
    for (const p of dogs) p.f.task = 'chase'
    return claimBall(
      dogs.map((p) => p.f),
      dogs.map((p) => p.m),
      b,
      { random, energies: spots.map(() => 0.5) },
    )
  }

  it('races only below the race roll', () => {
    expect(
      claimAt(
        [
          [-0.5, 0],
          [0.5, 0],
        ],
        [0, 1],
        () => 0.29,
      ),
    ).toBeNull()
    expect(
      claimAt(
        [
          [-0.5, 0],
          [0.5, 0],
        ],
        [0, 1],
        () => 0.3,
      ),
    ).toBe(0)
  })

  it('weighs the distance to the ball wherever the puppies are', () => {
    expect(
      claimAt(
        [
          [4.1, 0],
          [0, 0],
        ],
        [4, 0],
        () => 0.5,
      ),
    ).toBe(0)
  })

  it('moves on to the next puppy when the roll lands exactly on a weight', () => {
    expect(
      claimAt(
        [
          [-0.5, 0],
          [0.5, 0],
        ],
        [0, 1],
        () => 0.5,
      ),
    ).toBe(1)
  })

  it('claims nothing when the ball is not loose', () => {
    const p = puppy(0, 0)
    p.f.task = 'chase'
    expect(claimBall([p.f], [p.m], createBall(), { ...calm, energies: [0.5] })).toBeNull()
  })
})
