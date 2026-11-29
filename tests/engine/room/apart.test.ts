// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { createMotionState, type MotionState } from '@/engine/motion/locomotion'
import { setPose } from '@/engine/motion/poses'
import { anatomy } from '@/engine/puppy/anatomy'
import {
  APART_STEP,
  apartBy,
  keepApart,
  reachOf,
  type ClampTo,
  type ScaleClear,
} from '@/engine/room/apart'
import { bodyOf, bodyShape, createBody, sphereAt, SPHERES, type Body } from '@/engine/room/bodies'
import { clampPlay, clampPlayTo, createCamera, fitCamera, playWorld } from '@/engine/room/camera'

const SHAPE = bodyShape(anatomy(BREEDS.beagle))

const placed = (m: MotionState, out: Body = createBody()) =>
  bodyOf(m.pos, m.heading, m.pose, SHAPE, out)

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

function at(x: number, z: number, heading = 0) {
  const m = createMotionState()
  m.pos.set(x, 0, z)
  m.heading = heading
  return m
}

/**
 * Frames of `keepApart` as the room runs it, bodies placed afresh each frame. Returns the most a
 * puppy moved in one frame and the frames it took to part them (Infinity if never).
 */
function frames(
  states: MotionState[],
  n: number,
  clamp?: ClampTo,
  fixed: readonly boolean[] | null = null,
) {
  let most = 0,
    parted = Infinity
  const bodies = states.map((m) => placed(m))
  for (let f = 0; f < n; f++) {
    states.forEach((m, i) => placed(m, bodies[i]))
    const before = states.map((m) => m.pos.clone())
    keepApart(states, bodies, clamp, fixed)
    states.forEach((m, i) => {
      most = Math.max(most, m.pos.distanceTo(before[i]!))
      // The bodies moved with them
      expect(placed(m).chest.x).toBeCloseTo(bodies[i]!.chest.x, 9)
    })
    if (parted === Infinity && clearance(placed(states[0]!), placed(states[1]!)) >= 0)
      parted = f + 1
  }
  return { most, parted }
}

