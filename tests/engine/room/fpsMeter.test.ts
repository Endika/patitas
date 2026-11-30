import { describe, expect, it } from 'vitest'
import { createFpsMeter } from '@/engine/room/fpsMeter'

describe('createFpsMeter', () => {
  it('ignores frames with the same timestamp', () => {
    const meter = createFpsMeter()
    meter.frame(5)
    meter.frame(5)
    expect(meter.fps()).toBe(0)
  })

  it('reads two frames as the rate between them', () => {
    const meter = createFpsMeter()
    meter.frame(0)
    meter.frame(100)
    expect(meter.fps()).toBeCloseTo(10)
  })

  it('keeps the frame just before the window as its start, even when exactly one window back', () => {
    const meter = createFpsMeter(1000)
    for (const at of [0, 500, 1500]) meter.frame(at)
    expect(meter.fps()).toBeCloseTo(2 / 1.5)
  })

  it('forgets frames once the second frame is older than the window', () => {
    const meter = createFpsMeter(1000)
    for (const at of [0, 500, 1501]) meter.frame(at)
    expect(meter.fps()).toBeCloseTo(1 / 1.001)
  })
})
