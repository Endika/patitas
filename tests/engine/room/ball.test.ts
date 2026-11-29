// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import type { Vec3 } from '@/engine/math'
import { BREEDS } from '@/domain/breeds'
import type { PoseId } from '@/engine/motion/poses'
import { anatomy } from '@/engine/puppy/anatomy'
import {
  BALL_R,
  bounceOff,
  createBall,
  rollOut,
  stepBall,
  throwVelocity,
  TOYS,
  type BallState,
} from '@/engine/room/ball'
import {
  bodyOf,
  bodyShape,
  createBody,
  sphereAt,
  SPHERES,
  type Body,
  type Sphere,
} from '@/engine/room/bodies'
import {
  createCamera,
  fitCamera,
  PLAY,
  playAxes,
  playHalf,
  playLocal,
  playWorld,
  type FixedCamera,
} from '@/engine/room/camera'
import { seeded } from '../seeded'

const DT = 1 / 60

/** How far the ball is outside the play area (0 when inside). */
function outside(cam: FixedCamera, ball: BallState) {
  const q = playLocal(cam, ball.pos.x, ball.pos.z)
  return Math.max(0, q.d - PLAY.far, PLAY.near - q.d, Math.abs(q.side) - q.half)
}

function placeLocal(cam: FixedCamera, ball: BallState, d: number, side: number) {
  const { fx, fz } = playLocal(cam, 0, 0)
  ball.pos.set(cam.target.x + fx * d - fz * side, BALL_R, cam.target.z + fz * d + fx * side)
}

describe('stepBall', () => {
  it.each([
    ['portrait to landscape', 0.46, 2.1],
    ['landscape to portrait', 2.1, 0.46],
  ])('brings a resting ball back inside after the screen turns (%s)', (_, from, to) => {
    const cam = fitCamera(createCamera(), from)
    const ball = createBall()
    ball.state = 'air'
    const edge = playLocal(cam, cam.target.x, cam.target.z).half
    placeLocal(cam, ball, 0.4, -edge)
    fitCamera(cam, to)
    const q = playLocal(cam, ball.pos.x, ball.pos.z)
    // In the turn that widens the frame, the old edge is inside: push it past the new one
    if (outside(cam, ball) === 0) placeLocal(cam, ball, 0.4, -q.half - 0.6)
    expect(outside(cam, ball)).toBeGreaterThan(0.3)

    let back = Infinity
    for (let n = 0; n < 180; n++) {
      const before = ball.pos.clone()
      stepBall(ball, cam, DT)
      expect(ball.pos.distanceTo(before)).toBeLessThanOrEqual(0.1)
      if (outside(cam, ball) === 0 && back === Infinity) back = n * DT
    }
    expect(back).toBeLessThan(3)
    expect(outside(cam, ball)).toBe(0)
  })

  it('keeps a thrown ball inside the frame and lets it come to rest', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const ball = createBall()
    const v = throwVelocity(cam, { vx: 500, vy: 2600 })
    expect(v).not.toBeNull()
    ball.state = 'air'
    placeLocal(cam, ball, PLAY.near, 0)
    ball.pos.y = 0.3
    ball.vel.copy(v!)
    let worst = 0
    for (let n = 0; n < 600; n++) {
      stepBall(ball, cam, DT)
      worst = Math.max(worst, outside(cam, ball))
    }
    expect(worst).toBeLessThanOrEqual(0.05)
    expect(ball.vel.length()).toBeLessThan(0.01)
    expect(ball.pos.y).toBeCloseTo(BALL_R)
  })

  it('rolls the ball as it moves on the floor', () => {
    const cam = fitCamera(createCamera(), 1)
    const ball = createBall()
    ball.state = 'air'
    placeLocal(cam, ball, 0, 0)
    ball.vel.set(0.5, 0, 0)
    stepBall(ball, cam, DT)
    expect(ball.rot.z).toBeLessThan(0)
  })

  it.each(['bone', 'plush'] as const)(
    'lets the %s bounce less than the ball and slide to a stop sooner, turning instead of rolling',
    (toy) => {
      const cam = fitCamera(createCamera(), 1)
      const drop = (which: BallState['toy']) => {
        const ball: BallState = { ...createBall(), toy: which, state: 'air', spin: 5 }
        placeLocal(cam, ball, 0, 0)
        ball.pos.y = 0.5
        ball.vel.set(0.8, 0, 0)
        let bounce = 0,
          landed = false,
          still = Infinity
        for (let n = 0; n < 240; n++) {
          stepBall(ball, cam, DT)
          if (ball.pos.y <= BALL_R + 1e-6) landed = true
          else if (landed) bounce = Math.max(bounce, ball.pos.y - BALL_R)
          if (still === Infinity && Math.hypot(ball.vel.x, ball.vel.z) < 0.01) still = n
        }
        return { ball, bounce, still }
      }
      const rolled = drop('ball'),
        thrown = drop(toy)
      expect(thrown.bounce).toBeLessThan(rolled.bounce)
      expect(thrown.still).toBeLessThan(rolled.still)
      expect(thrown.ball.rot.z).toBe(0)
      expect(thrown.ball.yaw).not.toBe(0)
    },
  )

  it('leaves a ball that is not in the air alone', () => {
    const cam = fitCamera(createCamera(), 1)
    const ball = createBall()
    ball.state = 'hand'
    ball.pos.set(0, 1, 0)
    stepBall(ball, cam, DT)
    expect(ball.pos.y).toBe(1)
  })
})