describe('keepApart', () => {
  const starts: [string, [number, number, number], [number, number, number]][] = [
    ['head to tail', [0, 0, 0], [0, 0.45, 0]],
    ['side by side', [0, 0, 0], [0.1, 0.05, 0]],
    ['nose to nose', [0, 0, 0], [0.05, 0.6, Math.PI]],
    ['crossing', [0, 0, 0], [0.2, 0.3, Math.PI / 2]],
    ['on the same spot', [0, 0, 0], [0, 0, 0]],
  ]

  it.each(starts)(
    'parts two puppies standing %s a step at a time, until no sphere overlaps',
    (_, [ax, az, ah], [bx, bz, bh]) => {
      const a = at(ax, az, ah),
        b = at(bx, bz, bh)
      expect(clearance(placed(a), placed(b))).toBeLessThan(0)
      const { most, parted } = frames([a, b], 30)
      expect(most).toBeLessThanOrEqual(APART_STEP + 1e-9)
      expect(parted).toBeLessThan(30)
      expect(clearance(placed(a), placed(b))).toBeGreaterThanOrEqual(0)
    },
  )

  it('parts a light touch in the same frame', () => {
    const a = at(0, 0),
      b = at(0.355, 0)
    expect(clearance(placed(a), placed(b))).toBeLessThan(0)
    expect(frames([a, b], 1).parted).toBe(1)
  })

  it('lets two puppies stand closer side by side than head to tail', () => {
    // Touching lightly, each pair parts the short way and keeps how it stood
    const side = [at(0, 0), at(0.3, 0)],
      line = [at(0, 0), at(0, 0.6)]
    frames(side, 5)
    frames(line, 5)
    const gap = ([a, b]: MotionState[]) => Math.hypot(b!.pos.x - a!.pos.x, b!.pos.z - a!.pos.z)
    expect(gap(side)).toBeLessThan(0.45)
    expect(gap(line)).toBeGreaterThan(0.6)
    expect(Math.abs(line[1]!.pos.x - line[0]!.pos.x)).toBeLessThan(0.05)
  })

  it('leaves a sleeper in its place and pushes the awake one clear of it', () => {
    const sleeper = at(0, 0),
      awake = at(0.2, 0.1, -Math.PI / 2)
    setPose(sleeper, 'sleep')
    frames([awake, sleeper], 30)
    expect(sleeper.pos.length()).toBe(0)
    expect(clearance(placed(awake), placed(sleeper))).toBeGreaterThanOrEqual(0)
  })

  it('never moves the one on the scale: the other takes the whole push', () => {
    const weighed = at(0, 0, Math.PI / 2),
      walker = at(0.55, 0.05, -Math.PI / 2)
    walker.goal = new THREE.Vector3(-1, 0, 0.05)
    const { parted } = frames([weighed, walker], 30, undefined, [true, false])
    expect(weighed.pos.toArray()).toEqual([0, 0, 0])
    expect(parted).toBeLessThan(30)
  })

  it('stops a walker short of one it cannot nudge aside', () => {
    const sleeper = at(0, 0),
      walker = at(0, -0.5)
    setPose(sleeper, 'sleep')
    walker.goal = new THREE.Vector3(0, 0, 0.5)
    frames([walker, sleeper], 30)
    expect(walker.goal).toBeNull()
  })

  // Caught from a crowd run: the pair the edge turns after a first push that parts them
  it('stops two walking into each other only when the first push cannot part them', () => {
    const cam = fitCamera(createCamera(), 0.46),
      a = at(0.5783019701265302, 0.3611759446144039, 16.66466907364821),
      b = at(-0.45726676758649787, 0.20730025001251823, 1.8923494580506688)
    a.goal = new THREE.Vector3(0.17523825403889276, 0, 0.5144774473012984)
    b.goal = new THREE.Vector3(0.13397258775028192, 0, -0.03903548119049621)
    a.yawRate = 1.6534151219598725
    b.yawRate = 0.7388079681562586
    once([a, b], { clamp: (p) => clampPlayTo(cam, p), dt: 1 / 60 })
    // The first push parts them; a later one against the edge falls short, and they walk on
    expect(a.goal).not.toBeNull()
    expect(b.goal).not.toBeNull()
  })

  it('slides two pinned against the edges of a narrow room apart a step a frame, never a jump', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const clamp: ClampTo = (p) => clampPlayTo(cam, p)
    const [lx, lz] = playWorld(cam, 0.3, -9),
      [rx, rz] = playWorld(cam, 0.3, 9)
    const [ax, az] = clampPlay(cam, lx, lz),
      [bx, bz] = clampPlay(cam, rx, rz)
    const h = Math.atan2(bx - ax, bz - az)
    const a = at(ax, az, h),
      b = at(bx, bz, h + Math.PI)
    const { most, parted } = frames([a, b], 60, clamp)
    expect(most).toBeLessThanOrEqual(APART_STEP + 1e-9)
    expect(parted).toBeLessThan(60)
    for (const m of [a, b]) {
      const [cx, cz] = clampPlay(cam, m.pos.x, m.pos.z)
      expect(Math.hypot(cx - m.pos.x, cz - m.pos.z)).toBeLessThan(1e-9)
    }
  })
})

/** Fails unless every body is where its puppy puts it. */
function expectBodiesMatch(states: MotionState[], bodies: Body[]) {
  states.forEach((m, i) => {
    for (let k = 0; k < SPHERES; k++) {
      const q = sphereAt(placed(m), k),
        p = sphereAt(bodies[i]!, k)
      expect([p.x, p.z]).toEqual([expect.closeTo(q.x, 9), expect.closeTo(q.z, 9)])
    }
  })
}

/** One `keepApart` call as the room runs it: bodies placed from the states, which are then moved. */
function once(
  states: MotionState[],
  opts: { clamp?: ClampTo; pinned?: boolean[]; dt?: number; scale?: ScaleClear } = {},
) {
  const bodies = states.map((m) => placed(m))
  keepApart(states, bodies, opts.clamp, opts.pinned ?? null, opts.dt ?? 0, opts.scale ?? null)
  return bodies
}

