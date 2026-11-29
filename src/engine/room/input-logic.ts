/** A pointer position in screen pixels at `t` milliseconds. */
export interface Sample {
  x: number
  y: number
  t: number
}

/** What a press does, decided when it starts: throw the ball in hand, stroke the puppy, or tap. */
export type PointerMode = 'throw' | 'pet' | 'tap'

export function pointerMode(ballInHand: boolean, onPuppy: boolean): PointerMode {
  if (ballInHand) return 'throw'
  return onPuppy ? 'pet' : 'tap'
}

export type Gesture =
  | { kind: 'throw'; swipe: { vx: number; vy: number } }
  | { kind: 'takeBall' }
  | { kind: 'goTo'; x: number; z: number }
  | { kind: 'puzzle' }
  | { kind: 'none' }

export interface GestureInput {
  mode: PointerMode
  /** Where the press went down. */
  down: { x: number; y: number }
  /** The last few pointer samples, oldest first. */
  samples: Sample[]
  end: Sample
  /** The release lands on a loose ball. */
  onBall: boolean
  /** Where the release ray meets the floor. */
  ground: { x: number; z: number } | null
  /** The puppy is not busy with the ball. */
  free: boolean
}

/** A press that travels less than this is a tap. */
const TAP_PX = 8
/** The most recent samples kept. */
const MAX_SAMPLES = 8
/** An upward swipe slower than this, in px/s, does not throw. */
const THROW_MIN_VY = 150

/** The pointer is still within a tap's reach of where it went down. */
export const isTap = (from: { x: number; y: number }, to: { x: number; y: number }): boolean =>
  Math.hypot(to.x - from.x, to.y - from.y) < TAP_PX

/** Presses that may end as a tap the room takes first. */
export const takesRoomTap = (mode: PointerMode): boolean => mode !== 'throw'

/** Adds `s`, dropping the oldest so no more than MAX_SAMPLES stay. */
export function pushSample(samples: Sample[], s: Sample): void {
  samples.push(s)
  if (samples.length > MAX_SAMPLES) samples.shift()
}
/** Only the last 250 ms of a swipe set its speed. */
const SWIPE_WINDOW = 250

/** Swipe speed in px/s from the recent samples, with `vy` positive upwards. */
export function swipeVelocity(samples: Sample[], end: Sample): { vx: number; vy: number } {
  const recent = samples.findIndex((s) => end.t - s.t < SWIPE_WINDOW)
  const i = Math.max(0, Math.min(recent < 0 ? samples.length : recent, samples.length - 2))
  const s0 = samples[i] ?? end
  const dt = Math.max(0.016, (end.t - s0.t) / 1000)
  return { vx: (end.x - s0.x) / dt, vy: (s0.y - end.y) / dt }
}

export function classifyGesture(g: GestureInput): Gesture {
  if (g.mode === 'throw') {
    const swipe = swipeVelocity(g.samples, g.end)
    return swipe.vy > THROW_MIN_VY ? { kind: 'throw', swipe } : { kind: 'none' }
  }
  if (g.mode !== 'tap' || !isTap(g.down, g.end)) return { kind: 'none' }
  if (g.onBall && g.free) return { kind: 'takeBall' }
  if (g.free && g.ground) return { kind: 'goTo', x: g.ground.x, z: g.ground.z }
  return { kind: 'puzzle' }
}
