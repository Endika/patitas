import { describe, expect, it } from 'vitest'
import { rng } from '@/engine/math'

describe('rng', () => {
  it('gives the same numbers for the same seed, in [0, 1)', () => {
    const roll = rng(1)
    expect([roll(), roll(), roll()]).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
    ])
  })

  it('wraps a seed over 32 bits and keeps its stream across the wrap', () => {
    const roll = rng(0xfffffff0)
    expect([roll(), roll(), roll()]).toEqual([
      0.8736195750534534, 0.6622341722249985, 0.8231762400828302,
    ])
  })
})
