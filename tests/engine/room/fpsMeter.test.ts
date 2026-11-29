import { describe, expect, it } from 'vitest'
import { createFpsMeter } from '@/engine/room/fpsMeter'

describe('createFpsMeter', () => {
  it('reads about 60 fps from frames 16.67 ms apart', () => {
    const meter = createFpsMeter()
    for (let i = 0; i < 120; i++) meter.frame(i * (1000 / 60))
    expect(meter.fps()).toBeGreaterThan(59)
    expect(meter.fps()).toBeLessThan(61)
  })

  it('is 0 with fewer than two frames', () => {
    const meter = createFpsMeter()
    expect(meter.fps()).toBe(0)
    meter.frame(100)
    expect(meter.fps()).toBe(0)
  })

  it('stays finite and non-negative across a one second gap', () => {
    const meter = createFpsMeter()
    for (let i = 0; i < 30; i++) meter.frame(i * 16.67)
    for (let i = 0; i < 30; i++) meter.frame(1500 + i * 16.67)
    const fps = meter.fps()
    expect(Number.isFinite(fps)).toBe(true)
    expect(fps).toBeGreaterThanOrEqual(0)
  })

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

  it('keeps every frame inside the window', () => {
    const meter = createFpsMeter(1000)
    for (const at of [0, 100, 300]) meter.frame(at)
    expect(meter.fps()).toBeCloseTo(2 / 0.3)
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

  it('follows a change of rate once the old frames leave the window', () => {
    const meter = createFpsMeter(1000)
    for (let at = 0; at < 3000; at += 100) meter.frame(at)
    for (let at = 3000; at < 6000; at += 20) meter.frame(at)
    expect(meter.fps()).toBeCloseTo(50, 0)
  })
})
