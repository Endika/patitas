// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { debugClock } from '@/presentation/debugClock'

describe('debugClock', () => {
  it('starts at the given hour today and keeps running', () => {
    let real = new Date(2026, 9, 18, 10, 30).getTime()
    const clock = debugClock('21:05', () => real)
    expect(clock()).toBe(new Date(2026, 9, 18, 21, 5).getTime())
    real += 5000
    expect(clock()).toBe(new Date(2026, 9, 18, 21, 5, 5).getTime())
  })

  it.each([null, '', '25:00', '7:60', 'noche', 'a21:05', '21:055'])(
    'keeps the real clock for %j',
    (at) => {
      const real = () => 1234
      expect(debugClock(at, real)).toBe(real)
    },
  )

  it.each([
    ['0:00', 0, 0],
    ['23:59', 23, 59],
  ])('accepts %s as the edge of the day', (at, h, min) => {
    const real = new Date(2026, 9, 18, 10, 30).getTime()
    expect(debugClock(at, () => real)()).toBe(new Date(2026, 9, 18, h, min).getTime())
  })
})
