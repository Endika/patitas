import type { Object3D } from 'three'
import { messPenalty, WET_LOSS_PER_SECOND, type Care } from '@/domain/care'
import { damp, type Vec3 } from '@/engine/math'
import type { Anatomy, Tuple3, ZoneId } from '@/engine/puppy/anatomy'
import {
  createDirt,
  DIRT_STEP,
  meanDirt,
  redistributeDirt,
  scrubAt,
  withDirt,
  type Dirt,
  type DirtRest,
} from '@/engine/puppy/dirt'

export type BathPhase = 'off' | 'scrub' | 'rinse' | 'shake' | 'drying'

/** Seconds the water takes to wash the foam away. */
export const RINSE_TIME = 1.5
/** The shake after the rinse: the body rolls ±SHAKE_ROLL at SHAKE_HZ. */
export const SHAKE_TIME = 1.2,
  SHAKE_HZ = 9,
  SHAKE_ROLL = 0.5
/** A wet puppy trembles this fast. */
export const TREMBLE_HZ = 12
export const FOAM_MAX = 192

/**
 * The finger scrubs this far round it, taking off this much dirt at the middle per unit it
 * travels over the coat: rubbing cleans, a still finger does not.
 */
export const SCRUB_R = 0.16,
  SCRUB_PER_UNIT = 3
/** How wet the lather leaves the fur it is rubbed into. */
const SOAPY = 0.5
/** The dryer's air reaches further than a finger and dries this much per unit travelled. */
const DRY_R = 0.24,
  DRY_PER_UNIT = 5
/** At most this much travel counts in one frame, so a jump across the body is not a stroke. */
export const MAX_TRAVEL = 0.1
/** A blob of foam for every this much travel, and at most a few a frame. */
const FOAM_EVERY = 0.035,
  FOAM_BURST = 4
/** Seconds after the finger last moved that the puppy still feels it rubbing. */
export const RUB_HOLD = 0.3
/** Seconds between drying steps in the air: wetness falls too slowly to need more. */
const AIR_STEP = 1
/** Below this it counts as dry. */
const DRY_ENOUGH = 0.01

/** A sphere the finger can bathe, in the rest pose: the petting zones, the legs and the tail. */
export interface BathSphere {
  zone: ZoneId
  b: string
  c: Tuple3
  r: number
}

const LEGS: [string, string, string][] = [
  ['shL', 'elL', 'wrL'],
  ['shR', 'elR', 'wrR'],
  ['hipL', 'kneeL', 'hockL'],
  ['hipR', 'kneeR', 'hockR'],
]
const TAIL = ['tail0', 'tail1', 'tail2']
const LEG_R = 0.06,
  PAW_Y = 0.04,
  TAIL_R = 0.06

const mid = (a: Tuple3, b: Tuple3): Tuple3 => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
  (a[2] + b[2]) / 2,
]

/**
 * Where a bath can reach: every petting zone, the belly even standing, and spheres down each leg
 * to the paw and along the tail. The legs count as the chest in front and the back behind.
 */
export function bathSpheres(A: Pick<Anatomy, 'zones' | 'bones' | 'bi'>): BathSphere[] {
  const pos = (name: string) => A.bones[A.bi[name]!]!.pos
  const out: BathSphere[] = A.zones.map((z) => ({ zone: z.zone, b: z.b, c: z.c, r: z.r }))
  LEGS.forEach(([up, lo, end], i) => {
    const zone: ZoneId = i < 2 ? 'chest' : 'back'
    const a = pos(up),
      k = pos(lo),
      e = pos(end)
    out.push(
      { zone, b: up, c: mid(a, k), r: LEG_R * 1.2 },
      { zone, b: lo, c: mid(k, e), r: LEG_R },
      { zone, b: end, c: [e[0], PAW_Y, e[2] + 0.02], r: LEG_R },
    )
  })
  TAIL.forEach((b, i) => {
    const next = TAIL[i + 1]
    out.push({ zone: 'back', b, c: next ? mid(pos(b), pos(next)) : pos(b), r: TAIL_R })
  })
  return out
}

/** The finger on a bathed or brushed coat: its bone, the point in that bone's frame and at rest. */
export interface CoatTouch {
  bone: Object3D
  local: Vec3
  rest: Vec3
  /** Which way the finger moves, in the puppy's frame: the dryer blows the fur that way. */
  dir: Vec3
  /** How far it has moved over the coat since the bath last stepped. */
  travel: number
}

