import * as THREE from 'three'
import type { ZoneId } from '@/engine/puppy/anatomy'
import { BALL_R } from './ball'
import {
  classifyGesture,
  isTap,
  pointerMode,
  pushSample,
  takesRoomTap,
  type Gesture,
  type PointerMode,
  type Sample,
} from './input-logic'

/** Distance along the ray to a sphere, or -1 when it misses. */
export function raySphere(ray: THREE.Ray, c: THREE.Vector3, r: number): number {
  const o = ray.origin,
    d = ray.direction
  const ox = o.x - c.x,
    oy = o.y - c.y,
    oz = o.z - c.z
  const b = ox * d.x + oy * d.y + oz * d.z,
    h = b * b - (ox * ox + oy * oy + oz * oz - r * r)
  return h < 0 ? -1 : -b - Math.sqrt(h)
}

export interface PuppyHit {
  zone: ZoneId
  point: THREE.Vector3
  distance: number
}

/** The game side of the pointer: called with rays already cast from the camera. */
export interface PointerHandlers<H extends PuppyHit = PuppyHit> {
  /** The nearest puppy part under the ray, if any. */
  hit(ray: THREE.Ray): H | null
  ballInHand(): boolean
  /** A loose ball is visible and the ray passes near it. */
  onBall(ray: THREE.Ray): boolean
  free(): boolean
  petStart(hit: H, now: number): void
  petMove(hit: H, now: number, px: number): void
  /** A stroke slid off every puppy; it may come back on with `petMove`. */
  petOff?(): void
  petEnd(): void
  /** The pointer moved: puppies follow it with their eyes. */
  look(ray: THREE.Ray, now: number): void
  /** The mouse left the canvas: attention fades sooner. */
  leave(now: number): void
  gesture(g: Gesture): void
  /**
   * A tap at (x, y) pixels on the `w` × `h` canvas, on the floor or on a puppy (petting is the
   * slide), for the room to use first: true when it did, and it goes no further.
   */
  tap?(x: number, y: number, w: number, h: number): boolean
  /** Whether `tap` would take a tap there: a press on a puppy there pets only once it slides. */
  tapsAt?(x: number, y: number, w: number, h: number): boolean
}

const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

/** Wires pointer events on the canvas to the handlers; returns the unsubscribe function. */
export function attachPointer<H extends PuppyHit>(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  h: PointerHandlers<H>,
): () => void {
  const raycaster = new THREE.Raycaster(),
    ndc = new THREE.Vector2(),
    hitPoint = new THREE.Vector3()
  let mode: PointerMode | null = null
  let samples: Sample[] = []
  let last = { x: 0, y: 0 },
    start = last
  /** A press on a puppy where a tap is the room's, until it slides into a stroke. */
  let held: H | null = null
  const inCanvas = (x: number, y: number) => {
    const r = canvas.getBoundingClientRect()
    return [x - r.left, y - r.top, r.width, r.height] as const
  }
  const at = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
  const cast = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    return raycaster.ray
  }
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId)
    const ray = cast(e),
      now = performance.now()
    last = start = at(e)
    samples = [{ ...at(e), t: now }]
    if (h.ballInHand()) {
      mode = 'throw'
      return
    }
    const hit = h.hit(ray)
    mode = pointerMode(false, !!hit)
    held = hit && h.tapsAt?.(...inCanvas(e.clientX, e.clientY)) ? hit : null
    if (hit && !held) h.petStart(hit, now / 1000)
    h.look(ray, now / 1000)
    canvas.style.cursor = hit ? 'pointer' : 'default'
  }
  const move = (e: PointerEvent) => {
    const now = performance.now(),
      px = Math.hypot(e.clientX - last.x, e.clientY - last.y)
    last = at(e)
    pushSample(samples, { ...at(e), t: now })
    const ray = cast(e)
    if (mode === 'throw') return
    if (mode === 'pet' && held && !isTap(start, at(e))) {
      h.petStart(h.hit(ray) ?? held, now / 1000)
      held = null
    }
    if (mode === 'pet' && !held) {
      const hit = h.hit(ray)
      if (hit) h.petMove(hit, now / 1000, px)
      else h.petOff?.()
    }
    h.look(ray, now / 1000)
  }
  const tookTap = (e: PointerEvent) => {
    if (!mode || !takesRoomTap(mode) || !h.tap || !isTap(start, at(e))) return false
    return h.tap(...inCanvas(e.clientX, e.clientY))
  }
  const up = (e: PointerEvent) => {
    if (mode && !tookTap(e)) {
      const ray = cast(e)
      const ground = ray.intersectPlane(GROUND, hitPoint)
      h.gesture(
        classifyGesture({
          mode,
          down: start,
          samples,
          end: { ...at(e), t: performance.now() },
          onBall: h.onBall(ray),
          ground: ground && { x: ground.x, z: ground.z },
          free: h.free(),
        }),
      )
    }
    mode = null
    held = null
    h.petEnd()
    canvas.style.cursor = 'default'
  }
  const leave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') h.leave(performance.now() / 1000)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('pointerleave', leave)
  return () => {
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', up)
    canvas.removeEventListener('pointercancel', up)
    canvas.removeEventListener('pointerleave', leave)
  }
}

/** Ray test against a loose ball, with the generous radius a finger needs. */
export function rayHitsBall(ray: THREE.Ray, pos: THREE.Vector3): boolean {
  return raySphere(ray, pos, BALL_R * 3) > 0
}
