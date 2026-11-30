// @vitest-environment node
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { BREEDS } from '@/domain/breeds'
import { anatomy, type Anatomy } from '@/engine/puppy/anatomy'
import { legRigs, solveTwoBone, type LegRig } from '@/engine/motion/ik'

const A = anatomy(BREEDS.dorado)
const rigs = legRigs(A)
const CHAINS = [
  ['shL', 'elL', 'wrL'],
  ['shR', 'elR', 'wrR'],
  ['hipL', 'kneeL', 'hockL'],
  ['hipR', 'kneeR', 'hockR'],
] as const

const pos = (a: Anatomy, name: string) => new THREE.Vector3(...a.bones[a.bi[name]!]!.pos)

describe('legRigs', () => {
  it('builds [LF, RF, LH, RH] with the prototype bend and flex', () => {
    expect(rigs.map((r) => [r.bend, r.flex])).toEqual([
      [-1, 0.8],
      [-1, 0.8],
      [1, 0.5],
      [1, 0.5],
    ])
  })

  it('names the bone it cannot find', () => {
    const lame: Anatomy = { ...A, bi: { ...A.bi } }
    delete lame.bi.kneeL
    expect(() => legRigs(lame)).toThrow('unknown bone "kneeL"')
  })
})

describe.each([
  ['front', 0],
  ['hind', 2],
])('solveTwoBone (%s leg)', (_label, i) => {
  const rig: LegRig = rigs[i]!
  const chain = CHAINS[i]!
  const endX = pos(A, chain[2]).x - pos(A, chain[0]).x + rig.j0.x

  it('keeps the paw level against the body pitch, curling it by the swing in the air', () => {
    const target = new THREE.Vector3(endX, rig.j0.y - 0.5 * rig.l1, rig.j0.z + 0.3 * rig.l1)
    for (const [pitch, swing] of [
      [0.3, 0],
      [-0.2, 0.5],
    ] as const) {
      const [a, b, c] = solveTwoBone(rig, target, pitch, swing)
      expect(a + b + c).toBeCloseTo(-pitch + rig.flex * Math.sin(Math.PI * swing), 6)
    }
  })

  it('folds as far as the bones allow for a target too near, and stretches short of full for one too far', () => {
    const [near, far] = {
      front: [
        [-1.4711928053341428, 3.438449014380587, -1.967256209046444],
        [0.012008671296256337, 0.2247853191702292, -0.23679399046648553],
      ],
      hind: [
        [-1.3827731554266152, 1.9448234573509868, -0.5620503019243717],
        [0.29771232543649123, -1.1250602931714477, 0.8273479677349564],
      ],
    }[_label as 'front' | 'hind']!
    const tooNear = solveTwoBone(rig, new THREE.Vector3(endX, rig.j0.y, rig.j0.z + 0.001), 0, 0)
    const tooFar = solveTwoBone(rig, new THREE.Vector3(endX, rig.j0.y - 3, rig.j0.z), 0, 0)
    near!.forEach((v, k) => expect(tooNear[k]).toBeCloseTo(v, 8))
    far!.forEach((v, k) => expect(tooFar[k]).toBeCloseTo(v, 8))
  })
})
