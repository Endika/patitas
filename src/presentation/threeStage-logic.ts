import type { BathPhase } from '@/engine/room/bath'
import type { FetchTask } from '@/engine/motion/fetch'
import type { BathStep, CareMode, PuppyNeeds, StageStatus } from './roomStage'

/** Hidden this long, milliseconds, the puppies may be found asleep in their beds. */
const ASLEEP_AWAY = 10 * 60_000
/** Called by sounds, a puppy comes this far in front of the room's middle; two this far apart. */
const COME_NEAR = 0.35,
  COME_APART = 0.3
/** Seconds a trick it has yet to learn takes to come, after a puzzled look. */
const TRICK_DOUBT = 1.2
/** Seconds after a trick a treat still teaches it. */
const TREAT_AFTER = 6
/** Happiness a treat brings at once. */
const TREAT_JOY = 0.15
/** Shine a brushing must add to earn coins. */
const BRUSHED_SHINE = 0.2
/** Seconds a touch still counts as a stroke. */
const STROKE_LIVE = 0.35

export const hundredths = (x: number) => Math.round(x * 100) / 100

export const careMode = (
  phase: BathPhase,
  brushing: boolean,
  weighing: boolean,
): CareMode | null => (phase !== 'off' ? 'bath' : brushing ? 'brush' : weighing ? 'weigh' : null)

export const bathStep = (phase: BathPhase): BathStep | null =>
  phase === 'off' ? null : phase === 'scrub' ? 'scrub' : 'rinsed'

export const sameNeeds = (a: PuppyNeeds[], b: PuppyNeeds[]) =>
  // Stryker disable next-line ConditionalExpression: the same array is only a shortcut past the element check
  a === b ||
  (a.length === b.length &&
    a.every((n, i) => (Object.keys(n) as (keyof PuppyNeeds)[]).every((k) => n[k] === b[i]![k])))

/** Whether telling `next` after `status` would show the screens nothing new. */
export const sameStatus = (status: StageStatus, next: StageStatus) =>
  next.hint === status.hint &&
  next.notice === status.notice &&
  next.cleaned === status.cleaned &&
  next.touched?.count === status.touched?.count &&
  next.ball.inHand === status.ball.inHand &&
  next.ball.disabled === status.ball.disabled &&
  sameNeeds(next.needs, status.needs)

/** The room is laid out for one puppy or for two. */
export const roomFor = (puppies: number): 1 | 2 => (puppies > 1 ? 2 : 1)

/** A puppy in the middle of a fetch cannot be handed the ball. */
export const fetchBusy = (task: FetchTask) => task !== 'free' && task !== 'wait'

/** Seconds a puppy that knows `known` of a trick, 0 to 1, takes to come to it. */
export const trickDoubt = (known: number) => TRICK_DOUBT * (1 - known)

/** A treat at `now` teaches the trick done at `lastAt`, if that was recent. */
export const treatTeaches = (lastAt: number, now: number) => now - lastAt <= TREAT_AFTER

export const treatHappiness = (happy: number) => Math.min(1, happy + TREAT_JOY)

/** Only a bath taken as far as the rinse counts. */
export const bathCounts = (phase: BathPhase) => phase !== 'scrub'

/** Brushing added enough shine to earn coins. */
export const brushEarns = (shine: number, shineWas: number) => shine - shineWas >= BRUSHED_SHINE

/** Whether a puppy's last touch is still a stroke at `now`. */
export const stroking = (petLast: number, now: number) => now - petLast < STROKE_LIVE

/** Away this long, the puppies are found asleep when it is night. */
export const awayLong = (away: number) => away >= ASLEEP_AWAY

/** Where the `i`th of `count` puppies comes to a call, around `target` along the play axes. */
export function comeSpot(
  target: { x: number; z: number },
  axes: { fx: number; fz: number },
  i: number,
  count: number,
): { x: number; z: number } {
  const side = count > 1 ? (i ? COME_APART : -COME_APART) : 0
  return {
    x: target.x - axes.fx * COME_NEAR - axes.fz * side,
    z: target.z - axes.fz * COME_NEAR + axes.fx * side,
  }
}

const names = (ps: string[]) => ps.join(' y ')

/** What to tell while puppies are lost or still being prepared. */
export const noticeFor = (lost: string[], waiting: string[]): string | null =>
  lost.length
    ? `No se pudo preparar a ${names(lost)}.`
    : waiting.length
      ? `Preparando a ${names(waiting)}…`
      : null
