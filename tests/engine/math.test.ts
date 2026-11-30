import { describe, expect, it } from 'vitest'
import { rng } from '@/engine/math'

describe('rng', () => {
  it('wraps a seed over 32 bits and keeps its stream across the wrap', () => {
    const roll = rng(0xfffffff0)
    expect([roll(), roll(), roll()]).toEqual([
      0.8736195750534534, 0.6622341722249985, 0.8231762400828302,
    ])
  })
})
