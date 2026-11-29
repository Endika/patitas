import { describe, expect, it } from 'vitest'
import { createEars, hearLevel, levelOf, type Ears } from '@/engine/audio/onset'

const STEP = 0.02

/**
 * What the ears make of `seconds` of a room at `background` dBFS with a knock `loud` dB over it,
 * lasting 0.1 s, at each time in `knocks`.
 */
function listen(seconds: number, background: number, knocks: number[], loud = 25) {
  const ears = createEars()
  const heard: { at: number; kind: 'noise' | 'call' }[] = []
  for (let n = 0; n * STEP < seconds; n++) {
    const t = n * STEP
    const knocking = knocks.some((k) => t >= k && t < k + 0.1)
    const kind = hearLevel(ears, knocking ? background + loud : background, STEP)
    if (kind) heard.push({ at: Math.round(t * 100) / 100, kind })
  }
  return heard
}

describe('hearLevel', () => {
  it('hears nothing in a steady sound, however loud', () => {
    expect(listen(30, -60, [])).toEqual([])
    expect(listen(30, -15, [])).toEqual([])
  })

  it('hears a clap over a quiet room and over a noisy one', () => {
    expect(listen(3, -65, [1]).map((h) => h.kind)).toEqual(['noise'])
    expect(listen(3, -30, [1]).map((h) => h.kind)).toEqual(['noise'])
  })

  it('does not count a sound that hardly rises over the background, nor one too faint', () => {
    expect(listen(3, -40, [1], 8)).toEqual([])
    expect(listen(3, -90, [1], 30)).toEqual([])
  })

  it('counts two knocks closer than the gap as one', () => {
    expect(listen(3, -60, [1, 1.15])).toHaveLength(1)
  })

  it('makes a call of the third knock within 4 s, and starts counting again', () => {
    expect(listen(6, -60, [1, 1.8, 2.6]).map((h) => h.kind)).toEqual(['noise', 'noise', 'call'])
    expect(listen(8, -60, [1, 1.8, 2.6, 3.4]).map((h) => h.kind)).toEqual([
      'noise',
      'noise',
      'call',
      'noise',
    ])
  })

  it('makes no call of three knocks spread over more than 4 s', () => {
    expect(listen(10, -60, [1, 3.5, 6]).map((h) => h.kind)).toEqual(['noise', 'noise', 'noise'])
  })

  it('gets used to a television switched on, and hears a clap over it', () => {
    const ears = createEars()
    for (let t = 0; t < 2; t += STEP) hearLevel(ears, -65, STEP)
    let heard = 0
    // The television comes on, 25 dB louder, and stays on
    for (let t = 0; t < 120; t += STEP) if (hearLevel(ears, -40, STEP)) heard++
    expect(heard).toBe(1)
    expect(hearLevel(ears, -15, STEP)).toBe('noise')
  })
})

describe('hearLevel at the edges', () => {
  const heardAfter = (state: Partial<Ears>, db: number, dt: number) => {
    const ears = { ...createEars(), floor: -60, ...state }
    return hearLevel(ears, db, dt)
  }

  it('counts a rise of exactly 15 dB, and a level of exactly -50 dBFS', () => {
    expect(heardAfter({}, -45, STEP)).toBe('noise')
    expect(heardAfter({ floor: -65 }, -50, STEP)).toBe('noise')
  })

  it('counts a knock exactly one gap after the last, and keeps one exactly a call window old', () => {
    expect(heardAfter({ t: 0.5, last: 0.5 }, -30, 0.25)).toBe('noise')
    expect(heardAfter({ t: 13.75, last: 12, knocks: [10, 12] }, -30, 0.25)).toBe('call')
  })

  it('takes the first sound as the background, and hears the next one over it', () => {
    const ears = createEars()
    expect(hearLevel(ears, -60, STEP)).toBeNull()
    expect(hearLevel(ears, -30, STEP)).toBe('noise')
  })

  it('follows the room in seconds: fast to a quiet sound, slowly while a knock is up', () => {
    const quiet = { ...createEars(), floor: -60 }
    hearLevel(quiet, -55, 1)
    expect(quiet.floor).toBeCloseTo(-60 + 5 * (1 - Math.exp(-1 / 3)))
    const loud = { ...createEars(), floor: -60 }
    hearLevel(loud, -30, 1)
    expect(loud.floor).toBeCloseTo(-60 + 30 * (1 - Math.exp(-1 / 20)))
  })
})

describe('levelOf', () => {
  it('gives a full-scale square wave 0 dB and silence the bottom of the scale', () => {
    expect(levelOf([1, -1, 1, -1])).toBeCloseTo(0)
    expect(levelOf([0.1, -0.1])).toBeCloseTo(-20)
    expect(levelOf(new Float32Array(64))).toBe(-120)
  })
})