describe('keepApart on the scale', () => {
  const scale = (owner: MotionState, x = 0, z = 0, r = 0.55): ScaleClear => ({ owner, x, z, r })

  it.each([
    ['partly in, out in one frame', [0.52, 0], [0.55, 0]],
    ['deep in, a step', [0.2, 0], [0.25, 0]],
    ['off the centre of the circle', [0.3, -0.4], [0.3 + 0.03, -0.4 - 0.04]],
  ] as const)('steps a puppy %s radially out of the circle', (_, [px, pz], [ex, ez]) => {
    const owner = at(5, 5),
      m = at(px + 1, pz + 2),
      bodies = once([owner, m], { scale: scale(owner, 1, 2) })
    expect(owner.pos.toArray()).toEqual([5, 0, 5])
    expect(m.pos.x).toBeCloseTo(ex + 1, 9)
    expect(m.pos.z).toBeCloseTo(ez + 2, 9)
    expect(bodies[1]!.chest.x).toBeCloseTo(placed(m).chest.x, 9)
  })

  it('moves a puppy at the very centre of the circle along x', () => {
    const owner = at(5, 5),
      m = at(0, 0)
    once([owner, m], { scale: scale(owner) })
    expect(m.pos.x).toBeCloseTo(APART_STEP, 9)
    expect(m.pos.z).toBe(0)
  })

  it('leaves alone a puppy outside the circle, and the owner inside it', () => {
    const owner = at(0.1, 0.1),
      m = at(0.56, 0)
    once([owner, m], { scale: scale(owner) })
    expect(owner.pos.toArray()).toEqual([0.1, 0, 0.1])
    expect(m.pos.toArray()).toEqual([0.56, 0, 0])
  })

  it.each([
    ['inside', [0.3, 0.7, 0.4], [0.3 * (0.55 / 0.5), 0.7, 0.4 * (0.55 / 0.5)]],
    ['outside', [0.6, 0.7, 0.3], [0.6, 0.7, 0.3]],
    ['at the centre', [0, 0.7, 0], [0.55, 0.7, 0]],
  ] as const)('puts the goal of a walker back on the circle: %s', (_, g, e) => {
    const owner = at(5, 5),
      m = at(3, 3)
    m.goal = new THREE.Vector3(g[0] + 1, g[1], g[2] + 2)
    once([owner, m], { scale: scale(owner, 1, 2) })
    expect(m.goal.x).toBeCloseTo(e[0] + 1, 9)
    expect(m.goal.y).toBe(e[1])
    expect(m.goal.z).toBeCloseTo(e[2] + 2, 9)
  })

  it('keeps the moved goal in the play area', () => {
    const owner = at(5, 5),
      m = at(3, 3)
    m.goal = new THREE.Vector3(0.1, 0, 0)
    once([owner, m], { scale: scale(owner), clamp: (p) => void (p.x = Math.min(p.x, 0.4)) })
    expect(m.goal.x).toBeCloseTo(0.4, 9)
  })

  it('does not touch a puppy and a goal exactly on the circle, clamp or not', () => {
    const owner = at(5, 5),
      m = at(0.55, 0)
    m.goal = new THREE.Vector3(0.55, 0, 0)
    once([owner, m], { scale: scale(owner), clamp: (p) => void (p.x = Math.min(p.x, 0.4)) })
    expect(m.pos.x).toBe(0.55)
    expect(m.goal.x).toBe(0.55)
  })

  it('caps the step of every puppy, however many there are', () => {
    const owner = at(5, 5),
      crowd = [0, 1, 2, 3, 4].map((i) => at(10 * i, 0.1))
    once([owner, ...crowd], { scale: scale(owner, 40, 0) })
    expect(crowd[4]!.pos.z).toBeCloseTo(0.1 + APART_STEP, 9)
  })
})

