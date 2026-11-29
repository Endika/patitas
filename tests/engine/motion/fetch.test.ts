// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { BREEDS } from '@/domain/breeds'
import type { Vec3 } from '@/engine/math'
import {
  createFetchState,
  pursueBall,
  stepFetch,
  type FetchCtx,
  type FetchState,
  type FetchTask,
} from '@/engine/motion/fetch'
import { legRigs } from '@/engine/motion/ik'
import {
  createLegStates,
  createMotionState,
  goTo,
  stepLocomotion,
  type MotionState,
} from '@/engine/motion/locomotion'
import { stepPoses } from '@/engine/motion/poses'
import { anatomy } from '@/engine/puppy/anatomy'
import { BALL_R, createBall, stepBall, type BallState } from '@/engine/room/ball'
import {
  cameraPosition,
  clampPlay,
  createCamera,
  fitCamera,
  playAxes,
  playLocal,
  playWorld,
} from '@/engine/room/camera'
import { bodyOf, bodyShape, createBody } from '@/engine/room/bodies'
import { separate } from '@/engine/room/crowd'
import { computeSpots, inMud } from '@/engine/room/furniture'

const A = anatomy(BREEDS.dorado)
const DT = 1 / 60

describe('stepFetch', () => {
  it('chases, grabs, brings back and drops the ball in front of the camera', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const m = createMotionState()
    const legs = createLegStates(legRigs(A), m)
    const reach = A.tongue[2] - 0.12
    const mouthWorld = (out: Vec3) =>
      out.set(
        m.pos.x + Math.sin(m.heading) * reach,
        A.tongue[1],
        m.pos.z + Math.cos(m.heading) * reach,
      )
    const ctx: FetchCtx = {
      reach,
      cam,
      mouthWorld,
      mood: { happy: 0.5 },
      energy: 0.5,
      random: () => 0.9,
    }
    const ball: BallState = { ...createBall(), state: 'air' }
    const { fx, fz } = playLocal(cam, 0, 0)
    ball.pos.set(cam.target.x + fx * 0.9 + fz * 0.2, BALL_R, cam.target.z + fz * 0.9 - fx * 0.2)
    const f: FetchState = { ...createFetchState(), task: 'chase' }

    const tasks: FetchTask[] = [f.task]
    let grabbed = 0,
      dropped = 0
    for (let n = 0; n < 60 * 20 && !(f.task === 'free' && dropped); n++) {
      const ev = stepFetch(f, m, ball, ctx, DT)
      if (ev.grabbed) grabbed++
      if (ev.dropped) dropped++
      if (ball.state === 'mouth') expect(ball.pos.distanceTo(mouthWorld(m.pos.clone()))).toBe(0)
      stepPoses(m, DT)
      stepLocomotion(m, legs, DT)
      stepBall(ball, cam, DT)
      if (tasks.at(-1) !== f.task) tasks.push(f.task)
    }
    for (let n = 0; n < 60 * 4; n++) stepBall(ball, cam, DT)

    expect(tasks).toEqual(['chase', 'grab', 'return', 'present', 'free'])
    expect([grabbed, dropped]).toEqual([1, 1])
    expect(ball.state).toBe('air')
    expect(ball.pos.y).toBeCloseTo(BALL_R)
    expect(playLocal(cam, ball.pos.x, ball.pos.z).d).toBeLessThan(0)
  })

  it('gives up the chase when the ball is no longer loose', () => {
    const cam = fitCamera(createCamera(), 1)
    const m = createMotionState()
    const ball = createBall()
    ball.state = 'hand'
    const f = createFetchState()
    f.task = 'chase'
    stepFetch(
      f,
      m,
      ball,
      { reach: 0.2, cam, mouthWorld: (o) => o, mood: { happy: 0.5 }, energy: 0 },
      DT,
    )
    expect(f.task).toBe('free')
  })

  it('resets the sit and bow goals every tick', () => {
    const cam = fitCamera(createCamera(), 1)
    const m = createMotionState()
    m.sitGoal = 1
    m.bowGoal = 1
    const f = createFetchState()
    stepFetch(
      f,
      m,
      createBall(),
      { reach: 0.2, cam, mouthWorld: (o) => o, mood: { happy: 0.5 }, energy: 0 },
      DT,
    )
    expect([m.sitGoal, m.bowGoal]).toEqual([0, 0])
  })
})

