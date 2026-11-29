// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { SIT_DROP, SIT_PITCH } from '@/engine/motion/locomotion'
import { POSES, type PoseId } from '@/engine/motion/poses'
import { anatomy, type Anatomy } from '@/engine/puppy/anatomy'
import { HEAD_LEVEL, NECK_LEVEL, SLEEP } from '@/engine/puppy/behaviour'
import { field, type EllipsoidPrim, type SpherePrim } from '@/engine/puppy/sdf'
import { BALL_R } from '@/engine/room/ball'
import { bodyOf, bodyShape, createBody, shiftBody, sphereAt } from '@/engine/room/bodies'

const breeds = Object.values(BREEDS).map((b) => [b.id, b] as const)

type Point = readonly [number, number]

/** Turns (y, z) about `pivot` by `a` round x. */
const turn = ([y, z]: Point, pivot: Point, a: number): Point => {
  const dy = y - pivot[0],
    dz = z - pivot[1]
  return [
    pivot[0] + dy * Math.cos(a) - dz * Math.sin(a),
    pivot[1] + dy * Math.sin(a) + dz * Math.cos(a),
  ]
}

const joint = (A: Anatomy, name: string): Point => {
  const pos = A.bones[A.bi[name]!]!.pos
  return [pos[1], pos[2]]
}

function skull(A: Anatomy, rx: number, ry: number, rz: number, cz: number, b = A.bi.head!) {
  const base = A.prims.find((p): p is EllipsoidPrim => p.t === 1 && p.tag === 'head')!
  return { ...base, b, rx, ry, rz, cy: 0.5, cz }
}

/** The breed's anatomy with `prims` in front of its own, to see which one the shape picks. */
const withPrims = (A: Anatomy, ...prims: Anatomy['prims']): Anatomy => ({
  ...A,
  prims: [...prims, ...A.prims],
})