describe('keepApart on a pair', () => {
  // Side by side the puppies need 0.444 between them (head against head)
  const NEED = 0.444

  it('moves each of two awake puppies half of the way, along the line between them', () => {
    const a = at(0, 0),
      b = at(0.4, 0)
    once([a, b])
    expect(a.pos.x).toBeCloseTo(-(NEED - 0.4) / 2, 3)
    expect(b.pos.x).toBeCloseTo(0.4 + (NEED - 0.4) / 2, 3)
    expect(a.pos.z).toBe(0)
    expect(b.pos.z).toBe(0)
  })

  it('moves only the other when one is pinned', () => {
    const a = at(0, 0),
      b = at(0.4, 0)
    once([a, b], { pinned: [true, false] })
    expect(a.pos.x).toBe(0)
    expect(b.pos.x).toBeCloseTo(NEED, 3)
  })

  it('moves only the other when one is asleep', () => {
    const a = at(0, 0),
      b = at(0.3, 0)
    setPose(a, 'sleep')
    once([a, b])
    expect(a.pos.x).toBe(0)
    expect(b.pos.x).toBeGreaterThan(0.3)
    expect(clearance(placed(a), placed(b))).toBeGreaterThanOrEqual(-1e-5)
  })

  it('takes the straight way off a sleeper when it parts them, not a longer one', () => {
    const a = at(0, 0),
      b = at(0.33, 0)
    setPose(a, 'sleep')
    once([a, b])
    expect(b.pos.z).toBe(0)
    expect(b.pos.x).toBeGreaterThan(0.33)
    expect(clearance(placed(a), placed(b))).toBeGreaterThanOrEqual(0)
  })

  it.each([
    ['first', 0, [0.26, 0.2822]],
    ['second', 1, [-0.0447, -0.0064]],
  ])('moves the awake one the cheapest way when the sleeper is the %s', (_, at0, moved) => {
    const pair = [at(0, 0), at(0.21, 0.28)]
    setPose(pair[at0]!, 'sleep')
    once(pair)
    const awake = pair[1 - at0]!
    expect(awake.pos.x).toBeCloseTo(moved[0]!, 3)
    expect(awake.pos.z).toBeCloseTo(moved[1]!, 3)
  })

  it('moves neither when both stay put', () => {
    const a = at(0, 0),
      b = at(0.1, 0)
    setPose(a, 'sleep')
    once([a, b], { pinned: [false, true] })
    expect([a.pos.x, b.pos.x]).toEqual([0, 0.1])
  })

  it('leaves two puppies that do not touch where they are', () => {
    const a = at(0, 0),
      b = at(0.46, 0)
    once([a, b])
    expect([a.pos.x, b.pos.x]).toEqual([0, 0.46])
  })

  it('moves a puppy at most a step, and its body with it', () => {
    const a = at(0, 0),
      b = at(0.05, 0),
      bodies = once([a, b], { pinned: [true, false] })
    expect(b.pos.x).toBeCloseTo(0.05 + APART_STEP, 9)
    expect(bodies[1]!.head.x).toBeCloseTo(placed(b).head.x, 9)
  })

  it('gives all the push to the one the edge does not hold', () => {
    const edge: ClampTo = (p) => void (p.x = Math.max(p.x, 0)),
      far: ClampTo = (p) => void (p.x = Math.min(p.x, 0.4))
    const a = at(0, 0),
      b = at(0.4, 0)
    once([a, b], { clamp: edge })
    expect(a.pos.x).toBe(0)
    expect(b.pos.x).toBeCloseTo(NEED, 3)
    const c = at(0, 0),
      d = at(0.4, 0)
    once([c, d], { clamp: far })
    expect(d.pos.x).toBe(0.4)
    expect(c.pos.x).toBeCloseTo(0.4 - NEED, 3)
  })

  it('slides the one against the edge along it, when the other is asleep', () => {
    const sleeper = at(0, 0),
      awake = at(0.3, 0)
    setPose(sleeper, 'sleep')
    once([sleeper, awake], { clamp: (p) => void (p.x = Math.min(p.x, 0.3)) })
    expect(awake.pos.x).toBeCloseTo(0.3, 9)
    expect(Math.abs(awake.pos.z)).toBeGreaterThan(0.01)
  })
})