describe('holding the ball', () => {
  const cam = fitCamera(createCamera(), 1)
  const ctx = (mouthWorld: (o: Vec3) => Vec3): FetchCtx => ({
    reach: 0.2,
    cam,
    mouthWorld,
    mood: { happy: 0.5 },
    energy: 0,
  })

  it('only the puppy that grabbed the ball keeps it at its mouth', () => {
    const ball: BallState = { ...createBall(), state: 'air' }
    const holder: FetchState = { ...createFetchState(), task: 'grab' }
    const other = createFetchState()
    stepFetch(
      holder,
      createMotionState(),
      ball,
      ctx((o) => o.set(1, 0.3, 1)),
      0.5,
    )
    expect([ball.state, holder.holding]).toEqual(['mouth', true])

    stepFetch(
      other,
      createMotionState(),
      ball,
      ctx((o) => o.set(-1, 0.3, -1)),
      DT,
    )
    expect(other.holding).toBe(false)
    expect(ball.pos.toArray()).toEqual([1, 0.3, 1])
  })

  it('a chaser beaten to the ball gives up and watches it until it rests', () => {
    const ball: BallState = { ...createBall(), state: 'mouth' }
    const f: FetchState = { ...createFetchState(), task: 'chase' }
    const m = createMotionState()
    stepFetch(
      f,
      m,
      ball,
      ctx((o) => o),
      DT,
    )
    expect([f.task, f.watch]).toEqual(['free', true])

    ball.state = 'air'
    ball.vel.set(0.4, 0, 0)
    stepFetch(
      f,
      m,
      ball,
      ctx((o) => o),
      DT,
    )
    expect(f.watch).toBe(true)
    ball.vel.set(0, 0, 0)
    ball.pos.y = BALL_R
    stepFetch(
      f,
      m,
      ball,
      ctx((o) => o),
      DT,
    )
    expect(f.watch).toBe(false)
  })
})

describe('a ball in the mud', () => {
  it('the chaser picks it up and walks out through the puddle, then brings it', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const spots = computeSpots(cam, 1)
    const m = createMotionState()
    m.pos.set(0.12, 0, -0.12)
    const legs = createLegStates(legRigs(A), m)
    const reach = A.tongue[2] - 0.12
    const ball: BallState = { ...createBall(), state: 'air' }
    const [bx, bz] = clampPlay(cam, spots.mud.center.x, spots.mud.center.z)
    ball.pos.set(bx, BALL_R, bz)
    const f: FetchState = { ...createFetchState(), task: 'chase' }
    const ctx: FetchCtx = {
      reach,
      cam,
      mouthWorld: (out) =>
        out.set(
          m.pos.x + Math.sin(m.heading) * reach,
          A.tongue[1],
          m.pos.z + Math.cos(m.heading) * reach,
        ),
      mood: { happy: 0.5 },
      energy: 0.5,
      random: () => 0.9,
      wade: (x, z) => (inMud(spots, x, z) > 0 ? spots.mud.center : null),
    }
    const tasks: FetchTask[] = [f.task]
    let deepest = 0
    for (let n = 0; n < 60 * 20 && f.task !== 'present'; n++) {
      stepFetch(f, m, ball, ctx, DT)
      stepPoses(m, DT)
      stepLocomotion(m, legs, DT)
      if (f.holding) deepest = Math.max(deepest, inMud(spots, m.pos.x, m.pos.z))
      if (tasks.at(-1) !== f.task) tasks.push(f.task)
    }
    expect(tasks).toEqual(['chase', 'grab', 'return', 'present'])
    expect(deepest).toBeGreaterThan(0.8)
    expect(f.holding).toBe(true)
  })

  it('a ball out of the mud comes straight back', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const m = createMotionState()
    const f: FetchState = { ...createFetchState(), task: 'grab', taskT: 0.6 }
    const ball: BallState = { ...createBall(), state: 'mouth' }
    f.holding = true
    let asked = 0
    stepFetch(
      f,
      m,
      ball,
      {
        reach: 0.5,
        cam,
        mouthWorld: (out) => out,
        mood: { happy: 0.5 },
        energy: 0.5,
        wade: () => (asked++, null),
      },
      0.1,
    )
    expect([f.task, asked]).toEqual(['return', 1])
    expect(Math.hypot(m.goal!.x - f.drop.x, m.goal!.z - f.drop.z)).toBeLessThan(1e-9)
  })
})

