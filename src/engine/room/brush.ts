import * as THREE from 'three'
import type { FurParams } from '@/domain/breeds'
import type { Vec3 } from '@/engine/math'
import { RUB_HOLD, type CoatTouch } from './bath-logic'
import { heartScale, HEART_LIFE, HEART_RISE, type Brush } from './brush-logic'
import { disposeTree, holdTool, type Grip } from './tool'

export const HEART_MAX = 24

export const createBrush = (): Brush => ({
  on: false,
  touched: false,
  side: 1,
  rubT: RUB_HOLD,
  shine: 0,
  joy: 0,
  heartAcc: 0,
  hearts: 0,
  heartBone: null,
  heartAt: new THREE.Vector3(),
  acc: 0,
})

/** The way a breed's fur lies, in the puppy's frame: back towards the tail and down, as it combs. */
export const grainOf = (fur: Pick<FurParams, 'comb' | 'droop'>): THREE.Vector3 =>
  new THREE.Vector3(0, -fur.droop, -fur.comb).normalize()

/** What the layer needs of a puppy in the room: its brush and the finger on it. */
export interface BrushShown {
  brush: Brush
  coatTouch: CoatTouch | null
}

export interface BrushLayer {
  hearts: THREE.InstancedMesh
  /** The brush in hand. */
  tool: THREE.Object3D
  /** After the puppies' bones are posed: floats the hearts earned and holds the brush. */
  sync(shown: readonly BrushShown[], dt: number, camera: THREE.Camera): void
  dispose(): void
}

const HEART_SIZE = 0.08,
  HEART_OUT = 0.1
/** Close to the finger, a little up and to the left, the bristles towards the spot. */
const BRUSH_GRIP: Grip = { back: 0.03, side: -0.05, up: 0.05 },
  BRUSH_SCALE = 1.6

/** A flat heart in the xy plane, about a unit across. */
function heartGeometry(): THREE.ShapeGeometry {
  // The room's heart, from its 128 px drawing
  const p = (x: number, y: number): [number, number] => [(x - 64) / 96, (64 - y) / 96]
  const s = new THREE.Shape()
  s.moveTo(...p(64, 112))
  s.bezierCurveTo(...p(10, 72), ...p(8, 30), ...p(38, 22))
  s.bezierCurveTo(...p(54, 18), ...p(62, 30), ...p(64, 40))
  s.bezierCurveTo(...p(66, 30), ...p(74, 18), ...p(90, 22))
  s.bezierCurveTo(...p(120, 30), ...p(118, 72), ...p(64, 112))
  return new THREE.ShapeGeometry(s, 8)
}

/** A small wooden brush with its bristles along +z and the handle back and up from them. */
function makeBrush(): THREE.Group {
  const g = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial({ color: '#c98f5a', roughness: 0.6 }),
    bristle = new THREE.MeshStandardMaterial({ color: '#f4ead8', roughness: 0.85 })
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.035, 0.016), wood)
  const tufts = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.028, 0.018), bristle)
  tufts.position.z = 0.016
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.07, 10), wood)
  handle.rotation.z = Math.PI / 2
  handle.position.set(0.07, 0.006, -0.004)
  g.add(back, tufts, handle)
  g.scale.setScalar(BRUSH_SCALE)
  g.visible = false
  return g
}

const tmp = new THREE.Vector3(),
  toCam = new THREE.Vector3(),
  scl = new THREE.Vector3(),
  mat = new THREE.Matrix4()

/** The hearts brushing earns and the brush in hand: a fixed pool and one model, nothing per frame. */
export function createBrushLayer(
  scene: THREE.Scene,
  random: () => number = Math.random,
): BrushLayer {
  const hearts = new THREE.InstancedMesh(
    heartGeometry(),
    // Over everything: they rise out of the coat, not from behind it
    new THREE.MeshBasicMaterial({
      color: '#e8606a',
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    }),
    HEART_MAX,
  )
  hearts.count = 0
  hearts.visible = false
  hearts.renderOrder = 100
  hearts.frustumCulled = false
  hearts.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const tool = makeBrush()
  scene.add(hearts, tool)

  const pos = new Float32Array(HEART_MAX * 3),
    age = new Float32Array(HEART_MAX).fill(HEART_LIFE)
  let cursor = 0
  /** Out of the fur towards the camera, so the coat does not hide it. */
  const spawn = (at: Vec3, camera: Vec3) => {
    toCam.copy(camera).sub(at).setLength(HEART_OUT)
    let i = cursor
    for (let n = 0; n < HEART_MAX && age[i]! < HEART_LIFE; n++) i = (i + 1) % HEART_MAX
    cursor = (i + 1) % HEART_MAX
    pos[i * 3] = at.x + toCam.x + (random() - 0.5) * 0.14
    pos[i * 3 + 1] = at.y + toCam.y + 0.04
    pos[i * 3 + 2] = at.z + toCam.z + (random() - 0.5) * 0.14
    age[i] = 0
  }

  return {
    hearts,
    tool,
    sync(shown, dt, camera) {
      let held: CoatTouch | null = null
      for (const s of shown) {
        const t = s.coatTouch
        if (s.brush.on && t) held ??= t
        const b = s.brush
        if (b.heartBone)
          for (; b.hearts > 0; b.hearts--)
            spawn(b.heartBone.localToWorld(tmp.copy(b.heartAt)), camera.position)
        b.hearts = 0
      }
      let n = 0
      for (let i = 0; i < HEART_MAX; i++) {
        if (age[i]! >= HEART_LIFE) continue
        const a = (age[i]! += dt)
        if (a >= HEART_LIFE) continue
        pos[i * 3 + 1]! += HEART_RISE * dt
        tmp.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!)
        hearts.setMatrixAt(
          n++,
          mat.compose(tmp, camera.quaternion, scl.setScalar(HEART_SIZE * heartScale(a))),
        )
      }
      hearts.count = n
      hearts.visible = n > 0
      if (n) hearts.instanceMatrix.needsUpdate = true

      tool.visible = !!held
      if (held)
        holdTool(tool, held.bone.localToWorld(tmp.copy(held.local)), camera.position, BRUSH_GRIP)
    },
    dispose() {
      scene.remove(hearts, tool)
      hearts.geometry.dispose()
      ;(hearts.material as THREE.Material).dispose()
      hearts.dispose()
      disposeTree(tool)
    },
  }
}