describe('keepApart on a puppy that cannot be moved', () => {
  const sleeper = () => {
    const m = at(0, 0)
    setPose(m, 'sleep')
    return m
  }
  const heading = (m: MotionState, x: number, z: number, h: number) => {
    m.pos.set(x, 0, z)
    m.heading = h
    return m
  }

  it.each([
    ['straight at it', 0],
    ['a little to the left', 0.3],
    ['a little to the right', -0.3],
    ['well to the left', 1.3],
    ['well to the right', -1.3],
    ['away from it', Math.PI],
  ])('has a walker stop short of a sleeper only when it walks %s', (_, off) => {
    // Off the origin, with a goal near, so no sum or sign hides behind a zero or a long way
    const toward = Math.atan2(-0.1, -0.2) + off,
      goal = () => new THREE.Vector3(3.2 + 1.5 * Math.cos(toward), 0, 2.1 + 1.5 * Math.sin(toward)),
      walkers = [0, 1].map(() => at(3.2, 2.1, -Math.PI / 2)),
      asleep = () => {
        const m = at(3, 2)
        setPose(m, 'sleep')
        return m
      }
    for (const w of walkers) w.goal = goal()
    once([walkers[0]!, asleep()])
    once([asleep(), walkers[1]!])
    for (const w of walkers) expect(w.goal === null).toBe(Math.abs(off) < 0.5)
  })

  it.each([
    ['straight at the other', [3, 0], true],
    ['away from it', [-3, 0], false],
    ['across', [0, -3], false],
  ] as const)(
    'has one pinned and walking stop when it walks %s and cannot part them',
    (_, [gx, gz], stops) => {
      const held = at(0, 0),
        other = at(0.1, 0)
      held.goal = new THREE.Vector3(gx, 0, gz)
      once([held, other], { pinned: [true, false] })
      expect(held.goal === null).toBe(stops)
    },
  )

  it('leaves the goal of a walker that only comes near a sleeper', () => {
    const walker = at(0.7, 0),
      heldWalker = at(0.7, 0)
    walker.goal = new THREE.Vector3(-3, 0, 0)
    heldWalker.goal = new THREE.Vector3(-3, 0, 0)
    once([walker, sleeper()])
    once([sleeper(), heldWalker], { pinned: [false, true] })
    expect(walker.goal).not.toBeNull()
    expect(heldWalker.goal).not.toBeNull()
  })

  it('has one pinned and walking go on when the other is parted from it in a step', () => {
    const held = at(0, 0),
      other = at(0.4, 0)
    held.goal = new THREE.Vector3(3, 0, 0)
    once([held, other], { pinned: [true, false] })
    expect(held.goal).not.toBeNull()
    expect(other.pos.x).toBeCloseTo(0.444, 3)
  })

  it.each([
    ['awake', (m: MotionState) => m, true],
    ['pinned and walking', (m: MotionState) => ((m.goal = new THREE.Vector3(0, 0, 3)), m), true],
    ['pinned', (m: MotionState) => m, false],
    ['asleep', (m: MotionState) => (setPose(m, 'sleep'), m), false],
  ] as const)('takes back the turn into another puppy only of one %s', (kind, prepare, takes) => {
    for (const order of [0, 1]) {
      const turner = prepare(heading(at(0, 0), 0.3, 0.1, -Math.PI / 2)),
        // Pinned or asleep, a turner needs the other free to be pushed; an awake one, a sleeper
        other = kind === 'awake' ? sleeper() : at(0, 0)
      turner.yawRate = 3
      const pinned = kind.startsWith('pinned')
        ? order === 0
          ? [true, false]
          : [false, true]
        : undefined
      const pair = order === 0 ? [turner, other] : [other, turner]
      expectBodiesMatch(pair, once(pair, { dt: 0.1, pinned }))
      expect(turner.heading).toBeCloseTo(takes ? -Math.PI / 2 - 0.3 : -Math.PI / 2, 9)
      expect(turner.yawRate).toBe(takes ? 0 : 3)
    }
  })

  it('leaves a turn that leads away from the sleeper, and one made while no time passed', () => {
    const away = heading(at(0, 0), 0.3, 0, -Math.PI / 2),
      still = heading(at(0, 0), 0.3, 0, -Math.PI / 2)
    away.yawRate = -3
    still.yawRate = 3
    const awayPair = [away, sleeper()]
    expectBodiesMatch(awayPair, once(awayPair, { dt: 0.1 }))
    once([still, sleeper()])
    expect(away.heading).toBeCloseTo(-Math.PI / 2, 9)
    expect(away.yawRate).toBe(-3)
    expect(still.heading).toBeCloseTo(-Math.PI / 2, 9)
    expect(still.yawRate).toBe(3)
  })

  it('keeps the turn of a puppy that the push parted from another', () => {
    const turner = at(0, 0),
      other = at(0.4, 0)
    turner.yawRate = 3
    const pair = [turner, other]
    expectBodiesMatch(pair, once(pair, { dt: 0.1 }))
    expect(turner.heading).toBe(0)
    expect(turner.yawRate).toBe(3)
  })
})

describe('keepApart at the edge', () => {
  it('goes round again when the edge turns a push, until the step is spent', () => {
    // Pushed along the line between them, one is stopped by the edge, so the next round
    // starts from where they ended and tries the ways round again; the third round settles it
    const a = at(0.173, 0.2065, 5.885),
      b = at(-0.136, 0.0016, 2.4216)
    once([a, b], { clamp: (p) => void (p.x = Math.min(Math.max(p.x, 0), 0.474)) })
    expect(a.pos.x).toBeCloseTo(0.2186, 3)
    expect(a.pos.z).toBeCloseTo(0.2269, 3)
    expect(b.pos.x).toBeCloseTo(-0.086, 3)
    expect(b.pos.z).toBeCloseTo(0.0012, 3)
  })
})