describe('throwVelocity', () => {
  const cam = fitCamera(createCamera(), 0.46)

  it('does not throw on a slow or downward swipe', () => {
    expect(throwVelocity(cam, { vx: 0, vy: 150 })).toBeNull()
    expect(throwVelocity(cam, { vx: 300, vy: -900 })).toBeNull()
  })

  it('throws a gentle upward swipe as hard as a 650 px/s one', () => {
    expect(throwVelocity(cam, { vx: 0, vy: 200 })).toEqual(throwVelocity(cam, { vx: 0, vy: 650 }))
  })

  it('throws away from the camera, upwards', () => {
    const v = throwVelocity(cam, { vx: 0, vy: 1300 })!
    const q = playLocal(cam, 0, 0)
    expect(v.x * q.fx + v.z * q.fz).toBeCloseTo(2)
    expect(v.y).toBeCloseTo(1.4 + 2 * 0.35)
  })
})

const SHAPE = bodyShape(anatomy(BREEDS.beagle))

function puppyAt(x: number, z: number, heading: number, pose: PoseId = 'stand'): Body {
  return bodyOf({ x, z }, heading, pose, SHAPE, createBody())
}

/** How far the ball is from touching the nearest sphere: negative while inside one. */
function clearance(ball: BallState, bodies: readonly Body[]) {
  let least = Infinity
  for (const b of bodies)
    for (let k = 0; k < SPHERES; k++) {
      const s = sphereAt(b, k)
      least = Math.min(
        least,
        Math.hypot(ball.pos.x - s.x, ball.pos.y - s.y, ball.pos.z - s.z) - s.r - BALL_R,
      )
    }
  return least
}

