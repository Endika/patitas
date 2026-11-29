import * as THREE from 'three'
import { BREEDS } from '@/domain/breeds'
import { createCare, type Care } from '@/domain/care'
import { dirtRest } from '@/engine/puppy/dirt'
import { createCoat, type CoatTouch } from '@/engine/room/bath-logic'

export type Point = [number, number, number]

/** A coat of one vertex at each of `points`, all dirty to `dirt`; the wetness is the care's. */
export function coatAt(points: Point[], care: Care = createCare(BREEDS.shiba, 0), dirt = 1) {
  const position = new Float32Array(points.flat())
  const normal = new Float32Array(position.length).fill(0)
  const coat = createCoat(dirtRest(position, normal, [0, 0, 0]), care)
  coat.dirt.field.fill(dirt)
  return coat
}

/** The finger at `at` in the rest pose, moving along `dir`, with `travel` still to use. */
export const touchAt = (at: Point, dir: Point, travel = 0): CoatTouch => ({
  bone: new THREE.Object3D(),
  local: new THREE.Vector3(...at),
  rest: new THREE.Vector3(...at),
  dir: new THREE.Vector3(...dir),
  travel,
})