describe('keepApart on a pair of walkers', () => {
  const walking = (m: MotionState, gx: number, gz: number) => {
    m.goal = new THREE.Vector3(gx, 0, gz)
    return m
  }

  it('has two walking into each other each keep to their right', () => {
    const a = walking(at(0, 0, 0), 0, 3),
      b = walking(at(0, 1.1, Math.PI), 0, -3)
    once([a, b])
    // A slant of 45 degrees: each moves as far along x as along z
    expect(a.pos.x).toBeLessThan(-0.01)
    expect(b.pos.x).toBeCloseTo(b.pos.z - 1.1, 6)
    expect(a.pos.x).toBeCloseTo(a.pos.z, 6)
    expect(a.goal).not.toBeNull()
    expect(b.goal).not.toBeNull()
  })

  it('has two walking apart from each other keep to their right too', () => {
    const a = walking(at(0, 0, -Math.PI / 2), -3, 0),
      b = walking(at(0.4, 0, Math.PI / 2), 3, 0)
    once([a, b])
    expect(a.pos.z).toBeLessThan(-0.001)
    expect(b.pos.z).toBeGreaterThan(0.001)
  })

  it('does not keep to the right for one walking away from a puppy that stands', () => {
    const a = walking(at(0, 0, -Math.PI / 2), -3, 0),
      b = at(0.4, 0, Math.PI / 2)
    once([a, b])
    // Only two walkers keep to their right: this one takes the way that moves them least
    expect(a.pos.z).toBeLessThan(-0.02)
  })

  it('has two walking across each other stop, as far as each walks into the other', () => {
    const a = walking(at(0, 0, 0), 0, 3),
      b = walking(at(0.3, 0.3, -Math.PI / 2), -3, 0.3),
      c = walking(at(0, 0, 0), 0, -3),
      d = walking(at(0.3, 0.3, -Math.PI / 2), -3, 0.3),
      e = walking(at(0, 0, 0), 0, 3),
      f = walking(at(0.3, 0.3, -Math.PI / 2), 3, 0.3)
    once([a, b])
    once([c, d])
    once([e, f])
    expect([a.goal, b.goal]).toEqual([null, null])
    expect(c.goal).not.toBeNull()
    expect(d.goal).toBeNull()
    expect(e.goal).toBeNull()
    expect(f.goal).not.toBeNull()
  })

  it.each([
    ['first', [true, false]],
    ['second', [false, true]],
  ])(
    'has the %s of two walking into each other held pinned: the other is pushed straight',
    (_, pinned) => {
      const a = walking(at(0, 0, 0), 0, 3),
        b = walking(at(0, 1.1, Math.PI), 0, -3)
      once([a, b], { pinned })
      expect(a.pos.x).toBe(0)
      expect(b.pos.x).toBe(0)
      expect(pinned[0] ? a.pos.z : b.pos.z).toBe(pinned[0] ? 0 : 1.1)
    },
  )

  it('has two walking the same way part straight apart', () => {
    const a = walking(at(0, 0, 0), 0, 3),
      b = walking(at(0, 0.7, 0), 0, 3)
    once([a, b])
    expect(a.pos.x).toBe(0)
    expect(b.pos.x).toBe(0)
    expect(b.pos.z - a.pos.z).toBeGreaterThan(0.7)
  })
})