/**
 * Where a stroke reaches besides under the finger, in the rest pose. The fixed camera never sees
 * the far side, the belly or the legs behind the near ones, so:
 * - the same spot on the other side is done too;
 * - a stroke low on the flank, between `bellyY` and `flankY` and from `back` to `front`, also
 *   does the belly under it;
 * - one below `flankY`, on a leg or the lower body, also does the same spot at the other end,
 *   front for back: `legSwap − z`.
 */
export interface BathReach {
  bellyY: number
  flankY: number
  back: number
  front: number
  legSwap: number
}

export function bathReach(A: Pick<Anatomy, 'zones' | 'bones' | 'bi'>): BathReach {
  const pos = (name: string) => A.bones[A.bi[name]!]!.pos
  const belly = A.zones.find((z) => z.zone === 'belly')!
  return {
    bellyY: belly.c[1] - belly.r * 0.6,
    flankY: pos('spine')[1],
    back: pos('pelvis')[2] - 0.1,
    front: pos('chest')[2] + 0.08,
    legSwap: pos('shL')[2] + pos('hipL')[2],
  }
}

type Vec3Like = Pick<Vec3, 'x' | 'y' | 'z'>

/** Where the last `reachOf` reaches, in the rest pose. */
// Stryker disable next-line ObjectLiteral: every entry is written by `reachOf` before it is read
export const reached: Vec3Like[] = Array.from({ length: 5 }, () => ({ x: 0, y: 0, z: 0 }))

const reachAt = (i: number, x: number, y: number, z: number) => {
  const r = reached[i]!
  r.x = x
  r.y = y
  r.z = z
}

/** The rest points a touch at `p` works on, into `reached`; returns how many. */
export function reachOf(p: Vec3Like, reach: BathReach | undefined): number {
  reachAt(0, p.x, p.y, p.z)
  if (!reach) return 1
  let n = 1
  const side = Math.abs(p.x) >= 0.03
  if (side) reachAt(n++, -p.x, p.y, p.z)
  if (p.y >= reach.flankY) return n
  const z = reach.legSwap - p.z
  reachAt(n++, p.x, p.y, z)
  if (side) reachAt(n++, -p.x, p.y, z)
  if (p.y > reach.bellyY && p.z >= reach.back && p.z <= reach.front)
    reachAt(n++, 0, reach.bellyY, p.z)
  return n
}

/** A blob of lather stuck to a bone. */
export interface Foam {
  bone: Object3D | null
  local: Vec3
  size: number
  age: number
}

export interface Bath {
  phase: BathPhase
  /** Seconds in the phase. */
  t: number
  /** The dryer is in hand: the finger dries instead of petting. */
  dryer: boolean
  /** The finger scrubbed or dried it this frame. */
  touched: boolean
  /** A fixed pool: the first `foamN` are on the puppy, and once full the oldest go first. */
  foam: Foam[]
  foamN: number
  foamNext: number
  foamAcc: number
  airAcc: number
  /** 0 to 1: how hard the air blows the fur at `blowAt` (rest pose) towards `blowDir`. */
  blow: number
  blowAt: Vec3
  blowDir: Vec3
  /** Seconds since the finger last moved over the coat. */
  rubT: number
}

function enter(b: Bath, phase: BathPhase) {
  b.phase = phase
  b.t = 0
}

const clearFoam = (b: Bath) => {
  b.foamN = b.foamNext = 0
  for (const f of b.foam) f.bone = null
}

export function beginBath(b: Bath): void {
  enter(b, 'scrub')
  b.dryer = false
}

/** «Aclarar»: only on a lathered puppy. */
export function rinse(b: Bath): boolean {
  if (b.phase !== 'scrub') return false
  enter(b, 'rinse')
  return true
}

/** «Secador»: once rinsed; picked up during the rinse or the shake, it is used straight after. */
export function takeDryer(b: Bath): boolean {
  if (b.phase !== 'rinse' && b.phase !== 'shake' && b.phase !== 'drying') return false
  b.dryer = true
  return true
}

/** «Terminar»: any foam left goes with it; the fur dries by itself from here. */
export function endBath(b: Bath): void {
  enter(b, 'off')
  b.dryer = false
  b.touched = false
  clearFoam(b)
}

/** The puppy's dirt and wetness, one value of each per vertex, and their one GPU copy. */
export interface Coat {
  dirt: Dirt
  wet: Float32Array
  /** Dirt and wetness interleaved, as the fur shader's `coat` attribute reads them. */
  packed: Float32Array
  /** Changed since the last upload, and seconds since then. */
  dirty: boolean
  acc: number
}

