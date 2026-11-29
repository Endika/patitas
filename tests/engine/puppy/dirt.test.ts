// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { slow } from '../../slow'
import { BREEDS } from '@/domain/breeds'
import { addMess, createCare, messPenalty } from '@/domain/care'
import {
  brushAt,
  createDirt,
  createDirtField,
  DIRT_STEP,
  meanDirt,
  messDepth,
  redistributeDirt,
  scrubAt,
  dirtRest,
  soilFromMud,
  stepDirt,
  withDirt,
  type DirtRest,
} from '@/engine/puppy/dirt'
import { buildPuppyGeometry } from '@/engine/puppy/geometry'
import { meanOf, standIn as body, type Part } from './standIn'

/** Stands `secs` in mud `depth` deep, soiled the way the room does it. */
const wade = (field: Float32Array, rest: DirtRest, depth: number, secs: number) => {
  for (let t = 0; t < secs - 1e-9; t += DIRT_STEP) soilFromMud(field, rest, depth, DIRT_STEP)
}

type Weights = Partial<Record<Part | 'upFlank', number>>

/** A hand-made rest with one vertex per entry, each carrying just the weights it names. */
const restOf = (vertices: Weights[], order: number[] = []): DirtRest => {
  const of = (key: keyof Weights) => Float32Array.from(vertices, (v) => v[key] ?? 0)
  return {
    position: new Float32Array(vertices.length * 3),
    paw: of('paw'),
    belly: of('belly'),
    muzzle: of('muzzle'),
    back: of('back'),
    flank: of('flank'),
    upFlank: of('upFlank'),
    order: Float32Array.from(vertices, (_, i) => order[i] ?? 0),
    reach: Uint32Array.from(vertices, (_, i) => i),
  }
}

