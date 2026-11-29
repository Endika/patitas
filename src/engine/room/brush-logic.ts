import type { Object3D } from 'three'
import { dull, groom, type Care } from '@/domain/care'
import type { Vec3 } from '@/engine/math'
import { brushAt, DIRT_STEP } from '@/engine/puppy/dirt'
import {
  MAX_TRAVEL,
  reached,
  reachOf,
  RUB_HOLD,
  SCRUB_PER_UNIT,
  SCRUB_R,
  type BathReach,
  type Coat,
  type CoatTouch,
} from './bath-logic'

/** Shine and happiness per unit of finger travel with the grain; a cuddlier puppy gains more. */
const SHINE_PER_UNIT = 0.25,
  JOY_PER_UNIT = 0.03
/** A heart for every this much travel with the grain, and at most a few a frame. */
const HEART_EVERY = 0.2,
  HEART_BURST = 2
/**
 * How much a stroke counts by how well it goes with the grain (the cosine between the two): fully
 * from GRAIN_FULL, down to AGAINST from GRAIN_NONE. With the grain enough to FEEL, the puppy
 * enjoys it.
 */
const GRAIN_NONE = -0.1,
  GRAIN_FULL = 0.45,
  AGAINST = 0.08,
  FEEL = 0.5
/** A coat wetter than this has no dry dirt to knock off. */
const DAMP = 0.1
/** Seconds between writes of the fading shine to the care, with no brushing to write. */
const FADE_STEP = 10

export interface Brush {
  /** The brush is in hand: the finger brushes instead of petting. */
  on: boolean
  /** Brushed with the grain just now: the puppy feels it. */
  touched: boolean
  /** The side the brush is on: +1 its left, −1 its right. */
  side: number
  /** Seconds since the last stroke with the grain. */
  rubT: number
  /** Shine and happiness earned and not yet in the care. */
  shine: number
  joy: number
  heartAcc: number
  /** Hearts earned and not yet shown: the layer takes them. */
  hearts: number
  /** Where the last one was earned, on its bone, so it shows there even if the finger has lifted. */
  heartBone: Object3D | null
  heartAt: Vec3
  /** Seconds since the care was last written. */
  acc: number
}

export const beginBrush = (b: Brush): void => void (b.on = true)

export function endBrush(b: Brush): void {
  b.on = b.touched = false
  b.heartAcc = b.hearts = 0
}

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** How much a stroke along `dir` counts: 1 with the grain, AGAINST against it. */
const withGrain = (dir: Vec3, grain: Vec3) =>
  AGAINST + (1 - AGAINST) * smoothstep(GRAIN_NONE, GRAIN_FULL, dir.dot(grain))

export interface BrushInput {
  coat: Coat
  /** The finger on the puppy, or null. While brushing, its travel is used up by the step. */
  touch: CoatTouch | null
  reach?: BathReach
  /** `grainOf` its breed's fur. */
  grain: Vec3
  care: Care
  /** Its persona's cuddliness, 0 to 1. */
  cuddly: number
}

/**
 * One frame of the brush: each stroke adds shine and happiness, and a heart now and then, as far
 * as the finger travels and the more the better it goes with the grain; it knocks a little dry
 * dirt off too. Brushing or not, the shine wears off. Returns the care, the same object until
 * there is something to write, which is at most every DIRT_STEP.
 */
export function stepBrush(b: Brush, input: BrushInput, dt: number): Care {
  const { coat, touch } = input
  const care = input.care
  b.acc += dt
  let felt = false
  if (b.on && touch) {
    const travel = Math.min(MAX_TRAVEL, touch.travel)
    touch.travel = 0
    if (travel > 0) {
      const k = withGrain(touch.dir, input.grain),
        gain = travel * k
      // Stryker disable next-line EqualityOperator: a cosine landing exactly on FEEL is a float tie
      felt = k >= FEEL
      b.shine += SHINE_PER_UNIT * gain
      b.joy += JOY_PER_UNIT * (0.5 + input.cuddly) * gain
      if (felt) {
        b.side = touch.rest.x >= 0 ? 1 : -1
        b.heartAcc = Math.min(b.heartAcc + gain, HEART_EVERY * HEART_BURST)
        for (; b.heartAcc >= HEART_EVERY; b.heartAcc -= HEART_EVERY) b.hearts++
        if (b.hearts) {
          b.heartBone = touch.bone
          b.heartAt.copy(touch.local)
        }
      }
      if (care.wet < DAMP) {
        const { field, rest } = coat.dirt
        let changed = false
        for (let i = 0, n = reachOf(touch.rest, input.reach); i < n; i++)
          changed = brushAt(field, rest, reached[i]!, SCRUB_R, SCRUB_PER_UNIT * gain) || changed
        if (changed) coat.dirty = true
      }
    }
  }
  b.rubT = felt ? 0 : b.rubT + dt
  b.touched = b.on && !!touch && b.rubT < RUB_HOLD
  const earned = b.shine > 0 || b.joy > 0
  if (b.acc < (earned ? DIRT_STEP : FADE_STEP)) return care
  let out = dull(care, b.acc)
  if (earned) out = groom(out, b.shine, b.joy)
  b.shine = b.joy = b.acc = 0
  return out
}

/** Hearts rise this fast for this long, popping in and shrinking away at the end. */
export const HEART_LIFE = 1.1,
  HEART_RISE = 0.24
const HEART_POP = 0.12,
  HEART_GO = 0.35

/** How big a heart `a` s old shows, 0 to 1. */
export const heartScale = (a: number): number =>
  Math.max(1e-4, Math.min(1, a / HEART_POP) * Math.min(1, (HEART_LIFE - a) / HEART_GO))