const pack = (c: Coat) => {
  const { field } = c.dirt
  // Stryker disable next-line EqualityOperator: a write past the end of a typed array is ignored
  for (let i = 0; i < field.length; i++) {
    c.packed[i * 2] = field[i]!
    c.packed[i * 2 + 1] = c.wet[i]!
  }
}

/** The coat for `care`: its saved dirt spread from the paws up, and its wetness all over. */
export function createCoat(rest: DirtRest, care: Care): Coat {
  const dirt = createDirt(rest)
  redistributeDirt(dirt.field, rest, 1 - care.cleanliness - messPenalty(care))
  const n = dirt.field.length
  const coat: Coat = {
    dirt,
    wet: new Float32Array(n).fill(care.wet),
    packed: new Float32Array(n * 2),
    dirty: false,
    acc: 0,
  }
  pack(coat)
  return coat
}

/** Packs a changed coat for upload at most every DIRT_STEP; true when it did. */
export function flushCoat(c: Coat, dt: number): boolean {
  c.acc += dt
  if (!c.dirty || c.acc < DIRT_STEP) return false
  pack(c)
  c.dirty = false
  c.acc = 0
  return true
}

export const meanWet: (wet: Float32Array) => number = meanDirt

/** The care with the coat's cleanliness and its mean wetness: what is saved of a bath. */
export const withCoat = (care: Care, coat: Coat): Care => ({
  ...withDirt(care, coat.dirt.field),
  wet: meanWet(coat.wet),
})

/** Wets the fur within `radius` of `point` to `level` at the middle, less towards the edge. */
function soakAt(
  wet: Float32Array,
  rest: DirtRest,
  point: Pick<Vec3, 'x' | 'y' | 'z'>,
  radius: number,
  level: number,
): boolean {
  const p = rest.position,
    r2 = radius * radius
  let changed = false
  for (let i = 0; i < wet.length; i++) {
    const dx = p[i * 3]! - point.x,
      dy = p[i * 3 + 1]! - point.y,
      dz = p[i * 3 + 2]! - point.z,
      d2 = dx * dx + dy * dy + dz * dz
    // Stryker disable next-line ConditionalExpression,EqualityOperator: outside the radius `w` is not above 0, which the next line skips anyway
    if (d2 >= r2) continue
    const w = level * (1 - d2 / r2)
    if (wet[i]! >= w) continue
    wet[i] = w
    changed = true
  }
  return changed
}

/** The dryer's air: like scrubbing, but softer at the edge of a wider patch. */
function dryAt(
  wet: Float32Array,
  rest: DirtRest,
  point: Pick<Vec3, 'x' | 'y' | 'z'>,
  amount: number,
): boolean {
  const p = rest.position,
    r2 = DRY_R * DRY_R
  let changed = false
  for (let i = 0; i < wet.length; i++) {
    if (wet[i]! <= 0) continue
    const dx = p[i * 3]! - point.x,
      dy = p[i * 3 + 1]! - point.y,
      dz = p[i * 3 + 2]! - point.z,
      d2 = dx * dx + dy * dy + dz * dz
    // Stryker disable next-line EqualityOperator: a vertex exactly on the rim is dried by nothing either way
    if (d2 >= r2) continue
    wet[i] = Math.max(0, wet[i]! - amount * (1 - d2 / r2))
    changed = true
  }
  return changed
}

function airDry(wet: Float32Array, amount: number): boolean {
  let changed = false
  for (let i = 0; i < wet.length; i++) {
    const w = wet[i]!
    if (w <= 0) continue
    const left = w - amount
    // Stryker disable next-line EqualityOperator: exactly DRY_ENOUGH left is a float tie
    wet[i] = left < DRY_ENOUGH ? 0 : left
    changed = true
  }
  return changed
}

function addFoam(b: Bath, touch: CoatTouch, random: () => number) {
  let f: Foam
  if (b.foamN < FOAM_MAX) f = b.foam[b.foamN++]!
  else {
    f = b.foam[b.foamNext]!
    b.foamNext = (b.foamNext + 1) % FOAM_MAX
  }
  f.bone = touch.bone
  f.local.set(
    touch.local.x + (random() - 0.5) * 0.05,
    touch.local.y + (random() - 0.5) * 0.05,
    touch.local.z + (random() - 0.5) * 0.05,
  )
  f.size = 0.6 + 0.4 * random()
  f.age = 0
}

export interface BathInput {
  coat: Coat
  /** The finger on the puppy, or null. Its travel is used up by the step. */
  touch: CoatTouch | null
  /** Where else a stroke reaches; without it, only under the finger. */
  reach?: BathReach
  random?: () => number
}

