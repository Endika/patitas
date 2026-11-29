// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { slow } from '../../slow'
import { SPLIT, STRIP_HALF } from '@/engine/room/backdrop'
import { cameraPosition, clampPlay, createCamera, fitCamera, playLocal } from '@/engine/room/camera'
import { computeSpots, startPlacesOf, type Spot, type Spots } from '@/engine/room/furniture'
import { bowlMats } from '@/engine/room/furnitureModels'

const COUNTS = [1, 2] as const

const pieces = (spots: Spots): [string, Spot][] => [
  ...spots.beds.map((s, i): [string, Spot] => [`bed${i}`, s]),
  ...spots.bowls.map((s, i): [string, Spot] => [`bowl${i}`, s]),
  ['scale', spots.scale],
  ['garden', spots.garden],
  ['mud', spots.mud],
]
const named = (spots: Spots) => pieces(spots).filter(([name]) => name !== 'garden')

function view(aspect: number) {
  const cam = fitCamera(createCamera(), aspect)
  const camera = new THREE.PerspectiveCamera(cam.fov, aspect, 0.05, 60)
  cameraPosition(cam, camera.position)
  camera.lookAt(cam.target)
  camera.updateMatrixWorld()
  return { cam, camera }
}

/** A point of the footprint's ellipse: `u` across the screen, `v` towards the camera, both in -1..1. */
const at = (s: Spot, u: number, v: number) =>
  new THREE.Vector3(
    s.center.x + u * s.radius * Math.cos(s.facing) + v * s.depth * Math.sin(s.facing),
    0,
    s.center.z - u * s.radius * Math.sin(s.facing) + v * s.depth * Math.cos(s.facing),
  )

const rim = (s: Spot, n = 96) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    return at(s, Math.cos(a), Math.sin(a))
  })

/** Edge-to-edge distance between two footprints, from points along both outlines. */
const gap = (a: Spot, b: Spot) => {
  let best = Infinity
  for (const p of rim(a)) for (const q of rim(b)) best = Math.min(best, p.distanceTo(q))
  return best
}

describe('computeSpots at every aspect', () => {
  it.each(COUNTS)(
    'at every aspect from 0.3 to 3.5 in steps of 0.01 for %i, keeps every rule, in play, and the scale in the house or by the strip',
    (n) => {
      const grass = SPLIT - STRIP_HALF,
        wrong: string[] = []
      for (let k = 0; k <= 320; k++) {
        const aspect = +(0.3 + k * 0.01).toFixed(2),
          { cam } = view(aspect),
          spots = computeSpots(cam, n)
        // Below LAYOUT_ASPECT the room is laid out as for it: everything must still be in play here
        if (spots.fallback || startPlacesOf(cam, spots, n).fallback)
          wrong.push(`${aspect} fallback`)
        for (const [name, { center }] of named(spots)) {
          const [x, z] = clampPlay(cam, center.x, center.z)
          if (Math.hypot(x - center.x, z - center.z) > 1e-9)
            wrong.push(`${aspect} ${name} out of play`)
        }
        const scale = playLocal(cam, spots.scale.center.x, spots.scale.center.z)
        const inHouse = scale.side - spots.scale.radius >= SPLIT + STRIP_HALF - 1e-9
        if (!inHouse && scale.side + spots.scale.radius < grass - 0.1 - 1e-9)
          wrong.push(
            `${aspect} scale ${(grass - scale.side - spots.scale.radius).toFixed(2)} off the strip`,
          )
      }
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )

  it.each(COUNTS)(
    'at every aspect from 0.3 to 3.5 in steps of 0.01 for %i, lays a soft rug in the house, clear of every piece and mat',
    (n) => {
      const wrong: string[] = []
      for (let k = 0; k <= 320; k++) {
        const aspect = +(0.3 + k * 0.01).toFixed(2),
          { cam } = view(aspect),
          spots = computeSpots(cam, n),
          { rug } = spots
        if (!rug) {
          wrong.push(`${aspect} no rug`)
          continue
        }
        const local = (v: { x: number; z: number }) => playLocal(cam, v.x, v.z)
        const edge = rim(rug)
        // In the house, past the strip
        if (edge.some((p) => local(p).side < SPLIT + STRIP_HALF))
          wrong.push(`${aspect} off the house`)
        for (const [name, s] of named(spots).filter(([k]) => k !== 'mud'))
          if (gap(rug, s) < 0.05) wrong.push(`${aspect} on ${name}`)
        for (const mat of bowlMats(cam, spots)) {
          const m = local(mat)
          if (
            edge.some((p) => {
              const q = local(p)
              return (
                Math.abs(q.side - m.side) < mat.across + 0.05 &&
                Math.abs(q.d - m.d) < mat.along + 0.05
              )
            })
          )
            wrong.push(`${aspect} on a mat`)
        }
      }
      expect(wrong).toEqual([])
    },
    slow(60_000),
  )
})