describe('bounceOff', () => {
  const cam = fitCamera(createCamera(), 2.1)

  it('bounces a ball thrown at a standing puppy back, never letting it in', () => {
    const random = seeded(5)
    let hits = 0
    for (let n = 0; n < 40; n++) {
      const [x, z] = playWorld(cam, 0.6, 0)
      const body = puppyAt(x, z, random() * Math.PI * 2)
      const aim = sphereAt(body, Math.floor(random() * SPHERES)),
        from = random() * Math.PI * 2
      const ball: BallState = { ...createBall(), state: 'air' }
      ball.pos.set(aim.x + Math.sin(from) * 0.7, aim.y + 0.1, aim.z + Math.cos(from) * 0.7)
      // A lob that would reach the sphere's middle in `t`, gravity and all
      const t = 0.7 / (1.5 + random() * 2)
      ball.vel.set(
        (aim.x - ball.pos.x) / t,
        (aim.y - ball.pos.y) / t + 0.5 * 6.5 * t,
        (aim.z - ball.pos.z) / t,
      )
      let bounced = false
      for (let f = 0; f < 90; f++) {
        stepBall(ball, cam, DT)
        const v = ball.vel.clone()
        if (bounceOff(ball, [body], -1) && !bounced) {
          bounced = true
          hits++
          // Off the sphere it now touches: the speed into it comes back out at half
          let touching = 0
          for (let k = 0; k < SPHERES; k++) {
            const s = sphereAt(body, k)
            const nx = ball.pos.x - s.x,
              ny = ball.pos.y - s.y,
              nz = ball.pos.z - s.z,
              l = Math.hypot(nx, ny, nz)
            if (Math.abs(l - s.r - BALL_R) > 1e-6) continue
            const into = (v.x * nx + v.y * ny + v.z * nz) / l,
              out = (ball.vel.x * nx + ball.vel.y * ny + ball.vel.z * nz) / l
            expect(into).toBeLessThan(0)
            expect(out).toBeCloseTo(-0.5 * into, 6)
            touching++
          }
          expect(touching).toBeGreaterThan(0)
        }
        expect(clearance(ball, [body])).toBeGreaterThan(-1e-6)
      }
      expect(bounced).toBe(true)
    }
    expect(hits).toBe(40)
  })

  it('lets a ball rolled at a lying puppy come to rest within 2 s, rolled out at most once', () => {
    const [x, z] = playWorld(cam, 0.6, 0)
    const body = puppyAt(x, z, 0.4, 'lie')
    const ball: BallState = { ...createBall(), state: 'air' }
    const c = body.chest
    // Rolling at its flank, along the floor
    ball.pos.set(c.x + Math.cos(0.4) * 0.45, BALL_R, c.z - Math.sin(0.4) * 0.45)
    ball.vel.set(-Math.cos(0.4), 0, Math.sin(0.4)).multiplyScalar(0.9)
    let touched = false,
      rest = Infinity,
      last = Infinity,
      rolls = 0
    const before = ball.pos.clone()
    for (let f = 0; f < 60 * 4; f++) {
      before.copy(ball.pos)
      stepBall(ball, cam, DT)
      const hit = bounceOff(ball, [body], -1)
      touched ||= hit
      const rolled = rollOut(ball, [body], -1, cam, DT)
      if (rolled) rolls++
      expect(clearance(ball, [body])).toBeGreaterThan(-1e-6)
      const moved = ball.pos.distanceTo(before)
      if (rest === Infinity && ball.vel.length() < 0.05) rest = f * DT
      if (rest !== Infinity && !rolled) {
        // At rest it only slows down: no knock from the puppy, no step back
        expect(hit).toBe(false)
        expect(moved).toBeLessThanOrEqual(last + 1e-12)
      }
      last = rolled ? Infinity : moved
    }
    expect(touched).toBe(true)
    expect(rest).toBeLessThan(2)
    expect(rolls).toBeLessThanOrEqual(1)
    expect(ball.pos.y).toBeCloseTo(BALL_R)
  })

  it('on its own, keeps a ball lying against a puppy exactly where it is', () => {
    const [x, z] = playWorld(cam, 0.6, 0)
    const body = puppyAt(x, z, 0, 'lie')
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(body.chest.x + 0.1, BALL_R, body.chest.z)
    bounceOff(ball, [body], -1)
    ball.vel.set(0, 0, 0)
    const at = ball.pos.clone()
    for (let f = 0; f < 60 * 2; f++) {
      stepBall(ball, cam, DT)
      bounceOff(ball, [body], -1)
      expect(ball.pos.distanceTo(at)).toBeLessThan(1e-9)
    }
  })

  it.each([
    ['against a lying puppy', 'lie' as const, (b: Body) => [b.chest.x + 0.2, b.chest.z]],
    ['under a sleeper’s chin', 'sleep' as const, (b: Body) => [b.head.x, b.head.z]],
    ['under a standing puppy', 'stand' as const, (b: Body) => [b.chest.x, b.chest.z]],
  ])('rolls a ball left %s out once, after half a second', (_, pose, spot) => {
    const [x, z] = playWorld(cam, 0.6, 0)
    const body = puppyAt(x, z, 0, pose)
    const ball: BallState = { ...createBall(), state: 'air' }
    const [bx, bz] = spot(body)
    ball.pos.set(bx!, BALL_R, bz!)
    bounceOff(ball, [body], -1)
    ball.vel.set(0, 0, 0)
    const rolls: number[] = []
    for (let f = 0; f < 60 * 4; f++) {
      stepBall(ball, cam, DT)
      bounceOff(ball, [body], -1)
      if (rollOut(ball, [body], -1, cam, DT)) rolls.push(f * DT)
    }
    expect(rolls).toHaveLength(1)
    expect(rolls[0]).toBeGreaterThan(0.45)
    expect(rolls[0]).toBeLessThan(0.6)
    expect(clearance(ball, [body])).toBeGreaterThan(0.02)
    expect(ball.vel.length()).toBeLessThan(0.05)
  })

  it('rolls a ball hemmed in against the edge towards the middle of the play area', () => {
    // Lying across the far edge's middle, the ball between it and the edge
    const [x, z] = playWorld(cam, PLAY.far - 0.3, 0)
    const { fx, fz } = playLocal(cam, x, z)
    const body = puppyAt(x, z, Math.atan2(-fz, fx), 'lie')
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(body.chest.x + fx * 0.18, BALL_R, body.chest.z + fz * 0.18)
    bounceOff(ball, [body], -1)
    let rolled = false
    for (let f = 0; f < 60 && !rolled; f++) {
      ball.vel.set(0, 0, 0)
      rolled = rollOut(ball, [body], -1, cam, DT)
    }
    expect(rolled).toBe(true)
    // It rolls clear without running into the edge
    for (let f = 0; f < 60 * 3; f++) {
      stepBall(ball, cam, DT)
      bounceOff(ball, [body], -1)
      expect(outside(cam, ball)).toBe(0)
    }
    expect(clearance(ball, [body])).toBeGreaterThan(0.02)
  })

  it('leaves alone a ball the catcher is over, or one lying in the open', () => {
    const [x, z] = playWorld(cam, 0.6, 0)
    const body = puppyAt(x, z, 0, 'stand')
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(body.chest.x, BALL_R, body.chest.z)
    for (let f = 0; f < 60; f++) expect(rollOut(ball, [body], 0, cam, DT)).toBe(false)
    ball.pos.set(body.chest.x + 1, BALL_R, body.chest.z)
    for (let f = 0; f < 60; f++) expect(rollOut(ball, [body], -1, cam, DT)).toBe(false)
  })

  it('pushes out a ball a puppy lies down on, along the floor', () => {
    const [x, z] = playWorld(cam, 0.6, 0)
    const body = puppyAt(x, z, 0, 'lie')
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(body.chest.x + 0.05, BALL_R, body.chest.z)
    expect(bounceOff(ball, [body], -1)).toBe(true)
    expect(ball.pos.y).toBe(BALL_R)
    expect(clearance(ball, [body])).toBeGreaterThan(-1e-6)
  })

  it('goes through the puppy that catches it, and leaves a ball not in the air alone', () => {
    const body = puppyAt(0, 0, 0)
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(body.head.x, body.head.y, body.head.z)
    expect(bounceOff(ball, [body], 0)).toBe(false)
    expect(ball.pos.z).toBe(body.head.z)
    ball.state = 'mouth'
    expect(bounceOff(ball, [body], -1)).toBe(false)
  })
})

