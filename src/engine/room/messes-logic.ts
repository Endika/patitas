import type { Mess, MessKind, PlaceAccident } from '@/domain/care'
import { clamp, type Vec3 } from '@/engine/math'
import { PLAY, playHalf, playLocal, playWorld, type FixedCamera } from './camera'
import { furnitureObstacles, inMud, inOval, type Spots } from './furniture'

/** How far each kind reaches on the floor, for the paws that step in it. */
export const MESS_R: Record<MessKind, number> = { pee: 0.1, poop: 0.06 }
/** Half the side of the square a tap may land in: a fingertip and then some. */
export const HIT_PX = 30
/** Seconds the scoop or the cloth takes: it shrinks, fades and sparkles. */
export const CLEAN_TIME = 0.4

/** Seconds a puddle takes to spread, and a poop to plop down. */
const SPREAD_TIME = 1.2,
  PLOP_TIME = 0.25
/** Accidents keep this clear of the furniture's rims, of the garden and of each other. */
const CLEAR = 0.12,
  APART = 0.3
/** Inside the play area by this much at the near and far ends, and this share of its width. */
const EDGE_D = 0.12,
  EDGE_SIDE = 0.85
const TRIES = 60

export function messLocal(cam: FixedCamera, x: number, z: number): { x: number; z: number } {
  const q = playLocal(cam, x, z)
  return { x: clamp(q.side / q.half, -1, 1), z: clamp(q.d, PLAY.near, PLAY.far) }
}

const messGround = (cam: FixedCamera, mess: Pick<Mess, 'x' | 'z'>) =>
  playWorld(cam, mess.z, mess.x * playHalf(cam, mess.z))

export function messWorld(cam: FixedCamera, mess: Pick<Mess, 'x' | 'z'>, out: Vec3): Vec3 {
  const [x, z] = messGround(cam, mess)
  return out.set(x, 0, z)
}

/**
 * Where an accident while away lands: a random spot of open floor in the play area, clear of the
 * beds, bowls and scale, of the garden and its puddle, and of the messes already there. One placer
 * for every puppy in the room keeps their messes apart too, and `around` are those any puppy
 * already left on the floor.
 */
export function placeAccident(
  cam: FixedCamera,
  spots: Spots,
  random: () => number = Math.random,
  // Stryker disable next-line ArrayDeclaration: a stray entry has no coordinates, so its distance is NaN and never near
  around: readonly Pick<Mess, 'x' | 'z'>[] = [],
): PlaceAccident {
  const placed = around.map(({ x, z }) => ({ x, z }))
  return (kind, taken) => {
    const r = MESS_R[kind]
    for (let n = 0; n < TRIES; n++) {
      const z = PLAY.near + EDGE_D + random() * (PLAY.far - PLAY.near - 2 * EDGE_D),
        x = (random() * 2 - 1) * EDGE_SIDE
      const [px, pz] = messGround(cam, { x, z })
      // Stryker disable next-line EqualityOperator: a draw landing exactly on the rim is a float tie no draw reaches
      if (furnitureObstacles(spots).some((c) => Math.hypot(px - c.x, pz - c.z) < c.r + CLEAR + r))
        continue
      if (inMud(spots, px, pz) > 0 || inOval(spots.garden, px, pz, CLEAR)) continue
      const near = (m: { x: number; z: number }) => {
        const [qx, qz] = messGround(cam, m)
        // Stryker disable next-line EqualityOperator: a draw exactly APART away is a float tie no draw reaches
        return Math.sqrt((qx - px) * (qx - px) + (qz - pz) * (qz - pz)) < APART
      }
      if (taken.some(near) || placed.some(near)) continue
      placed.push({ x, z })
      return { x, z }
    }
    return null
  }
}

/** How a mess looks `age` s after it appeared, and `cleaned` (0 to 1) of the way out: size and opacity. */
export function messLook(
  pee: boolean,
  age: number,
  cleaned: number,
): { size: number; alpha: number } {
  let k = Math.min(1, age / (pee ? SPREAD_TIME : PLOP_TIME))
  k = pee ? 1 - (1 - k) * (1 - k) : k * (2 - k)
  k *= 1 - cleaned * cleaned
  return { size: Math.max(1e-3, pee ? 0.35 + 0.65 * k : k), alpha: 1 - cleaned }
}

/** How far a mess being cleaned has gone, 0 to 1, `gone` s after it started. */
export const cleanedBy = (gone: number): number => Math.min(1, gone / CLEAN_TIME)

/** How far, in pixels, a tap at (x, y) is from a point at `ndc` on a `w` × `h` canvas. */
export function tapDistance(
  ndc: Pick<Vec3, 'x' | 'y'>,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  const px = ((ndc.x + 1) / 2) * w,
    py = ((1 - ndc.y) / 2) * h
  return Math.max(Math.abs(px - x), Math.abs(py - y))
}