describe('keepApart on a walker and a puppy standing about', () => {
  // Turned and off the origin, so no sum or sign of the geometry hides behind a zero
  const H = 0.6,
    ORIGIN = [1, 2] as const
  /** The room's (x, z) of a point in the walker's own frame, z along its way. */
  const world = (lx: number, lz: number): [number, number] => [
    ORIGIN[0] + lx * Math.cos(H) + lz * Math.sin(H),
    ORIGIN[1] - lx * Math.sin(H) + lz * Math.cos(H),
  ]
  /** Where `m` has moved to from (lx, lz), in the walker's frame. */
  const movedFrom = (m: MotionState, lx: number, lz: number) => {
    const [x, z] = world(lx, lz),
      dx = m.pos.x - x,
      dz = m.pos.z - z
    return { x: dx * Math.cos(H) - dz * Math.sin(H), z: dx * Math.sin(H) + dz * Math.cos(H) }
  }
  const walker = (gx = 0, gz = 3) => {
    const w = at(ORIGIN[0], ORIGIN[1], H),
      [x, z] = world(gx, gz)
    w.goal = new THREE.Vector3(x, 0, z)
    return w
  }
  const idleAt = (lx: number, lz: number) => at(...world(lx, lz), H)

  it.each([
    ['right', 0.1],
    ['left', -0.1],
  ])("nudges a puppy in the walker's way to the %s, the side it stands on", (_, x) => {
    const w = walker(),
      idle = idleAt(x, 0.7),
      from = w.pos.clone()
    once([w, idle])
    // The contact's normal (0.447, 0.894) plus the path's side (±1, 0), as a unit way: (±0.851, 0.526)
    const d = movedFrom(idle, x, 0.7)
    expect(d.x / d.z).toBeCloseTo(Math.sign(x) * 1.618, 2)
    expect(w.pos.equals(from)).toBe(true)
    expect(w.goal).not.toBeNull()
    expect(clearance(placed(w), placed(idle))).toBeGreaterThanOrEqual(0)
    expect(clearance(placed(w), placed(idle))).toBeLessThan(1e-4)
  })

  it("nudges one dead ahead to the walker's left, or to the right when the edge is there", () => {
    const free = at(0, 0.7),
      held = at(0, 0.7)
    const cases: [MotionState, ClampTo | undefined][] = [
      [free, undefined],
      [held, (p) => void (p.x = Math.max(p.x, 0))],
    ]
    for (const [idle, clamp] of cases) {
      const w = at(0, 0)
      w.goal = new THREE.Vector3(0, 0, 3)
      once([w, idle], { clamp })
      // Along (∓0.707, 0.707): the normal (0, 1) plus the path's side
      expect(Math.abs(idle.pos.x)).toBeCloseTo(idle.pos.z - 0.7, 9)
      expect(w.goal).not.toBeNull()
    }
    expect(free.pos.x).toBeLessThan(0)
    expect(held.pos.x).toBeGreaterThan(0)
  })

  it("nudges a lying puppy, whose body has spheres too far below the walker's to meet", () => {
    const w = walker(),
      idle = at(...world(0, 1.07), H + Math.PI)
    idle.pose = 'lie'
    once([w, idle])
    expect(Math.abs(movedFrom(idle, 0, 1.07).x)).toBeGreaterThan(1e-4)
    expect(w.goal).not.toBeNull()
  })

  it('does not nudge a puppy beside the walker: it is not in the way', () => {
    const w = at(0, 0)
    w.goal = new THREE.Vector3(0, 0, 3)
    once([w, at(0.4, 0)])
    expect(w.pos.x).toBeLessThan(-0.01)
    expect(w.goal).not.toBeNull()
  })

  it('does not nudge a puppy that only a way through the walker or along its path would clear', () => {
    // Lying level with the walker by a hair, head to head: the contact is dead sideways, so the
    // way round on the edge's side is straight back at the walker, and forward is not allowed
    const w = walker(),
      idle = at(...world(0.372, 2e-7), H)
    idle.pose = 'lie'
    once([w, idle], {
      clamp: (p) => {
        const lx = (p.x - ORIGIN[0]) * Math.cos(H) - (p.z - ORIGIN[1]) * Math.sin(H)
        if (lx > 0.372) {
          p.x -= (lx - 0.372) * Math.cos(H)
          p.z += (lx - 0.372) * Math.sin(H)
        }
      },
    })
    expect(w.goal).toBeNull()
    expect(movedFrom(idle, 0.372, 2e-7).z).toBeLessThan(1e-4)
    expect(w.pos.distanceTo(new THREE.Vector3(ORIGIN[0], 0, ORIGIN[1]))).toBeGreaterThan(1e-4)
  })

  it("leaves a puppy that the walker's body does not touch alone", () => {
    const w = walker(),
      idle = idleAt(0, 0.75),
      from = idle.pos.clone()
    once([w, idle])
    expect(idle.pos.equals(from)).toBe(true)
    expect(w.goal).not.toBeNull()
  })

  it('nudges the same whichever of the pair is the walker', () => {
    const w = walker(),
      idle = idleAt(0.1, 0.7)
    once([idle, w])
    expect(movedFrom(idle, 0.1, 0.7).x / movedFrom(idle, 0.1, 0.7).z).toBeCloseTo(1.618, 2)
    expect(w.goal).not.toBeNull()
  })

  it('stops the walker when the puppy cannot be nudged clear in a step', () => {
    const w = walker(),
      idle = at(...world(0, 1.1), H + Math.PI)
    once([w, idle])
    expect(w.goal).toBeNull()
    // They face each other, but only walkers keep to their right: this is parted straight
    expect(Math.abs(movedFrom(idle, 0, 1.1).x)).toBeLessThan(1e-9)
    expect(movedFrom(idle, 0, 1.1).z).toBeGreaterThan(0.01)
  })

  it('stops a walker that has nowhere to go', () => {
    const w = walker(0, 0)
    once([w, idleAt(0.1, 0.65)])
    expect(w.goal).toBeNull()
  })

  it('does not nudge a puppy behind a walker that is slanting away from it', () => {
    const w = at(0, 0),
      idle = at(0.02, -0.4)
    w.goal = new THREE.Vector3(1, 0, 3)
    once([w, idle])
    expect(w.pos.length()).toBeGreaterThan(0.001)
    expect(w.goal).not.toBeNull()
  })

  it('does not stop a walker that walks away from the puppy', () => {
    const w = walker(),
      from = w.pos.clone()
    once([w, idleAt(0.05, -0.4)])
    expect(w.goal).not.toBeNull()
    expect(w.pos.equals(from)).toBe(false)
  })
})