describe('stepFetch when the chase is held up', () => {
  it('asks for the way after 3 s without getting nearer, then gives up at 8 s and sits', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const m = createMotionState()
    const legs = createLegStates(legRigs(A), m)
    const reach = A.tongue[2] - 0.12
    const ctx: FetchCtx = {
      reach,
      cam,
      mouthWorld: (out: Vec3) => out.set(m.pos.x, A.tongue[1], m.pos.z),
      mood: { happy: 0.5 },
      energy: 0.5,
      random: () => 0.9,
    }
    const ball: BallState = { ...createBall(), state: 'air' }
    const { fx, fz } = playLocal(cam, 0, 0)
    ball.pos.set(cam.target.x + fx * 1.2, BALL_R, cam.target.z + fz * 1.2)
    const at = ball.pos.clone()
    const f: FetchState = { ...createFetchState(), task: 'chase' }
    const blocked: number[] = []
    let gaveUp = Infinity
    for (let n = 0; n < 60 * 10 && gaveUp === Infinity; n++) {
      if (stepFetch(f, m, ball, ctx, DT).blocked) blocked.push(n * DT)
      if (f.task !== 'chase') gaveUp = n * DT
      stepPoses(m, DT)
      stepLocomotion(m, legs, DT)
      // Something it cannot get past holds it where it started
      m.pos.set(0, 0, 0)
    }
    expect(blocked).toHaveLength(1)
    expect(blocked[0]).toBeCloseTo(3, 1)
    expect(gaveUp).toBeCloseTo(8, 1)
    expect(f.task).toBe('free')
    expect(m.pose).toBe('sit')
    expect(m.goal).toBeNull()
    expect(m.face).not.toBeNull()
    expect(ball.state).toBe('air')
    expect(ball.pos.distanceTo(at)).toBe(0)

    // It sits for a while, then stands again
    let stood = Infinity
    for (let n = 0; n < 60 * 7 && stood === Infinity; n++) {
      stepFetch(f, m, ball, ctx, DT)
      stepPoses(m, DT)
      stepLocomotion(m, legs, DT)
      if (m.pose === 'stand') stood = n * DT
    }
    expect(stood).toBeCloseTo(5, 1)

    // The next throw watches the chase afresh: no call for the way straight off
    f.task = 'chase'
    f.taskT = 0
    expect(stepFetch(f, m, ball, ctx, DT).blocked).toBeUndefined()
    expect(f.stuckT).toBe(0)
    expect(f.nearest).toBeCloseTo(Math.hypot(ball.pos.x - m.pos.x, ball.pos.z - m.pos.z))
  })

  it('brings the ball back as near as it got when held up on the way', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const m = createMotionState()
    const legs = createLegStates(legRigs(A), m)
    const ctx: FetchCtx = {
      reach: 0.5,
      cam,
      mouthWorld: (out: Vec3) => out.set(m.pos.x, 0.5, m.pos.z),
      mood: { happy: 0.5 },
      energy: 0.5,
    }
    const ball: BallState = { ...createBall(), state: 'mouth' }
    const { fx, fz } = playLocal(cam, 0, 0)
    m.pos.set(cam.target.x + fx * 1.2, 0, cam.target.z + fz * 1.2)
    const start = m.pos.clone()
    const f: FetchState = { ...createFetchState(), task: 'grab', taskT: 0.6, holding: true }
    const tasks: FetchTask[] = []
    for (let n = 0; n < 60 * 6; n++) {
      stepFetch(f, m, ball, ctx, DT)
      if (tasks.at(-1) !== f.task) tasks.push(f.task)
      stepPoses(m, DT)
      stepLocomotion(m, legs, DT)
      m.pos.copy(start)
    }
    expect(tasks.slice(0, 3)).toEqual(['grab', 'return', 'present'])
  })

  it('keeps chasing, and asks nothing, while it gets nearer', () => {
    const cam = fitCamera(createCamera(), 0.46)
    const m = createMotionState()
    const ctx: FetchCtx = {
      reach: 0.5,
      cam,
      mouthWorld: (out: Vec3) => out.copy(m.pos),
      mood: { happy: 0.5 },
      energy: 0.5,
    }
    const ball: BallState = { ...createBall(), state: 'air' }
    ball.pos.set(0, BALL_R, 5)
    const f: FetchState = { ...createFetchState(), task: 'chase' }
    for (let n = 0; n < 60 * 9; n++) {
      expect(stepFetch(f, m, ball, ctx, DT).blocked).toBeUndefined()
      m.pos.z += 0.4 * DT
    }
    expect(f.task).toBe('chase')
  })
})