describe('bodyShape', () => {
  it.each(breeds)('puts every sphere of a %s inside its own mesh', (_, breed) => {
    const A = anatomy(breed),
      { stand } = bodyShape(A)
    for (const s of [stand.head, stand.chest, stand.rump])
      expect(field(A.prims, 0, s.y, s.z)).toBeLessThan(0)
  })

  it.each(breeds)('leaves room for the ball in a %s mouth outside its head', (_, breed) => {
    const A = anatomy(breed),
      { head } = bodyShape(A).stand
    const mouthY = A.mouthInfo.mY - 0.01,
      mouthZ = A.mouthInfo.mEnd + 0.045
    expect(Math.hypot(mouthY - head.y, mouthZ - head.z)).toBeGreaterThan(head.r + BALL_R)
  })

  it('reaches from the snout to the rump: head ahead of chest ahead of rump', () => {
    const { stand } = bodyShape(anatomy(BREEDS.beagle))
    expect(stand.head.z).toBeGreaterThan(stand.chest.z)
    expect(stand.chest.z).toBeGreaterThan(stand.rump.z)
    expect(stand.head.z + stand.head.r - (stand.rump.z - stand.rump.r)).toBeGreaterThan(0.8)
  })

  it.each(['chest', 'rump'] as const)(
    'pitches the %s about the spine when sitting, and drops it',
    (part) => {
      const A = anatomy(BREEDS.beagle),
        { stand, sit } = bodyShape(A)
      const [y, z] = turn([stand[part].y, stand[part].z], joint(A, 'spine'), -SIT_PITCH)
      expect(sit[part].y).toBeCloseTo(y - SIT_DROP)
      expect(sit[part].z).toBeCloseTo(z)
      expect(sit[part].r).toBe(stand[part].r)
    },
  )

  it('keeps the head level over the neck and spine when sitting', () => {
    const A = anatomy(BREEDS.beagle),
      { head } = bodyShape(A).stand
    let at: Point = [head.y, head.z]
    at = turn(at, joint(A, 'head'), SIT_PITCH * HEAD_LEVEL)
    at = turn(at, joint(A, 'neck'), SIT_PITCH * NECK_LEVEL)
    at = turn(at, joint(A, 'spine'), -SIT_PITCH)
    const { sit } = bodyShape(A)
    expect(sit.head.y).toBeCloseTo(at[0] - SIT_DROP)
    expect(sit.head.z).toBeCloseTo(at[1])
  })

  it('bows the head over the neck when asleep', () => {
    const A = anatomy(BREEDS.beagle),
      { stand, sleep } = bodyShape(A)
    let at: Point = [stand.head.y, stand.head.z]
    at = turn(at, joint(A, 'head'), SLEEP.head[0])
    at = turn(at, joint(A, 'neck'), SLEEP.neck[0])
    expect(sleep.head.y).toBeCloseTo(at[0] + POSES.sleep.y)
    expect(sleep.head.z).toBeCloseTo(at[1])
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

  it('takes the body sphere of its bone, not another sphere or another bone', () => {
    const A = anatomy(BREEDS.beagle),
      sphere = A.prims.find(
        (p): p is SpherePrim => p.t === 0 && p.tag === 'body' && p.b === A.bi.chest,
      )!
    const decoys: Anatomy['prims'] = [
      { ...sphere, b: A.bi.spine!, r: 9 },
      { ...sphere, tag: 'leg', r: 9 },
      { ...skull(A, 3, 3, 3, 0.7), b: A.bi.chest!, tag: 'body' },
    ]
    expect(bodyShape(withPrims(A, ...decoys)).stand.chest.r).toBe(sphere.r)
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

  it('sits on its rump, lies down whole and bows its head asleep', () => {
    const { stand, sit, lie, sleep } = bodyShape(anatomy(BREEDS.beagle))
    expect(stand.rump.y - sit.rump.y).toBeGreaterThan(stand.chest.y - sit.chest.y + 0.05)
    expect(sit.head.y).toBeGreaterThan(stand.head.y)
    for (const part of ['head', 'chest', 'rump'] as const)
      expect(lie[part].y - stand[part].y).toBeCloseTo(POSES.lie.y)
    expect(sleep.chest.y - stand.chest.y).toBeCloseTo(POSES.sleep.y)
    expect(stand.head.y - sleep.head.y).toBeGreaterThan(-POSES.sleep.y)
  })
})

describe('bodyOf', () => {
  const shape = bodyShape(anatomy(BREEDS.shiba))

  it('starts with empty spheres', () => {
    const zero = { x: 0, y: 0, z: 0, r: 0 }
    expect(createBody()).toEqual({ head: zero, chest: zero, rump: zero })
  })

  it('turns the spheres with the heading and writes them into the body it is given', () => {
    const out = createBody()
    expect(bodyOf({ x: 1, z: 2 }, Math.PI / 2, 'stand', shape, out)).toBe(out)
    expect(out.head.x).toBeCloseTo(1 + shape.stand.head.z)
    expect(out.head.z).toBeCloseTo(2)
    expect(out.rump.x).toBeCloseTo(1 + shape.stand.rump.z)
    bodyOf({ x: 1, z: 2 }, 0.5, 'stand', shape, out)
    expect(out.rump.x).toBeCloseTo(1 + Math.sin(0.5) * shape.stand.rump.z)
    expect(out.rump.z).toBeCloseTo(2 + Math.cos(0.5) * shape.stand.rump.z)
    expect(out.chest.y).toBe(shape.stand.chest.y)
    expect(out.chest.r).toBe(shape.stand.chest.r)
  })

  it.each([
    ['belly', 'lie'],
    ['roll', 'lie'],
    ['lie', 'lie'],
    ['sit', 'sit'],
    ['sleep', 'sleep'],
    ['stand', 'stand'],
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

  it('moves along the floor with shiftBody', () => {
    const b = bodyOf({ x: 0, z: 0 }, 0, 'lie', shape, createBody())
    shiftBody(b, 0.5, -0.25)
    expect(b).toEqual(bodyOf({ x: 0.5, z: -0.25 }, 0, 'lie', shape, createBody()))
  })
})
