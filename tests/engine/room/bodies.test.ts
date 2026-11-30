// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { type PoseId } from '@/engine/motion/poses'
import { anatomy, type Anatomy } from '@/engine/puppy/anatomy'
import { field, type EllipsoidPrim, type SpherePrim } from '@/engine/puppy/sdf'
import { bodyOf, bodyShape, createBody, sphereAt } from '@/engine/room/bodies'

function skull(A: Anatomy, rx: number, ry: number, rz: number, cz: number, b = A.bi.head!) {
  const base = A.prims.find((p): p is EllipsoidPrim => p.t === 1 && p.tag === 'head')!
  return { ...base, b, rx, ry, rz, cy: 0.5, cz }
}

/** The breed's anatomy with `prims` in front of its own, to see which one the shape picks. */
const withPrims = (A: Anatomy, ...prims: Anatomy['prims']): Anatomy => ({
  ...A,
  prims: [...prims, ...A.prims],
})

const breeds = Object.values(BREEDS).map((b) => [b.id, b] as const)

describe('bodyShape', () => {
  it.each(breeds)('puts every sphere of a %s inside its own mesh', (_, breed) => {
    const A = anatomy(breed),
      { stand } = bodyShape(A)
    for (const s of [stand.head, stand.chest, stand.rump])
      expect(field(A.prims, 0, s.y, s.z)).toBeLessThan(0)
  })

  it('takes the largest skull of the head bone, the first of equals, and reaches over the snout', () => {
    const A = anatomy(BREEDS.beagle),
      other = A.bi.chest!
    const sphereOnHead = {
      ...A.prims.find((p): p is SpherePrim => p.t === 0)!,
      b: A.bi.head!,
      r: 9,
    }
    const { head } = bodyShape(
      withPrims(
        A,
        skull(A, 0.5, 0.05, 0.3, 0.05),
        skull(A, 0.4, 0.5, 0.3, 0.1),
        skull(A, 0.4, 0.5, 0.3, 0.3),
        skull(A, 0.3, 0.3, 0.05, 0.4),
        skull(A, 0.5, 0.1, 0.01, 0.5),
        skull(A, 3, 3, 3, 0.6, other),
        { ...skull(A, 3, 3, 3, 0.7), tag: 'muzzle' },
        sphereOnHead,
      ),
    ).stand
    expect(head.z).toBeCloseTo(0.12)
    expect(head.y).toBeCloseTo(0.5)
    expect(head.r).toBeCloseTo(0.52)
  })

  it('names what is missing from an anatomy', () => {
    const A = anatomy(BREEDS.beagle),
      { spine: _, ...bi } = A.bi
    expect(() => bodyShape({ ...A, bi })).toThrow('unknown bone "spine"')
    expect(() => bodyShape({ ...A, prims: A.prims.filter((p) => p.tag !== 'body') })).toThrow(
      'no body sphere on "chest"',
    )
    expect(() => bodyShape({ ...A, prims: A.prims.filter((p) => p.tag !== 'head') })).toThrow(
      'no skull',
    )
  })
})

describe('bodyOf', () => {
  const shape = bodyShape(anatomy(BREEDS.shiba))

  it('starts with empty spheres', () => {
    const zero = { x: 0, y: 0, z: 0, r: 0 }
    expect(createBody()).toEqual({ head: zero, chest: zero, rump: zero })
  })

  it.each([
    ['roll', 'lie'],
    ['belly', 'lie'],
    ['sit', 'sit'],
    ['dig', 'stand'],
  ] as const satisfies readonly (readonly [PoseId, keyof typeof shape])[])(
    'takes the %s pose as the %s shape',
    (pose, key) => {
      const out = bodyOf({ x: 0, z: 0 }, 0.3, pose, shape, createBody())
      expect(out).toEqual(bodyOf({ x: 0, z: 0 }, 0.3, key, shape, createBody()))
      expect(out.chest.y).toBe(shape[key].chest.y)
    },
  )

  it('gives its spheres by index: head, chest, rump', () => {
    const b = createBody()
    expect([0, 1, 2].map((i) => sphereAt(b, i))).toEqual([b.head, b.chest, b.rump])
    expect(sphereAt(b, 1)).toBe(b.chest)
    expect(sphereAt(b, 2)).toBe(b.rump)
  })
})
