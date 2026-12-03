// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { anatomy } from '@/engine/puppy/anatomy'

describe('anatomy zones', () => {
  it.each(Object.values(BREEDS))('names the $id caress zones in English', (breed) => {
    const ids = new Set(anatomy(breed).zones.map((z) => z.zone))
    expect([...ids].sort()).toEqual(['back', 'belly', 'chest', 'ears', 'head', 'muzzle'])
  })
})

describe('anatomy gaze', () => {
  it.each(Object.values(BREEDS))('looks a little above and ahead of the $id head', (breed) => {
    const { look, hY, hZ } = anatomy(breed)
    expect(look[0]).toBe(0)
    expect(look[1]).toBeCloseTo(hY + 0.02)
    expect(look[2]).toBeCloseTo(hZ + 0.1)
  })
})

describe('anatomy eyes', () => {
  it.each(Object.values(BREEDS))('sets the two $id eyes mirrored on the head', (breed) => {
    const { eyes, hY } = anatomy(breed)
    expect(eyes).toHaveLength(2)
    const [[x, y, z], left] = eyes as [[number, number, number], unknown]
    expect(x).toBeGreaterThan(0)
    expect(left).toEqual([-x, y, z])
    expect(y).toBeGreaterThan(hY)
  })
})

const round = (_key: string, v: unknown) =>
  typeof v === 'number' ? Math.round(v * 1e4) / 1e4 + 0 : v
const line = (v: unknown) => JSON.stringify(v, round)

describe('anatomy layout', () => {
  it.each(Object.values(BREEDS))('lays out the $id skeleton, solids and landmarks', (breed) => {
    const { prims, bones, bi, eyeBalls, lidColor: _lid, ...rest } = anatomy(breed)
    const text = [
      ...bones.map(line),
      line(bi),
      ...prims.map(line),
      ...eyeBalls.map(line),
      line(rest),
    ].join('\n')
    expect(text).toMatchSnapshot()
  })
})