describe('pursueBall', () => {
  const SHAPE = bodyShape(A)
  const cam = fitCamera(createCamera(), 0.46)
  const clamp = (x: number, z: number) => clampPlay(cam, x, z)
  /** One bringing the ball back from far off, the other left watching beside it. */
  const setUp = () => {
    const ms = [createMotionState(), createMotionState()]
    const legs = ms.map((m) => createLegStates(legRigs(A), m))
    const [x, z] = playWorld(cam, 1.4, -0.2)
    ms[0]!.pos.set(x, 0, z)
    ms[1]!.pos.set(x + 0.9, 0, z + 0.3)
    const fs: FetchState[] = [
      { ...createFetchState(), task: 'return', holding: true },
      { ...createFetchState(), watch: true },
    ]
    const ball: BallState = { ...createBall(), state: 'mouth' }
    fs[0]!.drop.set(cam.target.x, 0, cam.target.z)
    goTo(ms[0]!, cam.target.x, cam.target.z, { happy: 0.5, energy: 0.5, gait: 'trot', clamp })
    return { ms, legs, fs, ball }
  }
  const play = (
    s: ReturnType<typeof setUp>,
    energies: number[],
    random: () => number,
    secs = 5,
    free = [true, true],
    alone = false,
  ) => {
    let closest = Infinity
    for (let n = 0; n < secs / DT; n++) {
      for (const f of s.fs) f.taskT += DT
      // Alone, the one bringing the ball has left the room
      const fs = alone ? s.fs.slice(1) : s.fs,
        ms = alone ? s.ms.slice(1) : s.ms
      pursueBall(fs, ms, energies, free, s.ball, cam, random)
      if (s.fs[1]!.holding && !swapped) {
        swapped = true
        const mouth = (m: MotionState) => [
          m.pos.x + Math.sin(m.heading) * 0.41,
          m.pos.z + Math.cos(m.heading) * 0.41,
        ]
        const [ax, az] = mouth(s.ms[0]!),
          [bx, bz] = mouth(s.ms[1]!)
        jump = Math.hypot(ax! - bx!, az! - bz!)
      }
      s.ms.forEach((m, i) => {
        stepPoses(m, DT)
        stepLocomotion(m, s.legs[i]!, DT)
      })
      // As the room does: the bodies kept apart
      const bodies = s.ms.map((m) => bodyOf(m.pos, m.heading, m.pose, SHAPE, createBody()))
      separate(s.ms, bodies, undefined, null, DT)
      const [a, b] = s.ms as [MotionState, MotionState]
      closest = Math.min(closest, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z))
    }
    return { closest, jump }
  }
  let swapped = false,
    jump = NaN

  it('a playful one runs up beside the one bringing the ball and takes it, once a throw', () => {
    const s = setUp()
    swapped = false
    const { closest, jump: across } = play(s, [0.5, 1], () => 0)
    // Beside it, not in it: bodies side by side only touch at 0.33
    expect(closest).toBeGreaterThan(0.33)
    // Mouth to mouth: the ball does not leap from one to the other
    expect(across).toBeLessThan(0.6)
    expect(s.ball.stolen).toBe(true)
    expect([s.fs[0]!.holding, s.fs[1]!.holding]).toEqual([false, true])
    expect([s.fs[0]!.task, s.fs[1]!.task]).toEqual(['free', 'return'])
    expect(s.fs[0]!.watch).toBe(true)
    // Not taken back: one theft a throw
    play(s, [1, 0.5], () => 0, 2)
    expect(s.fs[1]!.holding).toBe(true)
  })

  it('it tries once and, unlucky, lets it go', () => {
    const s = setUp()
    play(s, [0.5, 1], () => 0.99)
    expect(s.ball.stolen).toBe(true)
    expect([s.fs[0]!.holding, s.fs[1]!.task]).toEqual([true, 'free'])
  })

  it('held for its bath, or left alone in the room, it gives the chase up', () => {
    for (const how of ['held', 'alone'] as const) {
      const s = setUp()
      play(s, [0.5, 1], () => 0.99, 0.3)
      expect(s.fs[1]!.task).toBe('pursue')
      if (how === 'held') play(s, [0.5, 1], () => 0.99, 0.1, [true, false])
      else play(s, [1], () => 0.99, 0.1, [true], true)
      expect(s.fs[1]!.task).toBe('free')
    }
  })

  it('one with little energy does not go after it', () => {
    const s = setUp()
    play(s, [0.5, 0.3], () => 0)
    expect(s.fs[1]!.task).toBe('free')
    expect(s.ball.stolen).toBe(false)
  })
})

