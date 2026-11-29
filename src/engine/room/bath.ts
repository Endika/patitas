import * as THREE from 'three'
import type { Vec3 } from '@/engine/math'
import {
  FOAM_MAX,
  foamScale,
  onCoat,
  RUB_HOLD,
  spawnRate,
  type Bath,
  type CoatTouch,
} from './bath-logic'
import { disposeTree, holdTool, type Grip } from './tool'

export {
  rinse,
  SHAKE_HZ,
  SHAKE_ROLL,
  SHAKE_TIME,
  takeDryer,
  TREMBLE_HZ,
  type BathPhase,
} from './bath-logic'

export const DROP_MAX = 200

export function createBath(): Bath {
  return {
    phase: 'off',
    t: 0,
    dryer: false,
    touched: false,
    foam: Array.from({ length: FOAM_MAX }, () => ({
      bone: null,
      local: new THREE.Vector3(),
      size: 0,
      age: 0,
    })),
    foamN: 0,
    foamNext: 0,
    foamAcc: 0,
    airAcc: 0,
    blow: 0,
    blowAt: new THREE.Vector3(),
    blowDir: new THREE.Vector3(0, 0, -1),
    rubT: RUB_HOLD,
  }
}

/** What the layer needs of a puppy in the room: its bath, where it can be bathed, the finger. */
export interface BathShown {
  bath: Bath
  bathZones: readonly { bone: THREE.Object3D; off: Vec3; r: number }[]
  coatTouch: CoatTouch | null
  group: THREE.Object3D
}

export interface BathLayer {
  foam: THREE.InstancedMesh
  drops: THREE.InstancedMesh
  /** After the puppies' bones are posed: lays the foam on them, rains, splashes and blows. */
  sync(shown: readonly BathShown[], dt: number, camera: Vec3): void
  dispose(): void
}

const FOAM_R = 0.026,
  DROP_R = 0.016,
  DROP_LIFE = 1.4,
  GRAVITY = 6
/** Shaken off, drops fly out at most this fast, and up a little: they land round the puppy. */
const SPRAY_SPEED = 0.75,
  SPRAY_UP = 0.7
/** Bath spheres a puppy has at most: shower drops are tested against these. */
const MAX_SPHERES = 64
/** The shower is this high and this wide over the puppy. */
const SHOWER_Y = 1.15,
  SHOWER_HALF = 0.22

/**
 * Where the dryer is held from the spot it dries, and how big it is: up and to the left, clear of
 * a finger coming from below on the right.
 */
const DRYER_GRIP: Grip = { back: 0.12, side: -0.24, up: 0.14 },
  DRYER_SCALE = 2.5
const ONE = new THREE.Quaternion()
const tmp = new THREE.Vector3(),
  tmp2 = new THREE.Vector3(),
  scl = new THREE.Vector3(),
  mat = new THREE.Matrix4()

/** A small hair dryer with its nozzle along +z and a few streaks of air in front of it. */
function makeDryer() {
  const group = new THREE.Group()
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#7cc6b4', roughness: 0.45 }),
    darkMat = new THREE.MeshStandardMaterial({ color: '#3b3f46', roughness: 0.6 })
  const along = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2)
  const body = new THREE.Mesh(along(new THREE.CylinderGeometry(0.034, 0.03, 0.11, 20)), bodyMat)
  body.position.z = -0.02
  const back = new THREE.Mesh(along(new THREE.CylinderGeometry(0.031, 0.031, 0.01, 20)), darkMat)
  back.position.z = -0.08
  const nozzle = new THREE.Mesh(along(new THREE.CylinderGeometry(0.022, 0.027, 0.04, 16)), darkMat)
  nozzle.position.z = 0.055
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.085, 12), bodyMat)
  handle.position.set(0, -0.055, -0.035)
  handle.rotation.x = -0.25
  group.add(body, back, nozzle, handle)
  const streakGeo = along(new THREE.CylinderGeometry(0.0025, 0.0025, 0.07, 5))
  const streaks = Array.from({ length: 4 }, (_, i) => {
    const m = new THREE.Mesh(
      streakGeo,
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    )
    const a = (i / 4) * Math.PI * 2 + 0.4
    m.position.set(Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0)
    group.add(m)
    return m
  })
  group.scale.setScalar(DRYER_SCALE)
  group.visible = false
  return { group, streaks }
}

