// @vitest-environment node
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BREEDS } from '@/domain/breeds'
import { cleanMess, createCare, type Mess } from '@/domain/care'
import { createMessLayer } from '@/engine/room/messes'
import { CLEAN_TIME, HIT_PX, messWorld } from '@/engine/room/messes-logic'
import { onScreen, view } from './roomView'

describe('mess layer', () => {
  const pee: Mess = { kind: 'pee', x: 0, z: 0.4, createdAt: 0 }
  const poop: Mess = { kind: 'poop', x: 0.5, z: 0.9, createdAt: 0 }

  const shown = (layer: ReturnType<typeof createMessLayer>) =>
    layer.group.children.filter((c) => c.visible).length

  it('shows what is waiting and nothing else', () => {
    const { cam } = view(1)
    const layer = createMessLayer(new THREE.Scene())
    expect(shown(layer)).toBe(0)
    layer.begin()
    layer.show(pee, cam)
    layer.show(poop, cam)
    layer.end()
    layer.step(1)
    expect(shown(layer)).toBe(2)
    expect(layer.underfoot).toHaveLength(2)
    layer.dispose()
  })

  it('a finger-sized tap on a mess picks it; one off to the side does not', () => {
    const { cam, camera, w, h } = view(0.46)
    const layer = createMessLayer(new THREE.Scene())
    layer.begin()
    layer.show(pee, cam)
    layer.show(poop, cam)
    layer.end()
    expect(HIT_PX * 2).toBeGreaterThanOrEqual(44)
    const out = new THREE.Vector3()
    const p = messWorld(cam, pee, out)
    const s = onScreen(camera, p.x, p.z, w, h)
    expect(layer.hit(camera, s.x, s.y, w, h)).toBe(pee)
    expect(layer.hit(camera, s.x + HIT_PX - 2, s.y, w, h)).toBe(pee)
    expect(layer.hit(camera, s.x + HIT_PX * 2.5, s.y + HIT_PX * 2.5, w, h)).toBeNull()
    layer.dispose()
  })

  it('cleaning one fades it out with a sparkle, and it is gone from the care', () => {
    const { cam, camera, w, h } = view(1)
    const layer = createMessLayer(new THREE.Scene())
    let care = { ...createCare(BREEDS.shiba, 0), messes: [pee, poop] }
    const frame = (dt: number) => {
      layer.begin()
      for (const m of care.messes) layer.show(m, cam)
      layer.end()
      layer.step(dt)
    }
    frame(1)
    const p = messWorld(cam, poop, new THREE.Vector3())
    const s = onScreen(camera, p.x, p.z, w, h)
    const hit = layer.hit(camera, s.x, s.y, w, h)
    expect(hit).toBe(poop)
    care = cleanMess(care, hit!)
    expect(care.messes).toEqual([pee])
    frame(CLEAN_TIME / 2)
    // Still fading, and no longer underfoot or tappable
    expect(shown(layer)).toBeGreaterThanOrEqual(2)
    expect(layer.underfoot).toHaveLength(1)
    expect(layer.hit(camera, s.x, s.y, w, h)).toBeNull()
    frame(CLEAN_TIME)
    expect(shown(layer)).toBe(1)
    layer.dispose()
  })
})