describe('stepFetch, rule by rule', () => {
  const cam = fitCamera(createCamera(), 0.46)
  const axes = playAxes(cam)
  const dropAt = [cam.target.x - axes.fx * 0.45, cam.target.z - axes.fz * 0.45]
  const turnedCam = fitCamera({ ...createCamera(), az: 1.2 }, 0.46)
  const facing = (m: MotionState, c: typeof cam) => {
    const at = cameraPosition(c)
    return Math.atan2(at.x - m.pos.x, at.z - m.pos.z)
  }

  const setup = (
    task: FetchTask,
    over: Partial<FetchState> = {},
    state: BallState['state'] = 'air',
    ctxOver: Partial<FetchCtx> = {},
  ) => {
    const f: FetchState = { ...createFetchState(), task, taskT: 1, ...over }
    const m = createMotionState()
    const ball: BallState = { ...createBall(), state }
    const ctx: FetchCtx = {
      reach: 0.2,
      cam,
      mouthWorld: (out) => out.set(0.3, 0.3, 0.2),
      mood: { happy: 0.5 },
      energy: 0,
      random: () => 0.9,
      ...ctxOver,
    }
    return { f, m, ball, ctx, step: (dt: number) => stepFetch(f, m, ball, ctx, dt) }
  }

  it('cheers up while it waits, never past 1, and bows in time', () => {
    const s = setup('wait')
    s.step(1)
    expect(s.ctx.mood.happy).toBeCloseTo(0.56)
    const glad = setup('wait', {}, 'air', { mood: { happy: 0.99 } })
    glad.step(1)
    expect(glad.ctx.mood.happy).toBe(1)
  })

  it.each([
    ['up', 0.5, 0.5, 1],
    ['down', 2, 0.5, 0],
    ['not past 0.1 of the swing', 0, Math.asin(0.1) / 1.4, 0],
  ])('bows %s', (_label, taskT, dt, bow) => {
    expect(Math.sin((Math.asin(0.1) / 1.4) * 1.4)).toBe(0.1)
    const s = setup('wait', { taskT })
    s.step(dt)
    expect(s.m.bowGoal).toBe(bow)
  })

  it.each([
    ['a ball still moving', 'free', 'air', [0.4, 0, 0], BALL_R, true],
    ['a ball moving at exactly the resting speed', 'free', 'air', [0.05, 0, 0], BALL_R, true],
    ['a ball well above the floor', 'free', 'air', [0, 0, 0], 1, true],
    ['a ball exactly at the resting height', 'free', 'air', [0, 0, 0], BALL_R + 0.01, true],
    ['a ball in a mouth', 'free', 'mouth', [0, 0, 0], BALL_R, true],
    ['a ball at rest', 'free', 'air', [0, 0, 0], BALL_R, false],
    ['a ball put away', 'free', 'none', [0, 0, 0], 1, false],
    ['a ball in the hand', 'free', 'hand', [0, 0, 0], 1, false],
    ['a ball, once it has something else to do', 'present', 'air', [0.4, 0, 0], 1, false],
  ] as const)('keeps its eyes on %s: %s', (_label, task, state, vel, y, watching) => {
    const s = setup(task, { watch: true }, state)
    s.ball.vel.fromArray(vel)
    s.ball.pos.y = y
    s.step(0.1)
    expect(s.f.watch).toBe(watching)
  })

  it('lets go of a ball that is no longer in its mouth', () => {
    const s = setup('free', { holding: true })
    s.step(0.1)
    expect(s.f.holding).toBe(false)
  })

  it.each([
    ['in another mouth', 'mouth', true],
    ['in the hand', 'hand', false],
    ['put away', 'none', false],
  ] as const)('a chaser to whom the ball is %s watches it: %s', (_label, state, watching) => {
    const s = setup('chase', {}, state)
    s.step(0.1)
    expect([s.f.task, s.f.watch]).toEqual(['free', watching])
  })

  it.each([
    ['no nearer', 1, 1, 1, 0.5, 1.5, undefined],
    ['nearer, but by exactly 0.05', 1, 1, 1 - 0.05, 0.5, 1.5, undefined],
    ['nearer by more than 0.05', 1, 1, 0.9, 0.5, 0, undefined],
    ['at the very start of the chase', 0.5, 2, 1, 0.5, 0, undefined, 0],
    ['just before 3 s', 1, 2.5, 1, 0.5, 3, true],
    ['already at 3 s', 1, 3, 1, 0.5, 3.5, undefined],
  ] as const)(
    'watches a chase that got %s',
    (_label, nearest, stuckT, z, dt, stuck, blocked, taskT: number = 1) => {
      const s = setup('chase', { nearest, stuckT, taskT })
      s.ball.pos.set(0, BALL_R, z)
      const ev = s.step(dt)
      expect([s.f.stuckT, ev.blocked]).toEqual([stuck, blocked])
    },
  )

  it('gives up exactly at 8 s without getting nearer: it sits, looks to the camera and says so', () => {
    const s = setup('chase', { nearest: 1, stuckT: 7.5 }, 'air', { cam: turnedCam })
    s.m.pos.set(0.3, 0, 0.1)
    s.ball.pos.set(0.3, BALL_R, 1.1)
    const ev = s.step(0.5)
    expect([s.f.task, s.f.taskT, s.m.pose, ev.gaveUp]).toEqual(['free', 0, 'sit', true])
    expect(s.m.face).toBeCloseTo(facing(s.m, turnedCam))
    const short = setup('chase', { nearest: 1, stuckT: 7.25 })
    short.ball.pos.set(0, BALL_R, 1)
    expect(short.step(0.5).gaveUp).toBeUndefined()
  })

  it.each([
    ['far away', 0.9, 'hop'],
    ['exactly 0.8 away', 0.8, 'trot'],
    ['not far', 0.5, 'trot'],
  ] as const)('runs at the ball, hopping only from beyond 0.8: %s', (_label, z, gait) => {
    const s = setup('chase')
    s.ball.pos.set(0, BALL_R, z)
    s.step(0.1)
    expect(s.m.next).toBe(gait)
  })

  it('runs to where its mouth reaches the ball, with the random it was given', () => {
    const random = vi.fn(() => 0.9)
    const s = setup('chase', {}, 'air', { random })
    s.m.pos.set(0.3, 0, 0.1)
    s.ball.pos.set(0, BALL_R, 0.5)
    s.step(0.1)
    const [x, z] = clampPlay(cam, 0.12, 0.34)
    expect([s.m.goal!.x, s.m.goal!.z]).toEqual([x, z])
    expect(random).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['near, slow and low', [0.1, 0.15], 0, BALL_R, 'grab'],
    ['exactly at its reach and 0.08', [0, 0.2 + 0.08], 0, BALL_R, 'chase'],
    ['moving fast', [0, 0.2], 0.9, BALL_R, 'chase'],
    ['moving slowly', [0, 0.2], 0.89, BALL_R, 'grab'],
    ['in the air', [0, 0.2], 0, BALL_R + 0.03, 'chase'],
    ['just off the floor', [0, 0.2], 0, BALL_R + 0.02, 'grab'],
  ] as const)('goes for the ball %s: %s', (_label, [x, z], speed, y, task) => {
    const s = setup('chase')
    s.ball.pos.set(x, y, z)
    s.ball.vel.set(speed, 0, 0)
    s.step(0.1)
    expect(s.f.task).toBe(task)
    if (task === 'grab') {
      expect([s.f.taskT, s.m.goal]).toEqual([0, null])
      expect(s.m.face).toBeCloseTo(Math.atan2(x, z))
    }
  })

  it('grabs the ball once 0.4 s have gone by, and not before', () => {
    const early = setup('grab', { taskT: 0.3 })
    early.step(0.1)
    expect([early.ball.state, early.f.holding]).toEqual(['air', false])
    const s = setup('grab', { taskT: 0.4 })
    s.ball.vel.set(1, 2, 3)
    const ev = s.step(0.1)
    expect([s.ball.state, s.ball.vel.length(), s.f.holding, ev.grabbed]).toEqual([
      'mouth',
      0,
      true,
      true,
    ])
  })

  it.each([
    ['not yet looking', 0.2, 'hand', false, 'grab', false],
    ['finding the ball taken, at exactly 0.4 s', 0.3, 'mouth', false, 'grab', false],
    ['finding the ball in another mouth', 0.4, 'mouth', false, 'free', true],
    ['finding the ball in the hand', 0.4, 'hand', false, 'free', false],
    ['holding it', 0.4, 'mouth', true, 'grab', false],
  ] as const)('a grab %s', (_label, taskT, state, holding, task, watching) => {
    const s = setup('grab', { taskT, holding, watch: false }, state)
    s.step(0.1)
    expect([s.f.task, s.f.watch]).toEqual([task, watching])
  })

  it('brings the ball back from 0.65 s, to a spot before the camera, hopping', () => {
    const early = setup('grab', { taskT: 0.55, holding: true }, 'mouth')
    early.step(0.1)
    expect(early.f.task).toBe('grab')
    const s = setup('grab', { taskT: 0.6, holding: true }, 'mouth')
    s.step(0.1)
    expect(s.f.task).toBe('return')
    expect([s.f.drop.x, s.f.drop.z]).toEqual(dropAt)
    expect([s.m.goal!.x, s.m.goal!.z]).toEqual(clampPlay(cam, dropAt[0]!, dropAt[1]!))
    expect([s.m.next, s.f.wading]).toEqual(['hop', false])
  })

  it('held up on the way back, brings the ball as near as it got', () => {
    const s = setup('return', { nearest: Math.hypot(3, 3), stuckT: 2.5 }, 'mouth', {
      cam: turnedCam,
    })
    s.f.holding = true
    s.f.drop.set(2, 0, 2)
    s.m.pos.set(-1, 0, -1)
    s.m.goal = new THREE.Vector3(5, 0, 5)
    s.step(0.5)
    expect([s.f.task, s.m.goal]).toEqual(['present', null])
    expect(s.m.face).toBeCloseTo(facing(s.m, turnedCam))
  })

  it('does not time a way back it is not walking', () => {
    const s = setup('return', {}, 'mouth')
    s.f.holding = true
    s.step(0.5)
    expect([s.f.task, s.f.nearest]).toEqual(['present', Infinity])
  })

  it('wading, keeps going however long it takes, then heads for the drop at a trot', () => {
    const s = setup('return', { wading: true, nearest: 1, stuckT: 2.5 }, 'mouth')
    s.f.holding = true
    s.f.drop.set(0, 0, 1)
    s.m.goal = new THREE.Vector3(5, 0, 5)
    s.step(0.5)
    expect([s.f.task, s.f.wading, s.m.goal!.x]).toEqual(['return', true, 5])
    s.m.goal = null
    s.step(0.5)
    expect([s.f.task, s.f.wading, s.m.next]).toEqual(['return', false, 'trot'])
    expect(s.m.goal!.z).toBeCloseTo(clampPlay(cam, 0, 1)[1])
  })

  it.each([
    ['standing about', null, 1],
    ['turning to look', 1, 0],
  ] as const)('presents sitting only when not %s', (_label, face, sit) => {
    const s = setup('present', { holding: true }, 'mouth')
    s.m.face = face
    s.step(0.1)
    expect(s.m.sitGoal).toBe(sit)
  })

  it('drops the ball towards the camera, a little happier, once it has held it past 1.1 s', () => {
    const early = setup('present', { taskT: 1, holding: true }, 'mouth')
    expect(early.step(0.1).dropped).toBeUndefined()
    expect([early.ball.state, early.f.holding]).toEqual(['mouth', true])
    const s = setup('present', { taskT: 1.1, holding: true }, 'mouth', { cam: turnedCam })
    const ev = s.step(0.1)
    expect([s.ball.state, s.f.holding, ev.dropped]).toEqual(['air', false, true])
    expect(s.ball.pos.toArray()).toEqual([0.3, 0.3, 0.2])
    const turnedAt = cameraPosition(turnedCam)
    const toCam = new THREE.Vector3(turnedAt.x - 0.3, 0, turnedAt.z - 0.2).setLength(0.35)
    expect(s.ball.vel.toArray()).toEqual([toCam.x, 0.4, toCam.z])
    expect(s.ctx.mood.happy).toBeCloseTo(0.75)
  })

  it('is never happier than 1 for dropping the ball', () => {
    const s = setup('present', { taskT: 1.2, holding: true }, 'mouth', { mood: { happy: 0.9 } })
    s.step(0.1)
    expect(s.ctx.mood.happy).toBe(1)
  })

  it.each([
    ['at 2.6 s', 2.5, 'present'],
    ['after 2.6 s', 2.6, 'free'],
  ] as const)('finishes presenting %s', (_label, taskT, task) => {
    const s = setup('present', { taskT })
    s.step(0.1)
    expect(s.f.task).toBe(task)
  })
})