/** The double near `guess` for which `fn` gives exactly `target`, for steps that end on a tie. */
function exactly(fn: (x: number) => number, target: number, guess: number): number {
  const ulp = Math.abs(guess) * Number.EPSILON
  for (let k = 0; k < 64; k++)
    for (const sign of [1, -1]) {
      const x = guess + sign * k * ulp
      if (fn(x) === target) return x
    }
  throw new Error(`nothing near ${guess} gives ${target}`)
}

/** Where to start so that adding `delta` lands exactly on `edge`. */
const startOn = (edge: number, delta: number) => exactly((s) => s + delta, edge, edge - delta)

/** A camera looking along -z whose play area is 0.2 either side, with the target on the origin. */
const flatCam = (tanH = 0.1): FixedCamera => ({
  ...createCamera(),
  az: 0,
  el: 0,
  tanH,
  target: new Vector3(0, 0.3, 0),
})

const localOf = (cam: FixedCamera, v: Vec3) => {
  const { fx, fz } = playAxes(cam)
  return { d: v.x * fx + v.z * fz, s: v.x * -fz + v.z * fx }
}

function airBall(
  cam: FixedCamera,
  at: { d: number; side: number; y?: number },
  vel: { d?: number; s?: number; y?: number } = {},
  toy: BallState['toy'] = 'ball',
): BallState {
  const { fx, fz } = playAxes(cam),
    [x, z] = playWorld(cam, at.d, at.side),
    vd = vel.d ?? 0,
    vs = vel.s ?? 0
  const ball: BallState = { ...createBall(), state: 'air', toy }
  ball.pos.set(x, at.y ?? 1, z)
  ball.vel.set(vd * fx - vs * fz, vel.y ?? 0, vd * fz + vs * fx)
  return ball
}