describe('keepApart in a row', () => {
  it('goes round the pairs again when parting one pair pushed a puppy into the next', () => {
    const row = [0, 0.4, 0.8].map((x) => at(x, 0))
    once(row)
    const gap = (i: number) => clearance(placed(row[i]!), placed(row[i + 1]!))
    expect(Math.min(gap(0), gap(1))).toBeGreaterThan(-0.001)
  })
})

describe('apartBy', () => {
  it('is the least push along a line that clears every pair of spheres', () => {
    const a = placed(at(0, 0)),
      b = placed(at(0, 0.3))
    const t = apartBy(a, b, 0, 1)
    const moved = placed(at(0, 0.3 + t))
    expect(clearance(a, moved)).toBeGreaterThanOrEqual(-1e-9)
    expect(clearance(a, placed(at(0, 0.3 + t - 0.01)))).toBeLessThan(0)
    expect(apartBy(a, placed(at(3, 0)), 1, 0)).toBe(0)
  })

  it('goes round the pairs again when clearing one pair carries the body into another', () => {
    const [nx, nz] = [Math.sin(6.228), Math.cos(6.228)],
      a = placed(at(0, 0, 0.119)),
      t = apartBy(a, placed(at(-0.226, -0.024, 4.983)), nx, nz)
    expect(t).toBeCloseTo(0.58, 2)
    const cleared = placed(at(-0.226 + t * nx, -0.024 + t * nz, 4.983))
    expect(clearance(a, cleared)).toBeGreaterThanOrEqual(-1e-9)
  })

  it('is 0 for bodies that are clear, though pushed along they would meet', () => {
    const lying = at(0, 0, 0.884),
      sitting = at(0.305, -0.361, 3.963)
    lying.pose = 'lie'
    sitting.pose = 'sit'
    const a = placed(lying),
      b = placed(sitting)
    expect(clearance(a, b)).toBeGreaterThan(0)
    expect(apartBy(a, b, Math.sin(5.3268), Math.cos(5.3268))).toBe(0)
  })
})

describe('reachOf', () => {
  const sphere = (x: number, z: number, r: number) => ({ x, y: 0.4, z, r })
  it.each([
    ['its chest alone', sphere(1, 2, 0.5), sphere(1.1, 2.2, 0.1), sphere(0.9, 1.9, 0.1), 0.5],
    ['its head', sphere(1, 2, 0.1), sphere(1.3, 2.4, 0.2), sphere(0.9, 1.9, 0.1), 0.7],
    ['its rump', sphere(1, 2, 0.1), sphere(1.1, 2.1, 0.1), sphere(0.4, 1.2, 0.3), 1.3],
  ])('reaches as far as %s from the chest', (_, chest, head, rump, reach) => {
    expect(reachOf({ head, chest, rump })).toBeCloseTo(reach, 9)
  })
})

describe('clampPlayTo', () => {
  it('clamps in place exactly as clampPlay does', () => {
    const cam = fitCamera(createCamera(), 0.46)
    for (const [x, z] of [
      [0, 0],
      [5, 5],
      [-3, 1],
      [0.4, -2],
    ] as const) {
      const p = { x, z }
      clampPlayTo(cam, p)
      const [cx, cz] = clampPlay(cam, x, z)
      expect(p.x).toBeCloseTo(cx, 12)
      expect(p.z).toBeCloseTo(cz, 12)
    }
  })
})
