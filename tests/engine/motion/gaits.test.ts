import { describe, expect, it } from 'vitest'
import { GAITS } from '@/engine/motion/gaits'

describe('GAITS', () => {
  it('gives every gait a phase for each of the four legs, as a fraction of the cycle', () => {
    for (const gait of Object.values(GAITS)) {
      expect(gait.off).toHaveLength(4)
      for (const phase of gait.off) {
        expect(phase).toBeGreaterThanOrEqual(0)
        expect(phase).toBeLessThan(1)
      }
    }
  })

  it('trots on diagonal pairs and hops with each pair close together', () => {
    const [lf, rf, lh, rh] = GAITS.trot.off
    expect([lf, rh]).toEqual([0, 0])
    expect([rf, lh]).toEqual([0.5, 0.5])
    const [hopLf, hopRf, hopLh, hopRh] = GAITS.hop.off
    expect(hopRf - hopLf).toBeLessThan(0.1)
    expect(hopRh - hopLh).toBeLessThan(0.1)
    expect(hopLh - hopLf).toBe(0.5)
  })
})