describe('stepBall, rule by rule', () => {
  const cam = fitCamera(createCamera(), 1)
  const half = playHalf(cam, 0.5)
  const floorDecay = Math.exp(-TOYS.ball.friction * DT)

  it.each([
    ['at the far edge, outward', PLAY.far + 0.2, 2, -1.2],
    ['at the far edge, inward', PLAY.far + 0.2, -2, -2],
    ['at the near edge, outward', PLAY.near - 0.2, -2, 1.2],
    ['at the near edge, inward', PLAY.near - 0.2, 2, 2],
    ['about to cross the far edge', PLAY.far - 0.01, 2, -1.2],
    ['about to cross the near edge', PLAY.near + 0.01, -2, 1.2],
    ['well inside', 0.5, 2, 2],
  ])('turns back 0.6 of the speed into a wall: %s', (_, d, vd, expected) => {
    const ball = airBall(cam, { d, side: 0.1 }, { d: vd, s: 0.5 })
    stepBall(ball, cam, DT)
    const v = localOf(cam, ball.vel)
    expect(v.d).toBeCloseTo(expected)
    expect(v.s).toBeCloseTo(0.5)
  })

  it.each([
    ['right, outward', half + 0.2, 2, -1.2],
    ['right, inward', half + 0.2, -2, -2],
    ['left, outward', -half - 0.2, -2, 1.2],
    ['left, inward', -half - 0.2, 2, 2],
    ['about to cross the right edge', half - 0.01, 2, -1.2],
    ['well inside', 0, 2, 2],
  ])('turns back 0.6 of the speed into a side wall: %s', (_, side, vs, expected) => {
    const ball = airBall(cam, { d: 0.5, side }, { d: 0.5, s: vs })
    stepBall(ball, cam, DT)
    const v = localOf(cam, ball.vel)
    expect(v.s).toBeCloseTo(expected)
    expect(v.d).toBeCloseTo(0.5)
  })

  describe('exactly on a wall', () => {
    const flat = flatCam()
    const dt = 1 / 32,
      fall = -1 + 6.5 * dt

    it.each([
      ['far', startOn(-PLAY.far, -0.125), -4],
      ['near', startOn(-PLAY.near, 0.125), 4],
    ])('does not turn back a ball that only reaches the %s edge', (_, z, vz) => {
      const ball = airBall(flat, { d: 0, side: 0 })
      ball.pos.z = z
      ball.vel.set(0, 0, vz)
      stepBall(ball, flat, dt)
      expect(ball.vel.z).toBe(vz)
    })

    it('does not turn back a ball that only reaches the side edge', () => {
      const ball = airBall(flat, { d: 0.5, side: 0 })
      ball.pos.x = startOn(0.2, 0.125)
      ball.vel.set(4, 0, 0)
      stepBall(ball, flat, dt)
      expect(ball.vel.x).toBe(4)
    })

    it.each([
      ['far', 0, -PLAY.far],
      ['near', 0, -PLAY.near],
      ['side', 0.2, -0.5],
    ])('does not push back a ball resting on the %s edge', (_, x, z) => {
      const ball = airBall(flat, { d: 0, side: 0, y: BALL_R })
      ball.pos.set(x, BALL_R, z)
      stepBall(ball, flat, DT)
      expect(Math.hypot(ball.vel.x, ball.vel.z)).toBe(0)
    })

    it('lands only once it is below the floor', () => {
      const ball = airBall(flat, { d: 0, side: 0, y: startOn(BALL_R, -0.03125) })
      ball.vel.y = fall
      stepBall(ball, flat, dt)
      expect(ball.vel.y).toBe(-1)
    })

    it('rolls a ball that is just above the floor, and not one a little higher', () => {
      const ball = airBall(flat, { d: 0, side: 0, y: startOn(BALL_R + 1e-3, -0.03125) })
      ball.vel.set(0.5, fall, 0.3)
      stepBall(ball, flat, dt)
      expect(ball.rot.x).toBeCloseTo((0.3 / BALL_R) * dt)
    })

    it('lets a bounce of exactly 0.25 m/s stand', () => {
      const landing = exactly((v) => -v * TOYS.ball.bounce, 0.25, -0.25 / TOYS.ball.bounce)
      const ball = airBall(flat, { d: 0, side: 0, y: BALL_R + 0.001 })
      ball.vel.y = exactly((v) => v - 6.5 * dt, landing, landing + 6.5 * dt)
      stepBall(ball, flat, dt)
      expect(ball.vel.y).toBe(0.25)
    })
  })

  it.each([
    ['beyond the far edge', PLAY.far + 0.3, 0, -1, 0],
    ['before the near edge', PLAY.near - 0.3, 0, 1, 0],
    ['past the right edge', 0.5, half + 0.3, 0, -1],
    ['past the left edge', 0.5, -half - 0.3, 0, 1],
    ['out of the far right corner', PLAY.far + 0.3, 3, -1, -1],
    ['out of the near left corner', PLAY.near - 0.3, -3, 1, 1],
  ])('rolls a ball resting %s slowly back in', (_, d, side, inD, inS) => {
    const ball = airBall(cam, { d, side, y: BALL_R })
    stepBall(ball, cam, DT)
    const v = localOf(cam, ball.vel),
      l = Math.hypot(inD, inS)
    expect(v.d).toBeCloseTo((inD / l) * 3 * DT * floorDecay)
    expect(v.s).toBeCloseTo((inS / l) * 3 * DT * floorDecay)
  })

  it.each([
    [0.4, 0.45],
    [0.58, 0.6],
    [0.7, 0.7],
  ])('adds to a ball rolling in at %s m/s only up to 0.6 m/s', (speed, expected) => {
    const ball = airBall(cam, { d: PLAY.far + 0.3, side: 0, y: BALL_R }, { d: -speed })
    stepBall(ball, cam, DT)
    expect(localOf(cam, ball.vel).d).toBeCloseTo(-expected * floorDecay)
  })

  it.each([
    ['on the floor', BALL_R + 1e-3, -1],
    ['a little above it', BALL_R + 2e-3, 0],
  ])('pulls a ball outside back in only %s', (_, y, push) => {
    const ball = airBall(cam, { d: PLAY.far + 0.3, side: 0, y })
    stepBall(ball, cam, DT)
    const slowed = y < BALL_R + 1.5e-3 ? floorDecay : 1
    expect(localOf(cam, ball.vel).d).toBeCloseTo(push * 3 * DT * slowed)
  })

  it('bounces off the floor with the toy’s bounce, slowed by its friction', () => {
    const ball = airBall(cam, { d: 0.5, side: 0, y: BALL_R + 0.01 }, { d: 0.5, s: 0.3, y: -3 })
    stepBall(ball, cam, DT)
    expect(ball.pos.y).toBe(BALL_R)
    expect(ball.vel.y).toBeCloseTo((3 + 6.5 * DT) * TOYS.ball.bounce)
    const v = localOf(cam, ball.vel)
    expect(v.d).toBeCloseTo(0.5 * floorDecay)
    expect(v.s).toBeCloseTo(0.3 * floorDecay)
  })

  it('stops a bounce that would stay under 0.25 m/s', () => {
    const ball = airBall(cam, { d: 0.5, side: 0, y: BALL_R + 0.001 }, { y: -0.3 })
    stepBall(ball, cam, DT)
    expect(ball.vel.y).toBe(0)
  })

  it('does not turn a ball rising out of the floor', () => {
    const ball = airBall(cam, { d: 0.5, side: 0, y: BALL_R - 0.05 }, { y: 1 })
    stepBall(ball, cam, DT)
    expect(ball.vel.y).toBeCloseTo(1 - 6.5 * DT)
  })

  it('rolls the ball by the speed it has left on the floor, and not while it flies', () => {
    const rolling = airBall(cam, { d: 0.5, side: 0, y: BALL_R }, { d: 0.5, s: 0.3 })
    const { x, z } = rolling.vel.clone()
    stepBall(rolling, cam, DT)
    expect(rolling.rot.x).toBeCloseTo(((z * floorDecay) / BALL_R) * DT)
    expect(rolling.rot.z).toBeCloseTo(-((x * floorDecay) / BALL_R) * DT)
    const flying = airBall(cam, { d: 0.5, side: 0 }, { d: 0.5, s: 0.3 })
    stepBall(flying, cam, DT)
    expect(flying.rot.x).toBe(0)
    expect(flying.rot.z).toBe(0)
  })

  it('turns a bone by the spin it has left on the floor, and a ball not at all', () => {
    const bone = airBall(cam, { d: 0.5, side: 0, y: BALL_R }, {}, 'bone')
    bone.spin = 5
    stepBall(bone, cam, DT)
    const left = 5 * Math.exp(-TOYS.bone.friction * DT)
    expect(bone.spin).toBeCloseTo(left)
    expect(bone.yaw).toBeCloseTo(left * DT)
    const ball = airBall(cam, { d: 0.5, side: 0, y: BALL_R })
    ball.spin = 5
    stepBall(ball, cam, DT)
    expect(ball.yaw).toBe(0)
  })
})

