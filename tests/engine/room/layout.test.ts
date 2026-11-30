// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { STRIP_HALF } from '@/engine/room/backdrop'
import { createCamera, fitCamera, type FixedCamera } from '@/engine/room/camera'
import {
  apart,
  BEDS,
  bedSizes,
  DORADO_BED,
  clearOf,
  eatPlace,
  layOut,
  matsOf,
  mudPlace,
  overStrip,
  range,
  pottyPlace,
  rugPlace,
  slotsOf,
  startHider,
  SLEEP_TURN,
  SLOT_APART,
  START_WANT,
  wantedStarts,
  BOWL_STEP,
  GRASS,
  type Oval,
  type StartPlace,
} from '@/engine/room/layout'

type Box = [d: number, side: number, radius: number, depth: number]

const oval = ([d, side, radius, depth]: Box): Oval => ({ d, side, radius, depth })
const round = (v: number) => +v.toFixed(3) + 0
const box = (o: Oval): Box => [o.d, o.side, o.radius, o.depth].map(round) as Box
const camAt = (aspect: number): FixedCamera => fitCamera(createCamera(), aspect)

describe('layOut', () => {
  it.each<[number, 1 | 2, Box, Box[], Box[], Box, [number, number, number][]]>([
    [
      0.3,
      1,
      [1.404, -0.502, 0.31, 0.446],
      [[1.7, 0.348, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      0.3,
      2,
      [1.404, -0.502, 0.31, 0.446],
      [
        [1.7, 0.221, 0.34, 0.275],
        [1.05, 0.38, 0.34, 0.275],
      ],
      [
        [0.22, 0.003, 0.13, 0.13],
        [-0.53, 0.303, 0.13, 0.13],
      ],
      [0.35, 0.492, 0.2, 0.16],
      [
        [0.85, -0.45, 0.4],
        [-0.35, -0.2, 0.4],
      ],
    ],
    [
      0.46,
      1,
      [1.404, -0.502, 0.31, 0.446],
      [[1.7, 0.356, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      0.46,
      2,
      [1.404, -0.502, 0.31, 0.446],
      [
        [1.7, 0.221, 0.34, 0.275],
        [1.05, 0.404, 0.34, 0.275],
      ],
      [
        [0.22, 0.003, 0.13, 0.13],
        [-0.53, 0.303, 0.13, 0.13],
      ],
      [0.35, 0.492, 0.2, 0.16],
      [
        [0.85, -0.45, 0.4],
        [-0.35, -0.2, 0.4],
      ],
    ],
    [
      1,
      1,
      [1.404, -0.534, 0.31, 0.446],
      [[1.7, 0.55, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      1,
      2,
      [1.404, -0.534, 0.31, 0.446],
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
        [0.9, -0.7, 0.4],
        [0.8, -0.05, 0.4],
      ],
    ],
    [
      1.23,
      1,
      [1.404, -0.663, 0.31, 0.446],
      [[1.7, 0.699, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      1.23,
      2,
      [1.404, -0.663, 0.31, 0.446],
      [
        [1.7, 0.289, 0.42, 0.34],
        [1.15, 0.977, 0.42, 0.34],
      ],
      [
        [0.27, 0.003, 0.13, 0.13],
        [0.27, 0.533, 0.13, 0.13],
      ],
      [-0.4, 0.152, 0.2, 0.16],
      [
        [1.15, -0.1, 0.25],
        [-0.15, 0.65, -0.25],
      ],
    ],
    [
      2.1,
      1,
      [1.194, -1.101, 0.457, 0.656],
      [[1.7, 1.264, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      2.1,
      2,
      [1.194, -1.101, 0.457, 0.656],
      [
        [1.7, 0.789, 0.42, 0.34],
        [1.7, 1.739, 0.42, 0.34],
      ],
      [
        [0.62, 0.082, 0.13, 0.13],
        [0.62, 0.612, 0.13, 0.13],
      ],
      [-0.4, 0.152, 0.2, 0.16],
      [
        [0.2, -0.05, 0.25],
        [0.05, 0.5, -0.25],
      ],
    ],
    [
      3.5,
      1,
      [1.058, -1.801, 0.552, 0.792],
      [[1.7, 2.173, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.15, 0.2, 0]],
    ],
    [
      3.5,
      2,
      [1.058, -1.801, 0.552, 0.792],
      [
        [1.7, 1.698, 0.42, 0.34],
        [1.7, 2.648, 0.42, 0.34],
      ],
      [
        [0.62, 0.082, 0.13, 0.13],
        [0.62, 0.612, 0.13, 0.13],
      ],
      [-0.4, 0.152, 0.2, 0.16],
      [
        [0.2, -0.05, 0.25],
        [0.05, 0.5, -0.25],
      ],
    ],
    [
      0.84,
      2,
      [1.404, -0.502, 0.31, 0.446],
      [
        [1.7, 0.272, 0.4, 0.324],
        [0.95, 0.483, 0.4, 0.324],
      ],
      [
        [0.12, 0.003, 0.13, 0.13],
        [-0.48, 0.403, 0.13, 0.13],
      ],
      [-0.4, -0.352, 0.2, 0.16],
      [
        [0.15, -0.45, 0.4],
        [0.95, -0.25, 0.4],
      ],
    ],
    [
      0.7,
      2,
      [1.404, -0.502, 0.31, 0.446],
      [
        [1.7, 0.255, 0.38, 0.308],
        [1, 0.44, 0.38, 0.308],
      ],
      [
        [0.12, 0.003, 0.13, 0.13],
        [-0.48, 0.403, 0.13, 0.13],
      ],
      [0.4, 0.532, 0.2, 0.16],
      [
        [0.95, -0.25, 0.4],
        [-0.45, -0.05, 0.4],
      ],
    ],
    [
      0.55,
      2,
      [1.404, -0.502, 0.31, 0.446],
      [
        [1.7, 0.221, 0.34, 0.275],
        [1.05, 0.421, 0.34, 0.275],
      ],
      [
        [0.27, 0.003, 0.13, 0.13],
        [-0.48, 0.303, 0.13, 0.13],
      ],
      [0.4, 0.492, 0.2, 0.16],
      [
        [0.1, -0.4, 0.4],
        [-0.45, -0.15, 0.4],
      ],
    ],
  ])(
    'at aspect %f for %i: the puddle, beds, bowls, scale and starts',
    (aspect, puppies, mud, beds, bowls, scale, starts) => {
      const cam = camAt(aspect)
      expect(box(mudPlace(cam))).toEqual(mud)
      const layout = layOut(cam, puppies, mudPlace(cam))
      expect(layout.fallback).toBe(false)
      expect(layout.beds.map(box)).toEqual(beds)
      expect(layout.bowls.map(box)).toEqual(bowls)
      expect(box(layout.scale)).toEqual(scale)
      expect(
        layout.starts.map((s) => [round(s.d), round(s.side), round((s as StartPlace).heading)]),
      ).toEqual(starts)
    },
  )
})

describe('layOut round a puddle in the way', () => {
  it.each<[string, number, 1 | 2, Box, Box[], Box[], Box, [number, number][], boolean]>([
    [
      'on the bowl',
      1,
      1,
      [0.62, 0.082, 0.2, 0.2],
      [[1.7, 0.55, 0.48, 0.39]],
      [[0.57, 0.532, 0.13, 0.13]],
      [-0.4, 0.152, 0.2, 0.16],
      [[0.1, 0.45]],
      false,
    ],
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
      'on the scale, which goes out on the grass',
      1,
      2,
      [-0.4, 0.152, 0.3, 0.3],
      [
        [1.7, 0.255, 0.38, 0.308],
        [1.05, 0.685, 0.38, 0.308],
      ],
      [
        [0.62, 0.082, 0.13, 0.13],
        [0.02, 0.482, 0.13, 0.13],
      ],
      [-0.55, -0.432, 0.2, 0.16],
      [
        [0.65, -0.35],
        [0.2, -0.05],
      ],
      false,
    ],
    [
      'on the house floor of a wide screen, the scale goes out on the grass by the strip',
      2,
      1,
      [-0.3, 0.9, 0.7, 1],
      [[1.7, 1.199, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, -0.352, 0.2, 0.16],
      [[0.15, 0.1]],
      false,
    ],
    [
      'on all the floor of a wide screen, the scale goes further out on the grass',
      2,
      1,
      [-0.5, 0.9, 1, 1],
      [[1.7, 1.199, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, -0.412, 0.2, 0.16],
      [[0.15, 0]],
      false,
    ],
    [
      'on the house floor, the scale goes out on the grass by the strip',
      1,
      2,
      [-0.6, 0.3, 0.3, 0.15],
      [
        [1.7, 0.289, 0.42, 0.34],
        [0.95, 0.66, 0.42, 0.34],
      ],
      [
        [-0.13, 0.042, 0.13, 0.13],
        [-0.13, 0.572, 0.13, 0.13],
      ],
      [-0.4, -0.352, 0.2, 0.16],
      [
        [0.2, -0.5],
        [0.75, -0.05],
      ],
      false,
    ],
    [
      'on the front of the house, the scale goes out on the grass further from the camera',
      1,
      2,
      [-0.6, 0.1, 0.5, 0.3],
      [
        [1.7, 0.289, 0.42, 0.34],
        [0.95, 0.66, 0.42, 0.34],
      ],
      [
        [0.52, 0.003, 0.13, 0.13],
        [-0.08, 0.403, 0.13, 0.13],
      ],
      [-0.15, -0.392, 0.2, 0.16],
      [
        [0.95, -0.55],
        [0.4, -0.45],
      ],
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
    [
      'where no start is left, the first furniture that fits',
      1,
      2,
      [0.8, 0, 1.5, 0.8],
      [
        [1.7, 0.289, 0.42, 0.34],
        [0.95, 0.66, 0.42, 0.34],
      ],
      [
        [-0.23, 0.042, 0.13, 0.13],
        [-0.23, 0.572, 0.13, 0.13],
      ],
      [-0.4, -0.412, 0.2, 0.16],
      [
        [0.21, 0.07],
        [0.04, 0.47],
      ],
      true,
    ],
    [
      'where nothing fits, the first beds and bowls tried',
      1,
      2,
      [0.5, 0, 1.5, 0.8],
      [
        [1.7, 0.289, 0.42, 0.34],
        [1.4, 0.773, 0.42, 0.34],
      ],
      [
        [0.62, 0.082, 0.13, 0.13],
        [0.62, 0.612, 0.13, 0.13],
      ],
      [-0.4, 0, 0.2, 0.16],
      [
        [0.21, 0.07],
        [0.04, 0.47],
      ],
      true,
    ],
    [
      'where nothing fits, the first bed and bowl tried',
      1,
      1,
      [0.5, 0, 1.5, 0.8],
      [[1.7, 0.55, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0, 0.2, 0.16],
      [[0.16, 0.2]],
      true,
    ],
    [
      'where the puddle leaves room for the bowls only beyond the front of the play area, nothing fits',
      1,
      1,
      [0.2, 0.1, 1.2, 0.45],
      [[1.7, 0.55, 0.48, 0.39]],
      [[0.62, 0.082, 0.13, 0.13]],
      [-0.4, 0, 0.2, 0.16],
      [[0.16, 0.2]],
      true,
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
    [0.3, 1, [0.4, -0.352, 0.2, 0.2], [0.045, 0.342, 0.35, 0.245], [[0.62, 0.082, 0.18, 0.15]]],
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
    [0.46, 1, [0.4, -0.352, 0.2, 0.2], [0.045, 0.342, 0.35, 0.245], [[0.62, 0.082, 0.18, 0.15]]],
    [
      0.46,
      2,
      [0.4, -0.402, 0.2, 0.2],
      [-0.146, 0.212, 0.22, 0.154],
      [
        [0.22, 0.048, 0.18, 0.15],
        [-0.53, 0.303, 0.18, 0.15],
      ],
    ],
    [1, 1, [0.4, -0.352, 0.2, 0.2], [0.08, 0.392, 0.4, 0.28], [[0.62, 0.082, 0.18, 0.15]]],
    [1, 2, [0.4, -0.402, 0.2, 0.2], [0.345, 0.342, 0.35, 0.245], [[-0.13, 0.313, 0.445, 0.15]]],
    [1.23, 1, [0.45, -0.352, 0.2, 0.2], [0.1, 0.542, 0.5, 0.35], [[0.62, 0.082, 0.18, 0.15]]],
    [1.23, 2, [0.45, -0.402, 0.2, 0.2], [-0.19, 0.642, 0.3, 0.21], [[0.27, 0.313, 0.445, 0.15]]],
    [2.1, 1, [0.45, -0.352, 0.2, 0.2], [-0.15, 0.842, 0.5, 0.35], [[0.62, 0.082, 0.18, 0.15]]],
    [2.1, 2, [0.45, -0.352, 0.2, 0.2], [-0.15, 0.842, 0.5, 0.35], [[0.62, 0.347, 0.445, 0.15]]],
    [3.5, 1, [0.8, -0.352, 0.2, 0.2], [-0.2, 1.242, 0.5, 0.35], [[0.62, 0.082, 0.18, 0.15]]],
    [3.5, 2, [0.8, -0.352, 0.2, 0.2], [-0.2, 1.242, 0.5, 0.35], [[0.62, 0.347, 0.445, 0.15]]],
    [
      0.84,
      2,
      [0.4, -0.452, 0.2, 0.2],
      [0.332, 0.552, 0.26, 0.182],
      [
        [0.12, 0.048, 0.18, 0.15],
        [-0.48, 0.403, 0.18, 0.15],
      ],
    ],
    [
      0.7,
      2,
      [0.3, -0.402, 0.2, 0.2],
      [0.004, 0.512, 0.22, 0.154],
      [
        [0.12, 0.048, 0.18, 0.15],
        [-0.48, 0.403, 0.18, 0.15],
      ],
    ],
    [
      0.55,
      2,
      [0.45, -0.402, 0.2, 0.2],
      [-0.096, 0.212, 0.22, 0.154],
      [
        [0.27, 0.048, 0.18, 0.15],
        [-0.48, 0.303, 0.18, 0.15],
      ],
    ],
  ])('at aspect %f for %i', (aspect, puppies, potty, rug, mats) => {
    const cam = camAt(aspect)
    const mud = mudPlace(cam)
    const layout = layOut(cam, puppies, mud)
    expect(box(pottyPlace(layout, mud, cam))).toEqual(potty)
    expect(box(rugPlace(layout, cam)!)).toEqual(rug)
    expect(matsOf(layout.bowls).map(box)).toEqual(mats)
  })
})

const O = (radius: number, depth: number, d = 0, side = 0): Oval => ({ d, side, radius, depth })

describe('apart', () => {
  it.each([
    ['across, exactly the gap between the rims', O(0.5, 0.125), O(0.25, 0.125, 0, 1), true],
    ['across, a hair inside it', O(0.5, 0.125), O(0.25, 0.125, 0, 0.99), false],
    ['along, exactly the gap between the rims', O(0.5, 0.125), O(0.25, 0.125, 0.5, 0), true],
    ['along, a hair inside it', O(0.5, 0.125), O(0.25, 0.125, 0.49, 0), false],
    ['the other way round, across', O(0.25, 0.125), O(0.5, 0.125, 0, -1), true],
    ['on the same spot', O(0.5, 0.5), O(0.5, 0.5), false],
    [
      'diagonally, inside the oval though outside both axes',
      O(0.5, 0.125),
      O(0.25, 0.125, 0.3, 0.6),
      false,
    ],
  ])('%s', (_, a, b, expected) => {
    expect(apart(a, b, 0.25)).toBe(expected)
  })
})

describe('clearOf', () => {
  it.each<[string, Oval, Oval, number, number]>([
    ['two long ovals crossing at an angle', O(1, 0.1), O(1, 0.1), 0.4, 0.739271],
    ['a long one beside a tall one', O(1, 0.1), O(0.1, 1), 0.4, 1.288372],
    ['a long one beside a round one', O(1, 0.1), O(0.5, 0.5), 0.4, 1.387386],
    ['a tall one beside a wide one', O(0.1, 1), O(0.6, 0.15), 0.8, 1.091547],
    ['a tall one beside a round one', O(0.1, 1), O(0.5, 0.5), 1.2, 1.41821],
    ['a wide one beside a small round one', O(0.6, 0.15), O(0.15, 0.15), 0.4, 0.722483],
    ['two tall ones nearly side by side', O(0.1, 1), O(0.1, 1), 1.2, 0.789332],
    ['a wide one beside a round one', O(0.6, 0.15), O(0.5, 0.5), 0.4, 1.118069],
    ['a tall one beside a small round one', O(0.1, 1), O(0.15, 0.15), 1.2, 0.857722],
    ['a long one beside a small round one', O(1, 0.1), O(0.15, 0.15), 0.4, 0.814112],
    ['a tall one beside a round one, closer to the view', O(0.1, 1), O(0.5, 0.5), 0.8, 0.966474],
    ['a wide one beside a long one', O(0.6, 0.15), O(1, 0.1), 0.4, 0.832752],
    ['two round ones along an axis', O(0.5, 0.5), O(0.5, 0.5), 0, 1.1],
  ])('%s: the gap is kept from the boundary out', (_, a, b, angle, away) => {
    const at = (r: number): Oval => ({ ...b, d: r * Math.sin(angle), side: r * Math.cos(angle) })
    expect(clearOf(a, at(away + 1e-5), 0.1)).toBe(true)
    expect(clearOf(a, at(away - 1e-5), 0.1)).toBe(false)
  })

  it('is false on the same spot and true far away', () => {
    expect(clearOf(O(0.5, 0.5), O(0.5, 0.5), 0.1)).toBe(false)
    expect(clearOf(O(1, 0.1), O(0.1, 1, 5, 5), 0.1)).toBe(true)
  })

  it('is false for a small oval wholly inside a big one', () => {
    expect(clearOf(O(1, 1), O(0.1, 0.1, 0.2, 0.2), 0.1)).toBe(false)
  })

  it('turns away a long oval that apart lets pass a little too close', () => {
    const a = O(1, 0.1),
      b = O(0.1, 1, 0.487, 1.151)
    expect(apart(a, b, 0.1)).toBe(true)
    expect(clearOf(a, b, 0.1)).toBe(false)
  })
})

describe('the places a puppy stands at', () => {
  it('eats behind its bowl, as the camera sees it', () => {
    expect(eatPlace({ d: 0.5, side: -0.25 })).toEqual({ d: 0.85, side: -0.25 })
  })

  it("lists each puppy's bed and eating place, then the scale", () => {
    const beds = [O(0.4, 0.3, 1.7, 0.5), O(0.4, 0.3, 1.2, 0.9)],
      bowls = [O(0.13, 0.13, 0.2, 0.1), O(0.13, 0.13, 0.4, 0.3)],
      scale = O(0.2, 0.16, -0.4, 0.2)
    expect(slotsOf({ beds, bowls, scale })).toEqual({
      own: [
        [beds[0], { d: 0.55, side: 0.1 }],
        [beds[1], { d: 0.75, side: 0.3 }],
      ],
      scale,
    })
  })

  it.each([
    [1, [{ d: 0.16, side: 0.2 }]],
    [
      2,
      [
        { d: 0.21, side: 0.07 },
        { d: 0.04, side: 0.47 },
      ],
    ],
  ] as const)('wants %i start(s) near the middle, without their headings', (puppies, places) => {
    expect(wantedStarts(puppies)).toEqual(places)
    expect(START_WANT[puppies - 1]).toHaveLength(puppies)
  })
})

describe('overStrip', () => {
  it.each([
    [0.4, 0.06],
    [0.48, 0.064],
    [1000, 2 * STRIP_HALF],
  ])('lets a bed of radius %f lie %f over the strip', (radius, over) => {
    expect(overStrip({ radius })).toBeCloseTo(over, 6)
  })
})

describe('sleepers in two beds one behind the other', () => {
  it.each([0.3, 0.46, 1, 1.23])(
    'at aspect %f the one at the back turns its head clear of the bed in front',
    (aspect) => {
      const cam = camAt(aspect)
      const [back, front] = layOut(cam, 2, mudPlace(cam)).beds as [Oval, Oval]
      expect(back.d).toBeGreaterThan(front.d)
      const head = {
        d: back.d - 0.41 * Math.cos(SLEEP_TURN.behind),
        side: back.side - 0.41 * Math.sin(SLEEP_TURN.behind),
      }
      expect(Math.hypot(front.d - head.d, front.side - head.side)).toBeGreaterThanOrEqual(
        SLOT_APART,
      )
    },
  )
})

describe('range', () => {
  it.each([
    [0, 0.3, 0.1, [0, 0.1, 0.2, 0.3]],
    [0.6, 0.45, -0.05, [0.6, 0.55, 0.5, 0.45]],
    [0, 1, 0.5, [0, 0.5, 1]],
  ] as const)('walks from %f to %f in steps of %f, the end included', (from, to, step, values) => {
    const walked = range(from, to, step)
    expect(walked).toHaveLength(values.length)
    walked.forEach((v, i) => expect(v).toBeCloseTo(values[i]!, 9))
  })

  it('stays empty when the end lies the wrong way', () => {
    expect(range(1, 0, 0.5)).toEqual([])
    expect(range(0, 1, -0.5)).toEqual([])
  })
})

describe('bedSizes', () => {
  it('has one bed for a lone puppy', () => {
    expect(bedSizes(1)).toEqual([BEDS.alone])
  })

  it('shrinks the beds for two from their size down to what a curled dorado needs', () => {
    const sizes = bedSizes(2)
    expect(sizes).toHaveLength(6)
    sizes.forEach((s, i) => expect(s.radius).toBeCloseTo(0.42 - 0.02 * i, 9))
    expect(sizes.at(-1)!.radius).toBeCloseTo(DORADO_BED, 9)
    for (const { radius, depth } of sizes)
      expect(depth / radius).toBeCloseTo(BEDS.two.depth / BEDS.two.radius, 9)
  })
})

describe('startHider', () => {
  it.each([
    [1, 0.4, -0.9, 0, 0.097222],
    [1, 0.8, -0.6, 0.4, 0.694444],
    [1, 1, -0.3, 1.5, 0.944444],
    [1, 1.2, 0, 0, 0.055556],
    [1, 0.4, -0.6, 1.5, 0.979167],
    [1, 1, -0.9, 0.4, 0.055556],
    [1, 0.4, 0.6, 0.4, 0],
    [1, 1.2, -0.9, 1.5, 0.486111],
    [2.1, 0.4, -0.3, 0, 0.041667],
    [2.1, 0.8, -0.9, 0.4, 0.743056],
  ])(
    'at aspect %f, a puppy at depth %f side %f turned to %f hides %f of the puddle',
    (aspect, d, side, heading, share) => {
      const cam = camAt(aspect)
      expect(startHider(cam, mudPlace(cam))(d, side, heading)).toBeCloseTo(share, 5)
    },
  )

  it('measures every point of the grid on its own, the last one too', () => {
    const cam = camAt(3.5),
      mud = mudPlace(cam)
    const shared = startHider(cam, mud),
      alone = startHider(cam, mud)
    shared(0.95, 1.5, cam.az)
    expect(alone(1, -1.45, cam.az)).toBeGreaterThan(0)
    expect(shared(1, -1.45, cam.az)).toBe(alone(1, -1.45, cam.az))
    expect(shared(1.2, 1.5, cam.az)).toBe(alone(1.2, 1.5, cam.az))
  })
})

describe('mudPlace', () => {
  it.each<[number, Box]>([
    [0.1, [1.311132, -0.448615, 0.256615, 0.539047]],
    [0.2, [1.368496, -0.47918, 0.28718, 0.481676]],
    [0.25, [1.393847, -0.495206, 0.303206, 0.456217]],
    [0.3, [1.4045, -0.5025, 0.3105, 0.4455]],
    [3.5, [1.058, -1.800753, 0.552, 0.792]],
  ])('at aspect %f the puddle lies at %j', (aspect, [d, side, radius, depth]) => {
    const mud = mudPlace(camAt(aspect))
    expect(mud.d).toBeCloseTo(d, 5)
    expect(mud.side).toBeCloseTo(side, 5)
    expect(mud.radius).toBeCloseTo(radius, 5)
    expect(mud.depth).toBeCloseTo(depth, 5)
  })
})

describe('pottyPlace', () => {
  const cam = camAt(1)
  const layout = () => layOut(cam, 1, mudPlace(cam))

  it.each<[string, Box, Box]>([
    [
      'at the best of the grass clear of the puddle',
      [0.8, -0.5, 0.6, 0.5],
      [-0.2, -0.352, 0.2, 0.2],
    ],
    [
      'at the farthest from a puddle that covers the grass',
      [0.8, -0.5, 3, 3],
      [-0.45, -0.352, 0.2, 0.2],
    ],
    [
      'near the middle of the room for a puddle at the back',
      [1.4, -0.5, 0.3, 0.4],
      [0.4, -0.352, 0.2, 0.2],
    ],
  ])('squats %s', (_, mud, potty) => {
    expect(box(pottyPlace(layout(), oval(mud), cam))).toEqual(potty)
  })

  it('squats by the strip, mid-depth, where the screen leaves no grass to try', () => {
    const narrow = createCamera()
    narrow.tanH = 0.05
    expect(box(pottyPlace(layout(), mudPlace(cam), narrow))).toEqual([0.8, -0.352, 0.2, 0.2])
  })
})

describe('matsOf', () => {
  const bowl = (d: number, side: number) => O(0.13, 0.13, d, side)

  it.each<[string, Oval[], Box[]]>([
    ['under a lone bowl', [bowl(0.5, 0.3)], [[0.5, 0.3, 0.18, 0.15]]],
    [
      'under a lone bowl, moved off the grass',
      [bowl(0.5, -0.1)],
      [[0.5, GRASS + 0.18, 0.18, 0.15]],
    ],
    [
      'one under two bowls side by side',
      [bowl(0.5, 0.2), bowl(0.5, 0.2 + BOWL_STEP)],
      [[0.5, 0.465, 0.18 + BOWL_STEP / 2, 0.15]],
    ],
    [
      'one under two bowls side by side, moved off the grass',
      [bowl(0.5, 0), bowl(0.5, BOWL_STEP)],
      [[0.5, GRASS + 0.18 + BOWL_STEP / 2, 0.18 + BOWL_STEP / 2, 0.15]],
    ],
    [
      'one under each of two bowls at one depth, further apart',
      [bowl(0.5, 0.2), bowl(0.5, 0.9)],
      [
        [0.5, 0.2, 0.18, 0.15],
        [0.5, 0.9, 0.18, 0.15],
      ],
    ],
    [
      'one under each of two bowls BOWL_STEP apart on a slant',
      [bowl(0.5, 0.2), bowl(0.2, 0.2 + Math.sqrt(BOWL_STEP ** 2 - 0.09))],
      [
        [0.5, 0.2, 0.18, 0.15],
        [0.2, 0.2 + Math.sqrt(BOWL_STEP ** 2 - 0.09), 0.18, 0.15],
      ],
    ],
  ])('puts a mat %s', (_, bowls, mats) => {
    const made = matsOf(bowls)
    expect(made).toHaveLength(mats.length)
    made.forEach((m, i) => {
      const [d, side, radius, depth] = mats[i]!
      expect(m.d).toBeCloseTo(d, 9)
      expect(m.side).toBeCloseTo(side, 9)
      expect(m.radius).toBeCloseTo(radius, 9)
      expect(m.depth).toBeCloseTo(depth, 9)
    })
  })
})