describe('dirt', () => {
  it('starts clean, one value per vertex', () => {
    const f = createDirtField(7)
    expect(f).toBeInstanceOf(Float32Array)
    expect([...f]).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(meanDirt(f)).toBe(0)
  })

  it('3 s in the puddle soils the paws much more than the back', () => {
    const { rest, parts } = body()
    const f = createDirtField(parts.length)
    wade(f, rest, 1, 3)
    expect(meanOf(f, parts, 'paw')).toBeGreaterThan(0.7)
    expect(meanOf(f, parts, 'back')).toBe(0)
    for (const v of f) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('soils paws first, then the belly, then the tip of the muzzle, deeper and longer', () => {
    const { rest, parts } = body()
    const at = (depth: number, secs: number) => {
      const f = createDirtField(parts.length)
      wade(f, rest, depth, secs)
      return { f, of: (p: Part) => meanOf(f, parts, p) }
    }
    const edge = at(0.2, 3)
    expect(edge.of('paw')).toBeGreaterThan(0.2)
    expect([edge.of('belly'), edge.of('muzzle')]).toEqual([0, 0])
    const middle = at(0.55, 3)
    expect(middle.of('belly')).toBeGreaterThan(0)
    expect(middle.of('muzzle')).toBe(0)
    const deep = at(1, 3)
    expect(deep.of('paw')).toBeGreaterThan(deep.of('belly'))
    expect(deep.of('belly')).toBeGreaterThan(deep.of('muzzle'))
    expect(deep.of('muzzle')).toBeGreaterThan(0)
    const long = at(1, 20)
    expect(long.of('belly')).toBeGreaterThan(deep.of('belly'))
    expect(long.of('muzzle')).toBeGreaterThan(deep.of('muzzle'))
    expect(long.of('back')).toBe(0)
  })

  it('rolling soils the back and the flanks too; standing it never does', () => {
    const { rest, parts } = body()
    const stood = createDirtField(parts.length),
      rolled = createDirtField(parts.length)
    wade(stood, rest, 1, 2)
    for (let t = 0; t < 2 - 1e-9; t += DIRT_STEP) soilFromMud(rolled, rest, 1, DIRT_STEP, 'roll')
    expect([meanOf(stood, parts, 'back'), meanOf(stood, parts, 'flank')]).toEqual([0, 0])
    expect(meanOf(rolled, parts, 'back')).toBeGreaterThan(0.2)
    expect(meanOf(rolled, parts, 'flank')).toBeGreaterThan(0.2)
    expect(meanOf(rolled, parts, 'belly')).toBeGreaterThan(meanOf(stood, parts, 'belly'))
    expect(meanDirt(rolled)).toBeGreaterThan(2 * meanDirt(stood))
  })

  // Building a real mesh takes a few seconds
  it(
    'one roll leaves the back and the flank it lies on about half dirty, the other flank and the top of the head far less',
    { timeout: slow(30_000) },
    () => {
      const built = buildPuppyGeometry(BREEDS.dorado),
        g = built.geometry,
        A = built.anatomy
      const pos = g.attributes.position!.array,
        nrm = g.attributes.normal!.array,
        bone = g.attributes.skinIndex!.array,
        weight = g.attributes.skinWeight!.array
      const rest = dirtRest(pos, nrm, A.nose.c),
        n = pos.length / 3,
        field = createDirtField(n)
      for (let t = 0; t < 2 - 1e-9; t += DIRT_STEP) soilFromMud(field, rest, 1, DIRT_STEP, 'roll')
      let top = 0
      for (let i = 0; i < n; i++) top = Math.max(top, pos[i * 3 + 1]!)
      const heads = new Set([
        A.bi.head,
        ...Object.keys(A.bi)
          .filter((k) => k.startsWith('ear'))
          .map((k) => A.bi[k]),
      ])
      const bands = {
        back: [] as number[],
        under: [] as number[],
        over: [] as number[],
        head: [] as number[],
      }
      for (let i = 0; i < n; i++) {
        const y = pos[i * 3 + 1]! / top,
          up = nrm[i * 3 + 1]!,
          across = nrm[i * 3]!
        let onHead = 0
        for (let k = 0; k < 4; k++) if (heads.has(bone[i * 4 + k]!)) onHead += weight[i * 4 + k]!
        if (up > 0.6 && onHead > 0.5) bands.head.push(i)
        else if (up > 0.6 && y > 0.5 && y < 0.8) bands.back.push(i)
        // It rolls onto the flank facing −x
        if (y > 0.35 && y < 0.75 && across < -0.7) bands.under.push(i)
        if (y > 0.35 && y < 0.75 && across > 0.7) bands.over.push(i)
      }
      const mean = (band: number[]) => band.reduce((s, i) => s + field[i]!, 0) / band.length
      for (const band of [bands.back, bands.under]) {
        expect(mean(band)).toBeGreaterThan(0.35)
        expect(mean(band)).toBeLessThan(0.55)
      }
      expect(mean(bands.over)).toBeLessThan(mean(bands.under) / 2)
      expect(mean(bands.head)).toBeLessThan(0.06)
    },
  )

  it('digging soils the paws, belly and muzzle faster, and not the back', () => {
    const { rest, parts } = body()
    const stood = createDirtField(parts.length),
      dug = createDirtField(parts.length)
    wade(stood, rest, 1, 1)
    for (let t = 0; t < 1 - 1e-9; t += DIRT_STEP) soilFromMud(dug, rest, 1, DIRT_STEP, 'dig')
    for (const part of ['paw', 'belly', 'muzzle'] as const)
      expect(meanOf(dug, parts, part)).toBeGreaterThan(1.5 * meanOf(stood, parts, part))
    expect(meanOf(dug, parts, 'back')).toBe(0)
  })

  it('says whether anything changed, and nothing changes out of the mud', () => {
    const { rest, parts } = body()
    const f = createDirtField(parts.length)
    expect(soilFromMud(f, rest, 0, 1)).toBe(false)
    expect(soilFromMud(f, rest, 1, 0.1)).toBe(true)
  })

  it('scrubAt cleans only inside its radius, most at the middle', () => {
    const { rest, parts, position } = body()
    const f = createDirtField(parts.length).fill(1)
    const point = { x: 0, y: 0.5, z: 0 }
    expect(scrubAt(f, rest, point, 0.1, 0.5)).toBe(true)
    let inside = 0
    parts.forEach((_, i) => {
      const d = Math.hypot(
        position[i * 3]! - point.x,
        position[i * 3 + 1]! - point.y,
        position[i * 3 + 2]! - point.z,
      )
      if (d >= 0.1) expect(f[i]).toBe(1)
      else {
        inside++
        expect(f[i]).toBeLessThan(1)
        if (d < 0.02) expect(f[i]).toBeLessThan(0.6)
      }
    })
    expect(inside).toBeGreaterThan(3)
    expect(scrubAt(f, rest, { x: 3, y: 3, z: 3 }, 0.1, 0.5)).toBe(false)
  })

  it('brushAt takes off some dry dirt in its radius, less than scrubbing', () => {
    const { rest, parts } = body()
    const scrubbed = createDirtField(parts.length).fill(1),
      brushed = createDirtField(parts.length).fill(1)
    const point = { x: 0, y: 0.5, z: 0 }
    scrubAt(scrubbed, rest, point, 0.1, 0.5)
    brushAt(brushed, rest, point, 0.1, 0.5)
    expect(meanDirt(brushed)).toBeLessThan(1)
    expect(meanDirt(brushed)).toBeGreaterThan(meanDirt(scrubbed))
    parts.forEach((_, i) => {
      if (scrubbed[i] === 1) expect(brushed[i]).toBe(1)
    })
  })

  it('cleanliness is 1 − mean dirt, and stays so through saving the level and loading it', () => {
    const { rest, parts } = body()
    const f = createDirtField(parts.length)
    wade(f, rest, 1, 6)
    const care = withDirt(createCare(BREEDS.shiba, 0), f)
    expect(care.cleanliness).toBeCloseTo(1 - meanDirt(f), 6)
    expect(care.cleanliness).toBeLessThan(1)

    const saved = JSON.parse(JSON.stringify(care)) as typeof care
    const loaded = createDirtField(parts.length)
    redistributeDirt(loaded, rest, 1 - saved.cleanliness)
    expect(meanDirt(loaded)).toBeCloseTo(meanDirt(f), 3)
    expect(withDirt(saved, loaded).cleanliness).toBeCloseTo(saved.cleanliness, 3)
    // Spread by height: the paws carry it before the back
    expect(meanOf(loaded, parts, 'paw')).toBeGreaterThan(meanOf(loaded, parts, 'back'))
  })

  it('a loaded level settles on the paws, then the belly, then the muzzle, then the back', () => {
    const { rest, parts } = body()
    const at = (level: number) => {
      const f = createDirtField(parts.length)
      redistributeDirt(f, rest, level)
      return (p: Part) => meanOf(f, parts, p)
    }
    const some = at(0.3)
    expect(some('paw')).toBeGreaterThan(some('belly'))
    expect(some('belly')).toBeGreaterThan(some('muzzle'))
    expect(some('back')).toBe(0)
    const more = at(0.6)
    expect(more('belly')).toBeGreaterThan(more('muzzle'))
    expect(more('muzzle')).toBeGreaterThan(more('back'))
  })

  it('redistributeDirt keeps any level, from clean to all mud', () => {
    const { rest, parts } = body()
    for (const level of [0, 0.05, 0.3, 0.55, 0.9, 1]) {
      const f = createDirtField(parts.length)
      redistributeDirt(f, rest, level)
      expect(meanDirt(f)).toBeCloseTo(level, 3)
    }
  })

  it('stepDirt soils at most 10 times a second, and only in the mud', () => {
    const { rest, parts } = body()
    const d = createDirt(rest)
    expect(d.field.length).toBe(parts.length)
    let changes = 0
    for (let n = 0; n < 60; n++) if (stepDirt(d, 1, 1 / 60)) changes++
    expect(changes).toBeGreaterThan(0)
    expect(changes).toBeLessThanOrEqual(10)
    const before = meanDirt(d.field)
    for (let n = 0; n < 60; n++) expect(stepDirt(d, 0, 1 / 60)).toBe(false)
    expect(meanDirt(d.field)).toBe(before)
  })

  it('a mess underfoot soils the paws only, through the same steps as mud', () => {
    const legs = [{ pos: { x: 0.5, z: 0 } }, { pos: { x: 1.02, z: 1 } }]
    const under = [{ x: 1, z: 1, r: 0.05 }]
    expect(messDepth(under, legs)).toBeGreaterThan(0)
    expect(messDepth(under, [{ pos: { x: 1.1, z: 1 } }])).toBe(0)
    expect(messDepth([], legs)).toBe(0)
    const { rest, parts } = body()
    const d = createDirt(rest)
    for (let t = 0; t < 3; t += 1 / 60) stepDirt(d, messDepth(under, legs), 1 / 60)
    expect(meanOf(d.field, parts, 'paw')).toBeGreaterThan(0.3)
    expect(meanOf(d.field, parts, 'belly')).toBe(0)
    expect(meanOf(d.field, parts, 'muzzle')).toBe(0)
  })

  it('cleanliness keeps what the waiting messes take off, through saving and loading', () => {
    const { rest } = body()
    const f = createDirtField(rest.paw.length)
    wade(f, rest, 0.5, 2)
    const messy = addMess(createCare(BREEDS.shiba, 0), { kind: 'pee', x: 0, z: 0, createdAt: 0 })
    const care = withDirt(messy, f)
    expect(care.cleanliness).toBeCloseTo(1 - meanDirt(f) - messPenalty(messy))
    const loaded = createDirtField(rest.paw.length)
    redistributeDirt(loaded, rest, 1 - care.cleanliness - messPenalty(care))
    expect(withDirt(care, loaded).cleanliness).toBeCloseTo(care.cleanliness, 3)
  })

  it.each([
    ['paw', 1, 0.1, null, 0.04],
    ['paw', 0.15, 0.1, null, 0.02],
    ['paw', 1, 0.1, 'dig', 0.1],
    ['belly', 1, 0.1, null, 0.01],
    ['belly', 0.55, 0.1, null, 0.005],
    ['belly', 1, 0.1, 'dig', 0.025],
    ['belly', 1, 0.1, 'roll', 0.04],
    ['muzzle', 1, 0.1, null, 0.006],
    ['muzzle', 0.8, 0.1, null, 0.003],
    ['muzzle', 1, 0.1, 'dig', 0.015],
    ['back', 1, 0.1, 'roll', 0.019],
    ['flank', 1, 0.1, 'roll', 0.02],
    ['upFlank', 1, 0.1, 'roll', 0.005],
  ] as const)(
    'one step on a vertex that takes only %s dirt at depth %s over %s s (%s) adds %s',
    (part, depth, dt, wallow, added) => {
      const f = createDirtField(1)
      expect(soilFromMud(f, restOf([{ [part]: 1 }]), depth, dt, wallow)).toBe(true)
      expect(f[0]).toBeCloseTo(added, 6)
    },
  )

  it('does not soil from a step that is not in the mud for any time, and not what gives nothing', () => {
    const f = createDirtField(2)
    f[1] = 1
    const rest = restOf([{ back: 1 }, { paw: 1 }])
    // Standing, the back takes nothing, and a full vertex takes no more
    expect(soilFromMud(f, rest, 1, 1)).toBe(false)
    expect([...f]).toEqual([0, 1])
    expect(soilFromMud(createDirtField(1), restOf([{ paw: 1 }]), -1, -1)).toBe(false)
  })

  it('scrubAt takes off up to the amount at the middle, squared down to nothing at the radius', () => {
    const rest = {
      ...restOf([{}, {}, {}, {}, {}, {}]),
      position: new Float32Array([
        ...[0.25, 0.5, -0.5],
        ...[1.25, 0.5, -0.5],
        ...[0.25, 0.5, 0.5],
        ...[0.25, 1.5, -0.5],
        ...[2.25, 0.5, -0.5],
        ...[3, 3, 3],
      ]),
    }
    const point = { x: 0.25, y: 0.5, z: -0.5 }
    const f = createDirtField(6).fill(1)
    expect(scrubAt(f, rest, point, 2, 0.5)).toBe(true)
    expect([...f].map((v) => Math.round(v * 1e5) / 1e5)).toEqual([
      0.5, 0.71875, 0.71875, 0.71875, 1, 1,
    ])
    // Right on the radius takes nothing, so nothing changed
    const edge = createDirtField(6).fill(1)
    edge.fill(0, 0, 4)
    expect(scrubAt(edge, rest, point, 2, 0.5)).toBe(false)
  })

  it('the mean dirt of no vertices is 0', () => {
    expect(meanDirt(new Float32Array(0))).toBe(0)
  })

  it('a level of 0 or of 1 spreads to exactly clean or exactly dirty', () => {
    const rest = restOf([{}, {}, {}], [0, 0.5, 1])
    for (const [level, v] of [
      [0, 0],
      [-1, 0],
      [1, 1],
      [2, 1],
    ] as const) {
      const f = createDirtField(3)
      redistributeDirt(f, rest, level)
      expect([...f]).toEqual([v, v, v])
    }
  })

  it('stepDirt starts counting again each time it leaves the mud', () => {
    const d = createDirt(restOf([{ paw: 1 }]))
    expect(stepDirt(d, 1, DIRT_STEP / 2)).toBe(false)
    expect(stepDirt(d, 0, DIRT_STEP / 5)).toBe(false)
    expect(d.acc).toBe(0)
    expect(stepDirt(d, 1, DIRT_STEP / 2)).toBe(false)
    expect(stepDirt(d, 1, DIRT_STEP / 2)).toBe(true)
    expect(stepDirt(d, 1, DIRT_STEP)).toBe(true)
    expect(stepDirt(d, 0, 1)).toBe(false)
  })

  it('a paw on the very edge of a mess is not in it', () => {
    const under = [{ x: 1, z: 1, r: 0.5 }]
    expect(messDepth(under, [{ pos: { x: 1.5, z: 1 } }])).toBe(0)
    expect(messDepth(under, [{ pos: { x: 1.25, z: 1 } }])).toBeGreaterThan(0)
  })

  it('works out, from each vertex, how readily paws, belly, muzzle, back and flanks take mud', () => {
    const position = new Float32Array([
      ...[0.07, 0.11, 0.3],
      ...[-0.1, 0.28, 0.1],
      ...[0.15, 0.3, 0.15],
      ...[0.2, 0.3, 0.15],
      ...[0.15, 0.55, 0.62],
      ...[0, 0.03, 0.3],
      ...[0.3, 0.7, 0],
    ])
    const normal = new Float32Array([
      ...[0, -0.5, 0.87],
      ...[0.5, -0.9, 0.3],
      ...[-0.6, 0.6, 0.5],
      ...[0.6, 0.5, 0],
      ...[0, 0, 1],
      ...[0, -0.2, 0.98],
      ...[0, 0, 1],
    ])
    const rest = dirtRest(position, normal, [0.1, 0.5, 0.6])
    const got = (key: 'paw' | 'belly' | 'muzzle' | 'back' | 'flank' | 'upFlank' | 'order') =>
      [...rest[key]].map((v) => Math.round(v * 1e4) / 1e4)
    expect(got('paw')).toEqual([0.4307, 0, 0, 0, 0, 0.9348, 0])
    expect(got('belly')).toEqual([0.3428, 0.7627, 0, 0, 0, 0, 0])
    expect(got('muzzle')).toEqual([0, 0, 0, 0, 0.8209, 0, 0])
    expect(got('back')).toEqual([0, 0, 0.3179, 0.2479, 0, 0, 0])
    expect(got('flank')).toEqual([0, 0, 0.2372, 0, 0, 0, 0])
    expect(got('upFlank')).toEqual([0, 0.0465, 0, 0.2557, 0, 0, 0])
    expect(got('order')).toEqual([0.3679, 0.4661, 0.5714, 0.5714, 0.6306, 0.0652, 1])
    expect([...rest.reach]).toEqual([0, 1, 2, 3, 4, 5])
  })
})