const sphere = (x: number, y: number, z: number, r: number): Sphere => ({ x, y, z, r })
const FAR_AWAY = sphere(9, 5, 9, 0.1)
const bodyOfSpheres = (head: Sphere, chest = FAR_AWAY, rump = FAR_AWAY): Body => ({
  head,
  chest,
  rump,
})

describe('bounceOff, rule by rule', () => {
  const s = sphere(1, 0.6, 2, 0.3),
    reach = s.r + BALL_R
  const l = Math.hypot(0.3, 0.5, 0.8),
    n = new Vector3(0.3 / l, 0.5 / l, 0.8 / l)

  function inside(at: Sphere, vel: Vector3, from = n) {
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(at.x + from.x * 0.2, at.y + from.y * 0.2, at.z + from.z * 0.2)
    ball.vel.copy(vel)
    return ball
  }

  it('puts a ball on the surface of the sphere it is in and gives back half its speed into it', () => {
    const v = new Vector3(-0.5, -0.4, -0.3),
      ball = inside(s, v)
    expect(bounceOff(ball, [bodyOfSpheres(s)], -1)).toBe(true)
    expect(ball.pos.x).toBeCloseTo(s.x + n.x * reach)
    expect(ball.pos.y).toBeCloseTo(s.y + n.y * reach)
    expect(ball.pos.z).toBeCloseTo(s.z + n.z * reach)
    const into = v.dot(n)
    expect(ball.vel.x).toBeCloseTo(v.x - 1.5 * into * n.x)
    expect(ball.vel.y).toBeCloseTo(v.y - 1.5 * into * n.y)
    expect(ball.vel.z).toBeCloseTo(v.z - 1.5 * into * n.z)
  })

  it('lets a ball already moving out of the sphere keep its speed', () => {
    const ball = inside(s, new Vector3(0.15, 0.25, 0.4))
    bounceOff(ball, [bodyOfSpheres(s)], -1)
    expect(ball.vel.toArray()).toEqual([0.15, 0.25, 0.4])
  })

  it('gives up after three passes over the puppy', () => {
    const wedge = bodyOfSpheres(
      sphere(-0.037, 0.387, 0, 0.156),
      sphere(-0.078, 0.148, 0, 0.155),
      sphere(0.16, 0.318, 0, 0.181),
    )
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0.03, 0.194, 0)
    expect(bounceOff(ball, [wedge], -1)).toBe(true)
    expect(ball.pos.x).toBeCloseTo(0.1401, 3)
    expect(clearance(ball, [wedge])).toBeLessThan(-0.005)
  })

  it('picks the first of two spheres it is equally deep in', () => {
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0, 0.5, 0)
    bounceOff(ball, [bodyOfSpheres(sphere(0.1, 0.5, 0, 0.3), sphere(-0.1, 0.5, 0, 0.3))], -1)
    expect(ball.pos.x).toBeCloseTo(-0.1 - 0.375)
  })

  it('puts a ball at the very middle of a sphere on top of it', () => {
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(s.x, s.y, s.z)
    bounceOff(ball, [bodyOfSpheres(s)], -1)
    expect(ball.pos.toArray()).toEqual([s.x, s.y + reach, s.z])
  })

  it('pushes a ball a hair off the middle of a sphere out sideways, not on top', () => {
    const centred = sphere(0, 0.6, 0, 0.3),
      ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(1e-9, centred.y, 0)
    bounceOff(ball, [bodyOfSpheres(centred)], -1)
    expect(ball.pos.x).toBeCloseTo(reach)
    expect(ball.pos.y).toBeCloseTo(centred.y)
  })

  it('slides a ball pressed into the floor out along it, in the direction it was off the middle', () => {
    const low = sphere(1, 0.1, 0.5, 0.2),
      ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(1.04, BALL_R, 0.53)
    bounceOff(ball, [bodyOfSpheres(low)], -1)
    const side = Math.sqrt(0.275 ** 2 - (BALL_R - 0.1) ** 2)
    expect(ball.pos.x).toBeCloseTo(1 + 0.8 * side)
    expect(ball.pos.y).toBe(BALL_R)
    expect(ball.pos.z).toBeCloseTo(0.5 + 0.6 * side)
  })

  it('slides a ball pressed into the floor right under a sphere’s middle out along it', () => {
    const low = sphere(0, 0.2, 0, 0.2),
      ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0, 0.1, 0)
    bounceOff(ball, [bodyOfSpheres(low)], -1)
    expect(ball.pos.x).toBeCloseTo(Math.sqrt(0.275 ** 2 - 0.125 ** 2))
    expect(ball.pos.y).toBe(BALL_R)
    expect(ball.pos.z).toBe(0)
  })
})

