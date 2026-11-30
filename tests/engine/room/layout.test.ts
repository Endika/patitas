// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createCamera, fitCamera, type FixedCamera } from '@/engine/room/camera'
import { layOut, matsOf, mudPlace, pottyPlace, rugPlace, type Oval } from '@/engine/room/layout'

type Box = [d: number, side: number, radius: number, depth: number]

const oval = ([d, side, radius, depth]: Box): Oval => ({ d, side, radius, depth })
const round = (v: number) => +v.toFixed(3) + 0
const box = (o: Oval): Box => [o.d, o.side, o.radius, o.depth].map(round) as Box
const camAt = (aspect: number): FixedCamera => fitCamera(createCamera(), aspect)

describe('layOut round a puddle in the way', () => {
  it.each<[string, number, 1 | 2, Box, Box[], Box[], Box, [number, number][], boolean]>([
    [
      'on the bowls',
      1,
      2,
      [0.62, 0.082, 0.2, 0.2],
      [
        [1.7, 0.289, 0.42, 0.34],
        [0.95, 0.66, 0.42, 0.34],
      ],
      [
        [-0.13, 0.042, 0.13, 0.13],
        [-0.13, 0.572, 0.13, 0.13],
      ],
      [-0.55, 0.272, 0.2, 0.16],
      [
        [0, -0.45],
        [1.15, -0.1],
      ],
      false,
    ],
    [
      'on the bowls, on a wider screen',
      1.32,
      2,
      [0.62, 0.082, 0.2, 0.2],
      [
        [1.7, 0.289, 0.42, 0.34],
        [1.7, 1.239, 0.42, 0.34],
      ],
      [
        [0.42, 0.482, 0.13, 0.13],
        [0.42, 1.012, 0.13, 0.13],
      ],
      [-0.4, 0.152, 0.2, 0.16],
      [
        [0.1, -0.25],
        [-0.05, 0.55],
      ],
      false,
    ],
    [
      'on the scale',
      1,
      1,
      [-0.4, 0.152, 0.3, 0.3],
      [[1.7, 0.55, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [0, 0.592, 0.2, 0.16],
      [[0.2, -0.1]],
      false,
    ],
    [
      'on the middle of the house, the scale goes out on the grass nearer the camera',
      1,
      2,
      [-0.2, 0.1, 0.5, 0.15],
      [
        [1.7, 0.221, 0.34, 0.275],
        [1.2, 0.723, 0.34, 0.275],
      ],
      [
        [0.22, 0.042, 0.13, 0.13],
        [0.22, 0.572, 0.13, 0.13],
      ],
      [-0.55, -0.372, 0.2, 0.16],
      [
        [0.25, -0.4],
        [1.1, 0.05],
      ],
      false,
    ],
  ])('%s, at aspect %f for %i', (_, aspect, puppies, mud, beds, bowls, scale, starts, fallback) => {
    const layout = layOut(camAt(aspect), puppies, oval(mud))
    expect(layout.beds.map(box)).toEqual(beds)
    expect(layout.bowls.map(box)).toEqual(bowls)
    expect(box(layout.scale)).toEqual(scale)
    expect(layout.starts.map((s) => [round(s.d), round(s.side)])).toEqual(starts)
    expect(layout.fallback).toBe(fallback)
  })
})

describe('layOut seen steeply from above', () => {
  it('finds no bed that fits in the house on a narrow screen, so it falls back', () => {
    const cam = createCamera()
    cam.el = 0.5
    fitCamera(cam, 0.3)
    const layout = layOut(cam, 1, mudPlace(cam))
    expect(layout.fallback).toBe(true)
    expect(layout.beds.map(box)).toEqual([[1.7, 0.329, 0.48, 0.39]])
  })
  it('puts the first bowls tried and the scale at the front when no bowls fit at all', () => {
    const cam = createCamera()
    cam.el = 1
    fitCamera(cam, 0.3)
    const layout = layOut(cam, 2, mudPlace(cam))
    expect(layout.fallback).toBe(true)
    expect(layout.bowls.map(box)).toEqual([
      [0.62, 0.082, 0.13, 0.13],
      [0.62, 0.612, 0.13, 0.13],
    ])
    expect(box(layout.scale)).toEqual([-0.4, 0, 0.2, 0.16])
  })
})

describe('the potty, the rug and the mats', () => {
  it.each<[number, 1 | 2, Box, Box, Box[]]>([
    [
      0.3,
      2,
      [0.4, -0.402, 0.2, 0.2],
      [-0.146, 0.212, 0.22, 0.154],
      [
        [0.22, 0.048, 0.18, 0.15],
        [-0.53, 0.303, 0.18, 0.15],
      ],
    ],
    [3.5, 2, [0.8, -0.352, 0.2, 0.2], [-0.2, 1.242, 0.5, 0.35], [[0.62, 0.347, 0.445, 0.15]]],
  ])('at aspect %f for %i', (aspect, puppies, potty, rug, mats) => {
    const cam = camAt(aspect)
    const mud = mudPlace(cam)
    const layout = layOut(cam, puppies, mud)
    expect(box(pottyPlace(layout, mud, cam))).toEqual(potty)
    expect(box(rugPlace(layout, cam)!)).toEqual(rug)
    expect(matsOf(layout.bowls).map(box)).toEqual(mats)
  })
})

describe('pottyPlace', () => {
  const cam = camAt(1)
  const layout = () => layOut(cam, 1, mudPlace(cam))

  it('squats by the strip, mid-depth, where the screen leaves no grass to try', () => {
    const narrow = createCamera()
    narrow.tanH = 0.05
    expect(box(pottyPlace(layout(), mudPlace(cam), narrow))).toEqual([0.8, -0.352, 0.2, 0.2])
  })
})