/** Foam, water drops and the hair dryer for the puppies' baths: fixed pools, nothing per frame. */
export function createBathLayer(scene: THREE.Scene, random: () => number = Math.random): BathLayer {
  const foam = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(FOAM_R, 1),
    new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#3c3f48', roughness: 0.5 }),
    FOAM_MAX,
  )
  const drops = new THREE.InstancedMesh(
    new THREE.SphereGeometry(DROP_R, 8, 6),
    new THREE.MeshStandardMaterial({
      color: '#cfe8ff',
      roughness: 0.08,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
    DROP_MAX,
  )
  for (const m of [foam, drops]) {
    m.count = 0
    m.visible = false
    m.frustumCulled = false
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(m)
  }
  const dryer = makeDryer()
  scene.add(dryer.group)

  const pos = new Float32Array(DROP_MAX * 3),
    vel = new Float32Array(DROP_MAX * 3),
    life = new Float32Array(DROP_MAX),
    /** Shower drops stop on the coat; the ones shaken off fly clear of it. */
    shower = new Uint8Array(DROP_MAX)
  let cursor = 0,
    spawnAcc = 0,
    clock = 0
  const spawn = (
    rain: boolean,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ) => {
    let i = cursor
    for (let n = 0; n < DROP_MAX && life[i]! > 0; n++) i = (i + 1) % DROP_MAX
    cursor = (i + 1) % DROP_MAX
    const j = i * 3
    pos[j] = x
    pos[j + 1] = y
    pos[j + 2] = z
    vel[j] = vx
    vel[j + 1] = vy
    vel[j + 2] = vz
    life[i] = DROP_LIFE
    shower[i] = rain ? 1 : 0
  }
  const unit = (out: Vec3) => {
    do out.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1)
    while (out.lengthSq() > 1 || out.lengthSq() < 1e-4)
    return out.normalize()
  }
  /** World centre of a bath zone, into `out`. */
  const centre = (z: BathShown['bathZones'][number], out: Vec3) =>
    z.bone.localToWorld(out.copy(z.off))
  const spheres = new Float32Array(MAX_SPHERES * 4)

  return {
    foam,
    drops,
    sync(shown, dt, camera) {
      clock += dt
      let n = 0
      for (const s of shown) {
        const b = s.bath
        for (let i = 0; i < b.foamN; i++) {
          const f = b.foam[i]!
          if (!f.bone) continue
          f.bone.localToWorld(tmp.copy(f.local))
          foam.setMatrixAt(n++, mat.compose(tmp, ONE, scl.setScalar(foamScale(b, f, i))))
        }
        const rate = spawnRate(b.phase)
        if (!rate || !s.bathZones.length) continue
        spawnAcc += rate * dt
        for (; spawnAcc >= 1; spawnAcc--) {
          if (b.phase === 'rinse') {
            const g = s.group.position
            spawn(
              true,
              g.x + (random() * 2 - 1) * SHOWER_HALF,
              SHOWER_Y,
              g.z + (random() * 2 - 1) * SHOWER_HALF,
              0,
              -2.2 - random() * 0.6,
              0,
            )
            continue
          }
          const zone = s.bathZones[Math.floor(random() * s.bathZones.length)]!
          const d = unit(tmp)
          if (d.y < -0.3) d.y = -d.y
          const c = centre(zone, tmp2)
          const speed = SPRAY_SPEED * (0.5 + 0.5 * random())
          spawn(
            false,
            c.x + d.x * zone.r,
            c.y + d.y * zone.r,
            c.z + d.z * zone.r,
            d.x * speed,
            d.y * speed + SPRAY_UP,
            d.z * speed,
          )
        }
      }
      foam.count = n
      foam.visible = n > 0
      if (n) foam.instanceMatrix.needsUpdate = true

      // Shower drops stop on the coat of the puppy being rinsed: its spheres, placed once
      let rinsed = 0
      for (const s of shown) {
        if (s.bath.phase !== 'rinse') continue
        for (const zone of s.bathZones) {
          if (rinsed === MAX_SPHERES) break
          centre(zone, tmp2).toArray(spheres, rinsed * 4)
          spheres[rinsed++ * 4 + 3] = zone.r * zone.r
        }
        break
      }

      let live = 0
      for (let i = 0; i < DROP_MAX; i++) {
        if (life[i]! <= 0) continue
        life[i]! -= dt
        const j = i * 3
        vel[j + 1]! -= GRAVITY * dt
        pos[j]! += vel[j]! * dt
        pos[j + 1]! += vel[j + 1]! * dt
        pos[j + 2]! += vel[j + 2]! * dt
        tmp.set(pos[j]!, pos[j + 1]!, pos[j + 2]!)
        if (tmp.y < 0.01 || life[i]! <= 0 || (shower[i] && onCoat(spheres, rinsed, tmp))) {
          life[i] = 0
          continue
        }
        drops.setMatrixAt(live++, mat.compose(tmp, ONE, scl.set(1, 1.5, 1)))
      }
      drops.count = live
      drops.visible = live > 0
      if (live) drops.instanceMatrix.needsUpdate = true

      let t: CoatTouch | null = null
      for (const s of shown) if (s.bath.phase === 'drying' && s.bath.dryer) t ??= s.coatTouch
      dryer.group.visible = !!t
      if (t) {
        holdTool(dryer.group, t.bone.localToWorld(tmp.copy(t.local)), camera, DRYER_GRIP)
        for (let i = 0; i < dryer.streaks.length; i++) {
          const m = dryer.streaks[i]!,
            u = (clock * 3 + i / dryer.streaks.length) % 1
          m.position.z = 0.09 + u * 0.09
          m.material.opacity = 0.55 * Math.sin(u * Math.PI)
        }
      }
    },
    dispose() {
      scene.remove(foam, drops, dryer.group)
      for (const m of [foam, drops]) {
        m.geometry.dispose()
        ;(m.material as THREE.Material).dispose()
        m.dispose()
      }
      disposeTree(dryer.group)
    },
  }
}