describe('rollOut, rule by rule', () => {
  const cam = fitCamera(createCamera(), 1),
    flat = flatCam(),
    wide = flatCam(0.5)
  const roll = 1 / TOYS.ball.friction

  function rollFrom(
    c: FixedCamera,
    at: [number, number],
    chest: [number, number],
    rump: [number, number] = [9, 9],
  ) {
    const ball: BallState = { ...createBall(), state: 'air', hemmedT: 1 }
    ball.pos.set(at[0], BALL_R, at[1])
    const body = bodyOfSpheres(
      sphere(at[0], BALL_R, at[1], 0.05),
      sphere(chest[0], BALL_R, chest[1], 0.001),
      sphere(rump[0], BALL_R, rump[1], 0.001),
    )
    return { ball, rolled: rollOut(ball, [body], -1, c, DT) }
  }

  /** The unit floor direction at local angle (`d`, `s`) in the play area's own frame. */
  const world = (c: FixedCamera, d: number, side: number) => {
    const { fx, fz } = playAxes(c)
    return [d * fx - side * fz, d * fz + side * fx] as const
  }

  /** Rolls from (`d`, `side`) away from a chest laid 0.125 behind it along local (`ad`, `as`). */
  function rollAway(c: FixedCamera, d: number, side: number, ad: number, as: number) {
    const [x, z] = playWorld(c, d, side),
      [ux, uz] = world(c, ad, as)
    return { ...rollFrom(c, [x, z], [x - ux * 0.125, z - uz * 0.125]), x, z }
  }

  const towardsMiddle = (c: FixedCamera, x: number, z: number) => {
    const [mx, mz] = playWorld(c, (PLAY.near + PLAY.far) / 2, 0),
      l = Math.hypot(mx - x, mz - z)
    return [(mx - x) / l, (mz - z) / l] as const
  }

  it('rolls out straight away from the chest at 1 m/s', () => {
    const { ball, rolled, x, z } = rollAway(cam, 0.5, 0.1, 0.6, 0.8)
    const [ux, uz] = world(cam, 0.6, 0.8)
    expect(rolled).toBe(true)
    expect(ball.hemmedT).toBe(0)
    expect(ball.vel.x).toBeCloseTo(ux)
    expect(ball.vel.y).toBe(0)
    expect(ball.vel.z).toBeCloseTo(uz)
    expect([x, z]).toEqual([ball.pos.x, ball.pos.z])
  })

  it('slants towards the middle when straight away runs out of the play area', () => {
    const { ball, x, z } = rollAway(cam, 1.55, 0.3, 1, 0)
    const [ax, az] = world(cam, 1, 0),
      [cx, cz] = towardsMiddle(cam, x, z),
      l = Math.hypot(ax + cx, az + cz)
    expect(ball.vel.x).toBeCloseTo((ax + cx) / l)
    expect(ball.vel.z).toBeCloseTo((az + cz) / l)
  })

  it.each([
    ['the far edge', PLAY.far - 0.15, 0, 1, 0],
    ['the near edge', PLAY.near + 0.15, 0, -1, 0],
    ['the side edge', 0.575, playHalf(cam, 0.575) - 0.05, 0, 1],
  ])('rolls straight to the middle when both ways run out at %s', (_, d, side, ad, as) => {
    const { ball, x, z } = rollAway(cam, d, side, ad, as)
    const [cx, cz] = towardsMiddle(cam, x, z)
    expect(ball.vel.x).toBeCloseTo(cx)
    expect(ball.vel.z).toBeCloseTo(cz)
  })

  it.each([
    ['sideways', 0.3, 'slant'],
    ['forwards', 0.5, 'middle'],
  ] as const)('measures a slant that is %s by its own length', (_, d, expected) => {
    const x = -0.9,
      z = d === 0.3 ? 0.3 : 0.5,
      eps = d === 0.3 ? -0.6 : -0.3
    const [cx, cz] = towardsMiddle(wide, x, z)
    const turn = Math.atan2(-cz, -cx) + eps,
      ax = Math.cos(turn),
      az = Math.sin(turn)
    const { ball } = rollFrom(wide, [x, z], [x - ax * 0.125, z - az * 0.125])
    const l = Math.hypot(ax + cx, az + cz)
    const [ux, uz] = expected === 'slant' ? [(ax + cx) / l, (az + cz) / l] : [cx, cz]
    expect(ball.vel.x).toBeCloseTo(ux)
    expect(ball.vel.z).toBeCloseTo(uz)
  })

  it('stays put when there is nowhere to roll and it is already in the middle', () => {
    const { ball, rolled } = rollFrom(flat, [0, -0.575], [-0.125, -0.575])
    expect(rolled).toBe(true)
    expect(ball.vel.toArray()).toEqual([0, 0, 0])
  })

  describe('exactly at the edge of the play area', () => {
    it.each([
      ['far', -PLAY.far, -roll, -1],
      ['near', -PLAY.near, roll, 1],
    ])('rolls out to land on the %s edge', (_, edge, delta, uz) => {
      const z = startOn(edge, delta)
      const { ball } = rollFrom(flat, [0, z], [0, z - uz * 0.125])
      expect(ball.vel.toArray()).toEqual([0, 0, uz])
    })

    it('rolls out to land on the side edge', () => {
      const x = startOn(0.2, roll)
      const { ball } = rollFrom(flat, [x, -0.3], [x - 0.125, -0.3])
      expect(ball.vel.x).toBe(1)
      expect(ball.vel.z).toBe(0)
    })
  })

  describe('with the ball right under the chest', () => {
    it('rolls away from the rump instead', () => {
      const { ball } = rollFrom(wide, [0, 0], [0, 0], [0, 0.125])
      expect(ball.vel.toArray()).toEqual([0, 0, -1])
    })

    it('rolls away from a chest 1 mm off, and not from the rump', () => {
      const { ball } = rollFrom(wide, [0, 0], [-1e-3, 0], [0, 0.125])
      expect(ball.vel.toArray()).toEqual([1, 0, 0])
    })

    it('slants from the rump as it would from the chest', () => {
      const [x, z] = playWorld(cam, 1.55, 0.3),
        [fx, fz] = world(cam, 1, 0)
      const { ball } = rollFrom(cam, [x, z], [x, z], [x - fx * 0.125, z - fz * 0.125])
      const [cx, cz] = towardsMiddle(cam, x, z),
        l = Math.hypot(fx + cx, fz + cz)
      expect(ball.vel.x).toBeCloseTo((fx + cx) / l)
      expect(ball.vel.z).toBeCloseTo((fz + cz) / l)
    })

    it.each([
      ['over the rump too', [0, 0]],
      ['a micron off the rump', [0, -1e-6]],
    ] as const)('rolls along +x when it is %s', (_, rump) => {
      const { ball } = rollFrom(wide, [0, 0], [0, 0], [...rump])
      expect(ball.vel.toArray()).toEqual([1, 0, 0])
    })
  })

  describe('which puppy hems it in', () => {
    const lyingAt = (x: number, chestX: number): Body =>
      bodyOfSpheres(sphere(x, BALL_R, 0, 0.04), sphere(chestX, BALL_R, 0, 0.001))

    it.each([
      ['the first of two equally near', [lyingAt(0.125, 0.5), lyingAt(-0.125, -0.5)], -1],
      ['the nearer, though listed second', [lyingAt(0.13, 0.5), lyingAt(-0.12, -0.5)], 1],
      ['the nearer, though listed first', [lyingAt(0.12, 0.5), lyingAt(-0.13, -0.5)], -1],
    ])('rolls away from %s', (_, bodies, expected) => {
      const ball: BallState = { ...createBall(), state: 'air', hemmedT: 1 }
      ball.pos.set(0, BALL_R, 0)
      expect(rollOut(ball, bodies, -1, wide, DT)).toBe(true)
      expect(ball.vel.x).toBe(expected)
    })
  })

  describe('whether it counts as lying against a sphere', () => {
    const r = 0.2

    function hemmed(h: number, s: { y: number; r: number }, y = BALL_R) {
      const ball: BallState = { ...createBall(), state: 'air', hemmedT: 1 }
      ball.pos.set(0, y, 0)
      return rollOut(ball, [bodyOfSpheres(sphere(h, s.y, 0, s.r))], -1, wide, DT)
    }

    it.each([
      ['less than 2 cm from it', r + BALL_R + 0.015, true],
      ['more than 2 cm from it', r + BALL_R + 0.03, false],
      ['in it', 0.1, true],
    ])('%s', (_, h, expected) => {
      expect(hemmed(h, { y: BALL_R, r })).toBe(expected)
    })

    it('measures the gap from the sphere’s middle, not from the floor', () => {
      expect(hemmed(0.2, { y: 0.2, r: 0.15 })).toBe(true)
    })

    it.each([
      ['under a low sphere, close to its middle', 0.3, 0.6, 0.3, true],
      ['under a low sphere, at the very edge of its reach', 0.375, 0.6, 0.3, false],
      ['under a sphere with room for a mouth', 0.3, 0.9, 0.3, false],
      ['under a sphere with its underside at the mouth’s reach', 0.2, 0.6, 0.25, false],
      [
        'beside a sphere sunk in the floor, with the ball above its middle',
        0.37,
        -0.125,
        0.3,
        false,
      ],
    ])('%s', (_, h, y, radius, expected) => {
      expect(hemmed(h, { y, r: radius })).toBe(expected)
    })
  })

  describe('when it is left alone', () => {
    function lying(set: (ball: BallState) => void) {
      const ball: BallState = { ...createBall(), state: 'air', hemmedT: 0.4 }
      ball.pos.set(0, BALL_R, 0)
      set(ball)
      const body = bodyOfSpheres(sphere(0, ball.pos.y, 0, 0.05))
      return { ball, rolled: rollOut(ball, [body], -1, wide, 0.2) }
    }

    it.each([
      ['not in the air', (b: BallState) => (b.state = 'hand')],
      ['moving at 5 cm/s', (b: BallState) => b.vel.set(0.05, 0, 0)],
      ['above the floor', (b: BallState) => (b.pos.y = BALL_R + 0.011)],
    ])('forgets a ball that is %s', (_, set) => {
      const { ball, rolled } = lying(set)
      expect(rolled).toBe(false)
      expect(ball.hemmedT).toBe(0)
    })

    it('keeps a ball 1 cm above the floor hemmed', () => {
      const { rolled } = lying((b) => (b.pos.y = BALL_R + 0.01))
      expect(rolled).toBe(true)
    })

    it('waits half a second before it rolls it out', () => {
      const ball: BallState = { ...createBall(), state: 'air', hemmedT: 0.25 }
      ball.pos.set(0, BALL_R, 0)
      const body = bodyOfSpheres(sphere(0, BALL_R, 0, 0.05))
      expect(rollOut(ball, [body], -1, wide, 0.2)).toBe(false)
      expect(ball.hemmedT).toBeCloseTo(0.45)
      expect(rollOut(ball, [body], -1, wide, 0.05)).toBe(true)
    })
  })
})
