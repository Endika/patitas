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