/**
 * One frame of the bath. Scrubbing takes the dirt off under the finger and lathers it; the rinse
 * washes the foam off over RINSE_TIME and soaks the coat, then the puppy shakes; with the dryer
 * the finger dries where it passes and blows the fur along. Out of the rinse, the coat dries by
 * itself in about 10 min. Returns whether the coat changed.
 */
export function stepBath(b: Bath, input: BathInput, dt: number): boolean {
  const { coat, touch } = input
  const { rest } = coat.dirt
  b.t += dt
  for (let i = 0; i < b.foamN; i++) b.foam[i]!.age += dt
  let changed = false
  const travel = touch ? Math.min(MAX_TRAVEL, touch.travel) : 0
  if (touch) touch.travel = 0
  b.rubT = travel > 0 ? 0 : b.rubT + dt
  const drying = b.phase === 'drying' && b.dryer && !!touch
  const stroke = touch && travel > 0 ? touch : null
  const n = stroke ? reachOf(stroke.rest, input.reach) : 0
  b.touched = !!touch && b.rubT < RUB_HOLD && (b.phase === 'scrub' || drying)
  if (b.phase === 'scrub' && stroke) {
    for (let i = 0; i < n; i++) {
      const at = reached[i]!
      changed = scrubAt(coat.dirt.field, rest, at, SCRUB_R, SCRUB_PER_UNIT * travel) || changed
      changed = soakAt(coat.wet, rest, at, SCRUB_R, SOAPY) || changed
    }
    b.foamAcc = Math.min(b.foamAcc + travel, FOAM_EVERY * FOAM_BURST)
    for (; b.foamAcc >= FOAM_EVERY; b.foamAcc -= FOAM_EVERY)
      addFoam(b, stroke, input.random ?? Math.random)
  } else if (b.phase === 'rinse') {
    const level = Math.min(1, b.t / RINSE_TIME)
    // Stryker disable next-line EqualityOperator: past the end nothing is read, and raising a wet of exactly `level` to it changes nothing
    for (let i = 0; i < coat.wet.length; i++) if (coat.wet[i]! < level) coat.wet[i] = level
    changed = true
    if (b.t >= RINSE_TIME) {
      clearFoam(b)
      enter(b, 'shake')
    }
  } else if (b.phase === 'shake' && b.t >= SHAKE_TIME) enter(b, 'drying')
  if (drying)
    for (let i = 0; i < n; i++)
      changed = dryAt(coat.wet, rest, reached[i]!, DRY_PER_UNIT * travel) || changed
  b.blow = damp(b.blow, drying ? 1 : 0, 8, dt)
  if (drying) {
    b.blowAt.copy(touch.rest)
    b.blowDir.copy(touch.dir)
  }
  if (b.phase !== 'rinse') {
    b.airAcc += dt
    if (b.airAcc >= AIR_STEP) {
      changed = airDry(coat.wet, WET_LOSS_PER_SECOND * b.airAcc) || changed
      b.airAcc = 0
    }
  }
  if (changed) coat.dirty = true
  return changed
}

const FOAM_GROW = 0.12
/** Drops a second from the shower while rinsing, and off the coat while shaking. */
const RAIN = 150,
  SPRAY = 220

/** How big a blob of foam shows: it grows in, wobbles and shrinks away with the rinse. */
export function foamScale(b: Pick<Bath, 'phase' | 't'>, f: Pick<Foam, 'size' | 'age'>, i: number) {
  const fade = b.phase === 'rinse' ? 1 - b.t / RINSE_TIME : 1
  const k = fade * f.size * Math.min(1, f.age / FOAM_GROW) * (1 + 0.06 * Math.sin(f.age * 3 + i))
  return Math.max(k, 1e-4)
}

/** Drops a second the bath makes in this phase. */
export const spawnRate = (phase: BathPhase): number =>
  phase === 'rinse' ? RAIN : phase === 'shake' ? SPRAY : 0

/** Inside one of the first `n` spheres (x, y, z, r²) packed in `spheres`. */
export function onCoat(spheres: Float32Array, n: number, p: Vec3Like): boolean {
  for (let i = 0; i < n * 4; i += 4) {
    const dx = p.x - spheres[i]!,
      dy = p.y - spheres[i + 1]!,
      dz = p.z - spheres[i + 2]!
    if (dx * dx + dy * dy + dz * dz < spheres[i + 3]!) return true
  }
  return false
}
