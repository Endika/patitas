// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { debugClock } from '@/presentation/debugClock'

describe('debugClock', () => {
  it.each(['25:00', '7:60', 'a21:05', '21:055'])('keeps the real clock for %j', (at) => {
    const real = () => 1234
    expect(debugClock(at, real)).toBe(real)
  })

  it.each([['23:59', 23, 59]])('accepts %s as the edge of the day', (at, h, min) => {
    const real = new Date(2026, 9, 18, 10, 30).getTime()
    expect(debugClock(at, () => real)()).toBe(new Date(2026, 9, 18, h, min).getTime())
  })
})