describe('pursueBall, rule by rule', () => {
  const cam = fitCamera(createCamera(), 0.46)
  const axes = playAxes(cam)
  const dropAt = [cam.target.x - axes.fx * 0.45, cam.target.z - axes.fz * 0.45]

  /** `holder` brings the ball back, the other watches; both at the origin facing the same way. */
  const duo = (holder: 0 | 1, watching = true) => {
    const fs = [createFetchState(), createFetchState()]
    const ms = [createMotionState(), createMotionState()]
    const other = 1 - holder
    Object.assign(fs[holder]!, { holding: true, task: 'return' })
    if (watching) fs[other]!.watch = true
    const ball: BallState = { ...createBall(), state: 'mouth' }
    const run = (random = () => 0, energies = [1, 1], free = [true, true]) =>
      pursueBall(fs, ms, energies, free, ball, cam, random)
    return { fs, ms, ball, other, holder, run }
  }
  const alongside = (d: ReturnType<typeof duo>, heading: number) => {
    d.ms.forEach((m) => (m.heading = heading))
    d.ms[d.holder]!.goal = new THREE.Vector3(9, 0, 9)
  }

  it('takes the ball from whichever puppy brings it, and brings it to the drop itself', () => {
    for (const holder of [0, 1] as const) {
      const d = duo(holder)
      alongside(d, 0.8)
      d.run()
      const { fs, ms, other } = d
      expect([fs[holder]!.holding, fs[holder]!.task, fs[holder]!.watch]).toEqual([
        false,
        'free',
        true,
      ])
      expect([fs[other]!.holding, fs[other]!.task, d.ball.stolen]).toEqual([true, 'return', true])
      expect(ms[holder]!.goal).toBeNull()
      expect([fs[other]!.drop.x, fs[other]!.drop.z]).toEqual(dropAt)
      expect([ms[other]!.goal!.x, ms[other]!.goal!.z]).toEqual(
        clampPlay(cam, dropAt[0]!, dropAt[1]!),
      )
    }
  })

  it('the one bringing the ball, alone, has nobody to lose it to', () => {
    const d = duo(0)
    expect(() =>
      pursueBall([d.fs[0]!], [d.ms[0]!], [1], [true, true], d.ball, cam, () => 0),
    ).not.toThrow()
    expect(d.ball.stolen).toBe(false)
  })

  it.each([
    ['holding it on the way to nowhere', { holding: true, task: 'present' }],
    ['on its way back without the ball', { holding: false, task: 'return' }],
  ] as const)('with none %s, nobody goes after it', (_label, over) => {
    const d = duo(0)
    Object.assign(d.fs[0]!, over)
    d.run()
    expect(d.fs[1]!.task).toBe('free')
  })

  it.each([
    ['a free, watching, keen one', 'free', true, 0.6, 'pursue'],
    ['one not keen enough', 'free', true, 0.59, 'free'],
    ['one with no eye on it', 'free', false, 1, 'free'],
    ['one busy elsewhere', 'chase', true, 1, 'chase'],
  ] as const)('%s goes after it: %s', (_label, task, watch, energy, becomes) => {
    const d = duo(0, false)
    Object.assign(d.fs[1]!, { task, ...(watch && { watch }) })
    d.ms[1]!.pos.set(2, 0, 0)
    d.run(() => 0, [1, energy])
    expect(d.fs[1]!.task).toBe(becomes)
  })

  it.each([
    [
      'the ball is not in the mouth any more',
      (d: ReturnType<typeof duo>) => (d.ball.state = 'air'),
    ],
    ['it was taken once already', (d: ReturnType<typeof duo>) => (d.ball.stolen = true)],
  ])('a puppy after it gives up, watching, when %s', (_label, change) => {
    const d = duo(0)
    Object.assign(d.fs[1]!, { task: 'pursue', watch: false })
    change(d)
    d.run()
    expect([d.fs[1]!.task, d.fs[1]!.watch]).toEqual(['free', true])
  })

  it.each([
    ['for 4 s', 4, false, 'pursue'],
    ['for more than 4 s', 4.5, false, 'free'],
    ['for a moment, when the other is wading', 0, true, 'free'],
  ] as const)('tries %s', (_label, taskT, wading, task) => {
    const d = duo(0)
    Object.assign(d.fs[1]!, { task: 'pursue', taskT, watch: false })
    d.fs[0]!.wading = wading
    d.ms[1]!.pos.set(2, 0, 0)
    d.run()
    expect([d.fs[1]!.task, d.fs[1]!.watch]).toEqual([task, task === 'free'])
  })

  it('takes the ball only with its mouth to the other, facing the same way', () => {
    for (const [x, steals] of [
      [0.55, true],
      [0.56, false],
    ] as const) {
      const d = duo(0)
      d.ms[1]!.pos.x = x
      d.run()
      expect(d.ball.stolen).toBe(steals)
    }
    const aside = duo(0)
    aside.ms[1]!.heading = 1
    aside.run()
    expect(aside.ball.stolen).toBe(false)
  })

  it('measures where the mouths are from each puppy, however it faces', () => {
    const d = duo(0)
    alongside(d, 0.8)
    d.ms[1]!.pos.copy(d.ms[0]!.pos)
    d.run()
    expect(d.ball.stolen).toBe(true)
  })

  it.each([
    [0.3, 0],
    [-0.3, 0],
    [0.3, 0.4],
    [-0.3, 0.4],
    [0.3, -0.4],
    [-0.3, -0.4],
    [0.05, 0.4],
    [-0.05, -0.4],
    [0.05, -0.4],
    [-0.05, 0.4],
    [0, 0],
    [0, 0.4],
  ])('runs up on the side it is already, %s to the right and %s ahead', (right, ahead) => {
    const d = duo(0)
    const [h, heading] = [d.ms[0]!, 0.8]
    h.pos.set(0.2, 0, 0.3)
    h.heading = heading
    const [sx, sz, fx, fz] = [
      Math.cos(heading),
      -Math.sin(heading),
      Math.sin(heading),
      Math.cos(heading),
    ]
    d.ms[1]!.heading = heading + 2
    d.ms[1]!.pos.set(h.pos.x + sx * right + fx * ahead, 0, h.pos.z + sz * right + fz * ahead)
    d.run()
    const side = right < 0 ? -0.45 : 0.45
    const [x, z] = clampPlay(cam, h.pos.x + sx * side + fx * 0.15, h.pos.z + sz * side + fz * 0.15)
    expect([d.ms[1]!.goal!.x, d.ms[1]!.goal!.z]).toEqual([x, z])
  })

  it.each([
    ['too lucky to try', 0.3, 0.5, false],
    ['at the very limit', 0.6 * 0.5, 0.5, false],
    ['just lucky enough', 0.4, 0.7, true],
    ['not lucky enough', 0.5, 0.7, false],
  ])('a chance of 0.6 times its energy: %s', (_label, roll, energy, steals) => {
    const d = duo(0)
    Object.assign(d.fs[1]!, { task: 'pursue' })
    d.run(() => roll, [1, energy])
    expect([d.fs[1]!.holding, d.fs[1]!.watch]).toEqual([steals, true])
  })
})
