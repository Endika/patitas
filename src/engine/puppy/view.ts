import * as THREE from 'three'
import { BREEDS, type Breed } from '@/domain/breeds'
import {
  addMess,
  cheer,
  createCare,
  messPenalty,
  savour,
  weightStatus,
  type Care,
  type WeightStatus,
} from '@/domain/care'
import type { Puppy } from '@/domain/puppy'
import type { CollarLook, FoodId } from '@/domain/shop'
import { clamp, damp, MAX_DT, type Vec3 } from '@/engine/math'
import {
  createFetchState,
  pursueBall,
  stepFetch,
  type FetchEvents,
  type FetchState,
} from '@/engine/motion/fetch'
import { legRigs, solveTwoBone } from '@/engine/motion/ik'
import {
  createLegStates,
  createMotionState,
  goTo,
  restWorld,
  stepLocomotion,
  type BodyPose,
  type GoToOpts,
  type LegState,
  type MotionState,
} from '@/engine/motion/locomotion'
import { setPose, stepPoses, type PoseId } from '@/engine/motion/poses'
import {
  bedSlots,
  createPeer,
  createRoutineState,
  giveWay,
  goWeigh,
  holdStill,
  keepsEating,
  letGo,
  seePeer,
  stepAside,
  stepRoutine,
  staysPut,
  touch,
  tuckIn,
  wallowing,
  weighing,
  type BedSlot,
  type RoutineState,
} from '@/engine/motion/routine'
import { bounceOff, rollOut, type BallState } from '@/engine/room/ball'
import { createBath } from '@/engine/room/bath'
import {
  bathReach,
  bathSpheres,
  beginBath,
  createCoat,
  endBath,
  flushCoat,
  stepBath,
  withCoat,
  type Bath,
  type BathReach,
  type CoatTouch,
  type Coat,
} from '@/engine/room/bath-logic'
import { createBrush, grainOf } from '@/engine/room/brush'
import { beginBrush, endBrush, stepBrush, type Brush } from '@/engine/room/brush-logic'
import { bodyOf, bodyShape, createBody, type Body, type BodyShape } from '@/engine/room/bodies'
import type { ClampTo, ScaleClear } from '@/engine/room/apart'
import { cameraPosition, clampPlay, clampPlayTo, playAxes } from '@/engine/room/camera'
import { claimBall, inTheWay, separate } from '@/engine/room/crowd'
import { inMud, showBowls, type Spots } from '@/engine/room/furniture'
import { messLocal } from '@/engine/room/messes-logic'
import { raySphere, type PuppyHit } from '@/engine/room/input'
import type { Quality, RoomScene, SceneView } from '@/engine/room/scene'
import type { Anatomy, Tuple3, ZoneId } from './anatomy'
import {
  behaviourRig,
  createBehaviourState,
  LID_OPEN,
  LOW_LID,
  POINTER_ATTENTION,
  stepBehaviour,
  yawn,
  type BehaviourPose,
  type BehaviourRig,
  type BehaviourState,
} from './behaviour'
import { RIM } from './coat'
import {
  dirtRest,
  messDepth,
  mudDepth,
  redistributeDirt,
  stepDirt,
  type DirtRest,
  type Underfoot,
} from './dirt'
import { eyeTexture, lidGeometry, makeTongue, noseGeometry, shapeTongue } from './face'
import type { PuppyGeometry } from './geometry'
import {
  eyeMaterial,
  furMaterial,
  furUniforms,
  glintMaterial,
  type FurUniforms,
  lidMaterial,
  noseMaterial,
  setFurHeight,
  tongueMaterial,
} from './materials'

export type { PuppyGeometry } from './geometry'

export interface EyeRig {
  pivot: THREE.Object3D
  ball: THREE.Mesh
  lid: THREE.Mesh
  low: THREE.Mesh
}

export interface ZoneRig {
  zone: ZoneId
  bone: THREE.Bone
  /** Zone centre in the bone's frame. */
  off: THREE.Vector3
  r: number
}

/** A sphere the finger can bathe, and where its bone stands in the rest pose. */
export interface BathZone extends ZoneRig {
  rest: THREE.Vector3
}

export interface LegBones {
  up: THREE.Bone
  lo: THREE.Bone
  end: THREE.Bone
}

export interface PuppyView extends BehaviourRig, SceneView {
  puppy: Puppy
  breed: Breed
  anatomy: Anatomy
  group: THREE.Group
  bones: Record<string, THREE.Bone>
  /** Bone rest positions relative to their parents. */
  rest: Record<string, THREE.Vector3>
  eyes: EyeRig[]
  tongue: THREE.Mesh
  /** Round its neck, hidden while it wears none. */
  collar: THREE.Group
  zones: ZoneRig[]
  /** In the order of `legs`: [LF, RF, LH, RH]. */
  legBones: LegBones[]
  legs: LegState[]
  motion: MotionState
  fetch: FetchState
  behaviour: BehaviourState
  routine: RoutineState
  /** Kept in memory while the room is open. */
  care: Care
  /** Its mood as last seen, and how much of its rises since is still to cheer up its care. */
  moodWas: number
  joy: number
  /**
   * How full its own bowl is, 0 to 1: kept with the puppy rather than in the furniture, so a
   * bowl laid out anew shows it again.
   */
  bowl: number
  /** The special food in its bowl, if any: its effect comes once the bowl is eaten up. */
  food: FoodId | null
  /** Its place in the room's order: which bed and bowl are its. */
  place: number
  /**
   * Its own dirt and wetness on the breed's shared mesh: `care.cleanliness` is 1 − the mean dirt
   * and `care.wet` the mean wetness.
   */
  coat: Coat
  /** The GPU copy of `coat.packed`, marked for upload when it changes. */
  coatAttr: THREE.BufferAttribute
  /** The fur shader's uniforms, this puppy's own. */
  fur: FurUniforms
  bath: Bath
  bathZones: BathZone[]
  /** Where else on the coat a stroke reaches. */
  bathReach: BathReach
  /** The finger scrubbing, drying or brushing it, or null. */
  coatTouch: CoatTouch | null
  brush: Brush
  /** The way its fur lies, for the brush. */
  grain: THREE.Vector3
  /** What the scale read the last time it was weighed, and how that is for its breed. */
  weighed: { kg: number; status: WeightStatus } | null
  /** Seconds to the next «z» while asleep. */
  snoreT: number
  /** Where a held ball sits, in the jaw's frame. */
  mouth: THREE.Vector3
  /** How far in front of the body the mouth picks up the ball. */
  reach: number
  /** The spheres the ball and the other puppies meet, where they were this frame. */
  body: Body
  /** Its breed's spheres in its own frame, pose by pose. */
  shape: BodyShape
  /** Shows `q.shells` fur layers. */
  setQuality(q: Quality): void
  dispose(): void
}

const LEG_BONES: [string, string, string][] = [
  ['shL', 'elL', 'wrL'],
  ['shR', 'elR', 'wrR'],
  ['hipL', 'kneeL', 'hockL'],
  ['hipR', 'kneeR', 'hockR'],
]

/** Upper, middle and paw rotations of the right hind leg while it scratches. */
const SCRATCH: Tuple3 = [-0.85, 0.55, -0.35]

const GLINTS: [Tuple3, number, number][] = [
  [[0.36, 0.4, 0.84], 0.12, 0.9],
  [[-0.26, -0.28, 0.92], 0.05, 0.5],
]

const Z = new THREE.Vector3(0, 0, 1)

/** The puppies' motions and bodies, gathered each frame without a new array. */
const crowd: MotionState[] = []
const bodies: Body[] = []
const routines: RoutineState[] = []
const clamps = new WeakMap<RoomScene, (x: number, z: number) => [number, number]>()
const clampsTo = new WeakMap<RoomScene, ClampTo>()
/** Who may step aside for a chase this frame, and who stays put, in the order of the views. */
const free: boolean[] = [],
  fixed: boolean[] = []
/** Touched this recently (pointer seconds), a puppy is the player's: no chase moves it. */
const TOUCHED = 3

/** One in-place clamp to the play area per room. */
function clampToIn(room: RoomScene): ClampTo {
  let c = clampsTo.get(room)
  if (!c) {
    c = (p) => clampPlayTo(room.cam, p)
    clampsTo.set(room, c)
  }
  return c
}

/** One clamp to the play area per room, rather than a closure each frame. */
function clampIn(room: RoomScene): (x: number, z: number) => [number, number] {
  let c = clamps.get(room)
  if (!c) {
    c = (x, z) => clampPlay(room.cam, x, z)
    clamps.set(room, c)
  }
  return c
}

const noWade = () => null
const wades = new WeakMap<Spots, (x: number, z: number) => Vec3 | null>()

/** One `wade` per furniture layout: its spots are updated in place, so the closure keeps up. */
function wadeIn(spots: Spots | undefined): (x: number, z: number) => Vec3 | null {
  if (!spots) return noWade
  let wade = wades.get(spots)
  if (!wade) {
    wade = (x, z) => (inMud(spots, x, z) > 0 ? spots.mud.center : null)
    wades.set(spots, wade)
  }
  return wade
}

const dirtRests = new WeakMap<THREE.BufferGeometry, DirtRest>()

/** Where mud reaches on a breed's mesh: worked out once for the geometry every view shares. */
function restOf(geometry: THREE.BufferGeometry, A: Anatomy): DirtRest {
  let rest = dirtRests.get(geometry)
  if (!rest) {
    rest = dirtRest(
      geometry.attributes.position!.array,
      geometry.attributes.normal!.array,
      A.nose.c,
    )
    dirtRests.set(geometry, rest)
  }
  return rest
}

/**
 * A geometry of the puppy's own over the breed's shared one: the same attribute objects, so the
 * GPU keeps one copy of the mesh, plus this puppy's `coat` (dirt and wetness).
 */
export function ownGeometry(shared: THREE.BufferGeometry, coat: THREE.BufferAttribute) {
  const g = new THREE.BufferGeometry()
  for (const [name, a] of Object.entries(shared.attributes)) g.setAttribute(name, a)
  g.setIndex(shared.index)
  g.setAttribute('coat', coat)
  return g
}

/** Frees only what the puppy owns: disposing drops every GPU buffer the geometry still lists. */
export function disposeOwn(own: THREE.BufferGeometry, shared: THREE.BufferGeometry) {
  for (const name of Object.keys(shared.attributes)) own.deleteAttribute(name)
  own.setIndex(null)
  own.dispose()
}

/** How much of the fur a collar presses down: it sits on it, not on the skin or the tips. */
const COLLAR_ON_FUR = 0.55
const COLLAR_COLOUR: Record<CollarLook, string> = {
  red: '#c43e37',
  blue: '#356bb5',
  gold: '#dca22a',
}

/**
 * A strap round the neck at `at`, along `axis`, with a little round tag in front, under the chin;
 * placed in the frame of the neck bone at `neck`, hidden until worn.
 */
function collarRig(
  { at, axis, r }: { at: Tuple3; axis: Tuple3; r: number },
  fur: number,
  neck: Tuple3,
): THREE.Group {
  const g = new THREE.Group()
  const radius = r + fur * COLLAR_ON_FUR
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.014, 10, 48),
    new THREE.MeshStandardMaterial({ roughness: 0.55 }),
  )
  strap.scale.z = 1.6
  strap.castShadow = true
  const tag = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.006, 20).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#e6c25a', metalness: 0.7, roughness: 0.3 }),
  )
  // Hanging from the strap's lowest front point
  tag.position.set(0, -radius - 0.016, 0)
  g.add(strap, tag)
  g.position.set(at[0] - neck[0], at[1] - neck[1], at[2] - neck[2])
  g.quaternion.setFromUnitVectors(Z, new THREE.Vector3(...axis))
  g.visible = false
  return g
}

/** Puts `collar` on the puppy, or takes its collar off. */
export function setCollar(view: Pick<PuppyView, 'collar'>, collar: CollarLook | null): void {
  view.collar.visible = !!collar
  if (!collar) return
  const strap = view.collar.children[0] as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >
  strap.material.color.set(COLLAR_COLOUR[collar])
}

/** Builds the skinned, furred puppy with its eyes, nose and tongue and adds it to the room. */
export function mountPuppyView(
  room: RoomScene,
  puppy: Puppy,
  built: PuppyGeometry,
  quality: Quality,
  place: { x: number; z: number; heading?: number } = { x: 0, z: 0 },
  care: Care = createCare(BREEDS[puppy.breedId], 0),
): PuppyView {
  const breed = BREEDS[puppy.breedId]
  const { geometry, anatomy: A } = built
  const bonePos = (name: string): Tuple3 => {
    const b = A.bones[A.bi[name] ?? -1]
    if (!b) throw new Error(`unknown bone "${name}"`)
    return b.pos
  }

  const group = new THREE.Group()
  const boneList = A.bones.map((b) => {
    const o = new THREE.Bone()
    o.name = b.name
    return o
  })
  const bones: Record<string, THREE.Bone> = {}
  A.bones.forEach((b, i) => {
    const o = boneList[i]!
    bones[b.name] = o
    const pp = b.parent ? bonePos(b.parent) : [0, 0, 0]
    o.position.set(b.pos[0] - pp[0]!, b.pos[1] - pp[1]!, b.pos[2] - pp[2]!)
    if (b.parent) bones[b.parent]!.add(o)
  })
  const bone = (name: string) => {
    const b = bones[name]
    if (!b) throw new Error(`unknown bone "${name}"`)
    return b
  }
  group.add(boneList[0]!)
  group.updateMatrixWorld(true)
  const skeleton = new THREE.Skeleton(boneList)
  const ident = new THREE.Matrix4()
  const coat = createCoat(restOf(geometry, A), care)
  const coatAttr = new THREE.BufferAttribute(coat.packed, 2).setUsage(THREE.DynamicDrawUsage)
  const furGeometry = ownGeometry(geometry, coatAttr)
  // Fewer shells re-space and hide layers instead of compiling new materials
  const furU = furUniforms(breed.fur)
  const shells: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = []
  const setShells = (n: number) => {
    while (shells.length <= n) {
      const i = shells.length
      const m = new THREE.SkinnedMesh(furGeometry, furMaterial(0, furU))
      m.frustumCulled = false
      m.castShadow = i === 0
      m.renderOrder = i
      group.add(m)
      m.bind(skeleton, ident)
      shells.push(m)
    }
    shells.forEach((m, i) => {
      m.visible = i <= n
      if (m.visible) setFurHeight(m.material, i / n)
    })
  }
  setShells(quality.shells)

  const head = bone('head'),
    headPos = bonePos('head')
  const local = (p: Tuple3) =>
    new THREE.Vector3(p[0] - headPos[0], p[1] - headPos[1], p[2] - headPos[2])
  const eyeMat = eyeMaterial(eyeTexture(breed.iris)),
    lidMat = lidMaterial()
  const eyeGeo = new THREE.SphereGeometry(A.eyeR, 48, 28)
  eyeGeo.rotateX(Math.PI / 2)
  const lidSkin = RIM.clone().lerp(A.lidColor, 0.25)
  const upperLid = lidGeometry(A.eyeR * 1.03, lidSkin),
    lowerLid = lidGeometry(A.eyeR * 1.025, lidSkin, true)
  const glints = GLINTS.map(([d, r, o]) => ({
    n: new THREE.Vector3(...d).normalize(),
    geo: new THREE.CircleGeometry(A.eyeR * r, 20),
    mat: glintMaterial(o),
  }))
  const eyes = A.eyeBalls.map((e): EyeRig => {
    const pivot = new THREE.Object3D()
    pivot.position.copy(local(e.c))
    pivot.quaternion.setFromUnitVectors(Z, new THREE.Vector3(...e.dir))
    head.add(pivot)
    const ball = new THREE.Mesh(eyeGeo, eyeMat)
    const lids = new THREE.Group()
    lids.rotation.z = -Math.sign(e.c[0]) * 0.12
    const lid = new THREE.Mesh(upperLid, lidMat)
    const low = new THREE.Mesh(lowerLid, lidMat)
    lid.rotation.x = LID_OPEN
    low.rotation.x = LOW_LID
    lids.add(lid, low)
    pivot.add(ball, lids)
    for (const g of glints) {
      const glint = new THREE.Mesh(g.geo, g.mat)
      glint.position.copy(g.n).multiplyScalar(A.eyeR * 1.006)
      glint.quaternion.setFromUnitVectors(Z, g.n)
      pivot.add(glint)
    }
    return { pivot, ball, lid, low }
  })
  const collar = collarRig(A.collar, breed.fur.fur, bonePos('neck'))
  bone('neck').add(collar)
  const noseMat = noseMaterial(breed.nose)
  const noseGeo = noseGeometry()
  const nose = new THREE.Mesh(noseGeo, noseMat)
  nose.scale.set(...A.nose.rad)
  nose.position.copy(local(A.nose.c))
  head.add(nose)
  const mi = A.mouthInfo
  const tongueMat = tongueMaterial()
  const tongue = makeTongue(tongueMat)
  tongue.position.set(0, 0.002, mi.mEnd - 0.035 - mi.hinge[2])
  bone('jaw').add(tongue)
  shapeTongue(tongue, 0)

  const rest: Record<string, THREE.Vector3> = {}
  for (const [k, o] of Object.entries(bones)) rest[k] = o.position.clone()
  const zones = A.zones.map((z): ZoneRig => {
    const bp = bonePos(z.b)
    return {
      zone: z.zone,
      bone: bone(z.b),
      off: new THREE.Vector3(z.c[0] - bp[0], z.c[1] - bp[1], z.c[2] - bp[2]),
      r: z.r,
    }
  })
  const bathZones = bathSpheres(A).map((z): BathZone => {
    const bp = bonePos(z.b)
    return {
      zone: z.zone,
      bone: bone(z.b),
      off: new THREE.Vector3(z.c[0] - bp[0], z.c[1] - bp[1], z.c[2] - bp[2]),
      r: z.r,
      rest: new THREE.Vector3(...bp),
    }
  })

  const motion = createMotionState()
  motion.pos.set(place.x, 0, place.z)
  motion.heading = place.heading ?? 0
  const legs = createLegStates(legRigs(A), motion)
  group.position.set(motion.pos.x, 0, motion.pos.z)
  group.rotation.y = motion.heading

  const behaviour = createBehaviourState()
  const view: PuppyView = {
    ...behaviourRig(breed, puppy.persona, A),
    puppy,
    breed,
    anatomy: A,
    group,
    bones,
    rest,
    eyes,
    tongue,
    collar,
    zones,
    legBones: LEG_BONES.map(([up, lo, end]) => ({ up: bone(up), lo: bone(lo), end: bone(end) })),
    legs,
    motion,
    fetch: createFetchState(),
    behaviour,
    routine: createRoutineState(),
    care,
    moodWas: behaviour.happy,
    joy: 0,
    bowl: 0,
    food: null,
    snoreT: 0,
    place: 0,
    coat,
    coatAttr,
    fur: furU,
    bath: createBath(),
    bathZones,
    bathReach: bathReach(A),
    coatTouch: null,
    brush: createBrush(),
    grain: grainOf(breed.fur),
    weighed: null,
    mouth: new THREE.Vector3(0, -0.01, mi.mEnd + 0.045 - mi.hinge[2]),
    reach: A.tongue[2] - 0.12,
    body: createBody(),
    shape: bodyShape(A),
    setQuality: (q) => setShells(q.shells),
    dispose() {
      room.remove(view)
      for (const m of shells) m.material.dispose()
      disposeOwn(furGeometry, geometry)
      for (const m of [eyeMat, lidMat, noseMat, tongueMat]) m.dispose()
      collar.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      })
      for (const g of [eyeGeo, upperLid, lowerLid, noseGeo, tongue.geometry]) g.dispose()
      for (const g of glints) {
        g.geo.dispose()
        g.mat.dispose()
      }
      skeleton.dispose()
    },
  }
  room.add(view)
  return view
}

const tmp = new THREE.Vector3()

/**
 * The puppy part under the ray. The belly only counts while it lies down or shows its belly,
 * otherwise a stroke under the body would land on the back.
 */
export function hitZone(
  view: Pick<PuppyView, 'motion' | 'zones'>,
  ray: THREE.Ray,
): { zone: ZoneId; point: THREE.Vector3; distance: number } | null {
  const { pose } = view.motion
  const lying = pose !== 'stand' && pose !== 'sit' && pose !== 'dig'
  let best: ZoneRig | null = null,
    bt = Infinity
  for (const z of view.zones) {
    if (z.zone === 'belly' && !lying) continue
    const t = raySphere(ray, z.bone.localToWorld(tmp.copy(z.off)), z.r)
    if (t > 0 && t < bt) {
      bt = t
      best = z
    }
  }
  return best ? { zone: best.zone, point: ray.at(bt, new THREE.Vector3()), distance: bt } : null
}

/**
 * The puppy's rest-pose bounds where its group stands. The box is measured once on the geometry
 * every view of the breed shares, so no shell is skinned to find it.
 */
export function restBounds(geometry: THREE.BufferGeometry, group: THREE.Object3D): THREE.Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  return geometry.boundingBox!.clone().applyMatrix4(group.matrixWorld)
}

/** The finger works on the puppy in its bath: scrubbing it, or drying it with the dryer in hand. */
export const bathWork = (b: Bath): boolean =>
  b.phase === 'scrub' || (b.phase === 'drying' && b.dryer)

/** The bath sphere under the ray: legs, tail and belly included. */
export function hitCoat(
  view: Pick<PuppyView, 'bathZones'>,
  ray: THREE.Ray,
): { zone: ZoneId; point: THREE.Vector3; distance: number; bathZone: BathZone } | null {
  let best: BathZone | null = null,
    bt = Infinity
  for (const z of view.bathZones) {
    const t = raySphere(ray, z.bone.localToWorld(tmp.copy(z.off)), z.r)
    if (t > 0 && t < bt) {
      bt = t
      best = z
    }
  }
  return best
    ? { zone: best.zone, point: ray.at(bt, new THREE.Vector3()), distance: bt, bathZone: best }
    : null
}

export type PuppyViewHit = PuppyHit & { view: PuppyView; bathZone?: BathZone }

/** The finger works on its coat, in the bath or with the brush, instead of petting it. */
export const coatWork = (view: Pick<PuppyView, 'bath' | 'brush'>): boolean =>
  bathWork(view.bath) || view.brush.on

/** The nearest hit among several puppies; on one being bathed or brushed, its whole coat. */
export function hitPuppy(views: PuppyView[], ray: THREE.Ray): PuppyViewHit | null {
  let best: PuppyViewHit | null = null
  for (const view of views) {
    const h = coatWork(view) ? hitCoat(view, ray) : hitZone(view, ray)
    if (h && (!best || h.distance < best.distance)) best = { ...h, view }
  }
  return best
}

const was = new THREE.Vector3()

/**
 * The finger at `point` on bath zone `z`: where that is on the bone and in the rest pose, how far
 * it has slid, and which way it is moving, in the puppy's frame, once it has moved far enough to
 * tell.
 */
export function rubCoat(
  view: Pick<PuppyView, 'bath' | 'coatTouch' | 'motion'>,
  z: BathZone,
  point: Vec3,
): void {
  let t = view.coatTouch
  const moved = !!t
  if (t) t.bone.localToWorld(was.copy(t.local))
  else
    t = view.coatTouch = {
      bone: z.bone,
      local: new THREE.Vector3(),
      rest: new THREE.Vector3(),
      dir: view.bath.blowDir.clone(),
      travel: 0,
    }
  t.bone = z.bone
  z.bone.worldToLocal(t.local.copy(point))
  t.rest.copy(t.local).add(z.rest)
  if (!moved) return
  t.travel += point.distanceTo(was)
  const dx = point.x - was.x,
    dz = point.z - was.z,
    c = Math.cos(view.motion.heading),
    sn = Math.sin(view.motion.heading)
  was.set(dx * c - dz * sn, point.y - was.y, dx * sn + dz * c)
  if (was.lengthSq() > 1e-6) t.dir.copy(was).normalize()
}

export const liftCoat = (view: Pick<PuppyView, 'coatTouch'>): void => void (view.coatTouch = null)

/**
 * The bath starts where the puppy stands: it stops what it was doing and holds still, a sleeper
 * after a stretch. Not while it plays ball.
 */
export function bathe(view: PuppyView): boolean {
  const task = view.fetch.task
  if (task !== 'free' && task !== 'wait') return false
  view.fetch.task = 'free'
  beginBath(view.bath)
  holdStill(view.routine, view.motion, 'bathing')
  return true
}

/** «Terminar»: out of the bath, still wet as it is, and free again. */
export function finishBath(view: Pick<PuppyView, 'bath' | 'routine' | 'coatTouch'>): void {
  endBath(view.bath)
  letGo(view.routine)
  view.coatTouch = null
}

/**
 * Stops playing ball where it is: a ball in its mouth drops to the floor, and one it was after
 * rolls on for whoever wants it.
 */
export function dropFetch(view: Pick<PuppyView, 'fetch' | 'motion'>, ball: BallState): void {
  const f = view.fetch
  if (f.holding) {
    ball.state = 'air'
    ball.vel.set(0, 0, 0)
  }
  f.task = 'free'
  f.holding = f.wading = false
  view.motion.goal = null
  view.motion.face = null
}

/**
 * Found asleep in its bed after a night away, whatever it was doing when the app was put aside:
 * out of its bath or brushing, the ball in its mouth put away.
 */
export function putToBed(
  view: Pick<PuppyView, 'bath' | 'brush' | 'coatTouch' | 'fetch' | 'legs' | 'motion' | 'routine'>,
  slot: BedSlot,
  ball: BallState,
): void {
  if (view.bath.phase !== 'off') finishBath(view)
  if (view.brush.on) stopBrushing(view)
  const held = view.fetch.holding
  dropFetch(view, ball)
  if (held) ball.state = 'none'
  view.routine.weigh = false
  const m = view.motion
  m.pos.set(slot.x, 0, slot.z)
  m.heading = slot.heading
  m.speed = 0
  for (const L of view.legs) {
    restWorld(L.rig, L.planted, m.pos, m.heading)
    L.land.copy(L.planted)
    L.pos.copy(L.planted)
    L.swinging = false
    L.s = 0
  }
  tuckIn(view.routine, m, slot.side)
}

/**
 * The beds laid out again for another number of puppies: each sleeper lies down in its new bed,
 * turned and curled to the side a fresh sleeper there would be.
 */
export function rebed(
  views: (Parameters<typeof putToBed>[0] & Pick<PuppyView, 'place'>)[],
  spots: Spots,
  ball: BallState,
): void {
  const slots = bedSlots(spots)
  for (const v of views) {
    const slot = slots[v.place]
    if (slot && v.routine.routine === 'sleeping' && v.routine.nap !== 'floor')
      putToBed(v, slot, ball)
  }
}

/** Below this change in its dirt, time away leaves the mud where the coat shows it. */
const DIRT_SHOWN = 0.005

/**
 * Its care caught up after time with the app hidden: the coat takes on the dirt it gathered,
 * spread from the paws up, and dries as far as the care has.
 */
export function showCare(view: Pick<PuppyView, 'care' | 'coat'>, care: Care): void {
  const { coat } = view
  const was = 1 - view.care.cleanliness - messPenalty(view.care),
    now = 1 - care.cleanliness - messPenalty(care)
  if (Math.abs(now - was) > DIRT_SHOWN) {
    redistributeDirt(coat.dirt.field, coat.dirt.rest, now)
    coat.dirty = true
  }
  if (care.wet < view.care.wet) {
    for (let i = 0; i < coat.wet.length; i++) coat.wet[i] = Math.min(coat.wet[i]!, care.wet)
    coat.dirty = true
  }
  view.care = care
}

/** Neither in the middle of a game of ball nor held for its coat: the ball goes back in hand. */
function freeForCare(view: Pick<PuppyView, 'fetch' | 'routine'>): boolean {
  const task = view.fetch.task
  if ((task !== 'free' && task !== 'wait') || view.routine.held) return false
  view.fetch.task = 'free'
  return true
}

/** «Cepillo»: it stands still where it is, a sleeper after a stretch, and the finger brushes it. */
export function brushPuppy(
  view: Pick<PuppyView, 'fetch' | 'routine' | 'motion' | 'brush'>,
): boolean {
  if (!freeForCare(view)) return false
  beginBrush(view.brush)
  holdStill(view.routine, view.motion, 'brushing')
  return true
}

export function stopBrushing(view: Pick<PuppyView, 'routine' | 'brush' | 'coatTouch'>): void {
  endBrush(view.brush)
  letGo(view.routine)
  view.coatTouch = null
}

/** «Pesar»: off to the scale, a sleeper after a stretch. */
export function weighPuppy(view: Pick<PuppyView, 'fetch' | 'routine' | 'motion'>): boolean {
  if (!freeForCare(view)) return false
  goWeigh(view.routine, view.motion)
  return true
}

const plane = new THREE.Plane(),
  camDir = new THREE.Vector3()

/** The puppy follows the pointer with its eyes: where the ray crosses a plane through its face. */
export function pointLook(view: PuppyView, ray: THREE.Ray, camera: THREE.Camera, now: number) {
  plane.setFromNormalAndCoplanarPoint(
    camera.getWorldDirection(camDir).negate(),
    view.group.localToWorld(tmp.copy(view.look)),
  )
  if (ray.intersectPlane(plane, view.behaviour.pointerLook)) view.behaviour.pointerAt = now
}

/** What happened to a puppy in a frame: its fetch events, and whether it finished a meal. */
export type PuppyEvents = FetchEvents & { fed?: true }

export interface PuppyTickCtx {
  room: RoomScene
  ball: BallState
  /** Seconds, on the pointer clock. */
  now: number
  /** The puppy the finger is stroking, if any. */
  petting: PuppyView | null
  /** Wall-clock milliseconds for bedtime; without it, or without furniture, no routines run. */
  clock?: number
  random?: () => number
  /** The messes on the floor, whoever left them. */
  underfoot?: readonly Underfoot[]
}

const NOTHING_UNDERFOOT: readonly Underfoot[] = []

export const mouthWorld = (view: PuppyView, out: Vec3): Vec3 =>
  view.bones.jaw!.localToWorld(out.copy(view.mouth))

/** How far from the scale's middle the others keep while one is weighed: a body's room and a step. */
const SCALE_CLEAR = 0.5
/** The scale's circle while one is weighed, filled in each frame rather than built. */
const scaleClear: ScaleClear = { owner: createMotionState(), x: 0, z: 0, r: SCALE_CLEAR }
const SNORE = 1.2
/** Just woken, a puppy walks this far in front of the room's middle to say hello. */
const HELLO = 0.35
/** Head down to eat it bows less than to pick up a ball, so its mouth meets the floor nearer. */
const EAT_REACH = 0.7
/** A full tummy or a game with the other: a burst of wagging; noses sniffed, a smaller one. */
const FED_HAPPY = 0.35,
  PLAY_HAPPY = 0.35,
  GREET_HAPPY = 0.2

/** Radians a second a thrown toy that does not roll turns about the vertical. */
const TOY_SPIN = 7

/** What each of two puppies in the room sees of the other, kept to fill every frame. */
const PEERS = [0, 1].map(() => createPeer(BREEDS.dorado.defaultPersona))

/**
 * One frame of the puppies in the room: fetch, routine, poses and steps for each, then they are
 * kept apart and a loose ball bounces off them, then character and bones. A ball in a mouth is
 * placed again after the bones move so it does not trail the jaw by a frame. Returns each puppy's
 * events, in order.
 */
export function tickPuppies(
  views: PuppyView[],
  ctx: PuppyTickCtx,
  dt: number,
  t: number,
): PuppyEvents[] {
  const { ball, room } = ctx
  const spots = room.furniture?.spots
  // Each of two sees the other as it stood before either moves this frame
  const two = views.length === 2
  if (two)
    views.forEach((v, i) =>
      seePeer(PEERS[i]!, v.routine, v.motion, v.persona, v.fetch.task !== 'free'),
    )
  const moved = views.map((view, i) => {
    const M = view.motion
    const ev: PuppyEvents = stepFetch(
      view.fetch,
      M,
      ball,
      {
        reach: view.reach,
        cam: room.cam,
        mouthWorld: (out) => mouthWorld(view, out),
        mood: view.behaviour,
        energy: view.persona.energy,
        ...(ctx.random && { random: ctx.random }),
        wade: wadeIn(spots),
      },
      dt,
    )
    if (spots && ctx.clock != null) {
      const r = stepRoutine(
        view.routine,
        M,
        {
          now: ctx.clock,
          care: view.care,
          spots,
          place: view.place,
          breed: view.breed,
          bowl: view.bowl,
          muzzle: view.reach * EAT_REACH,
          clamp: clampIn(room),
          clampTo: clampToIn(room),
          busy: view.fetch.task !== 'free',
          curious: view.persona.curious,
          energy: view.persona.energy,
          cuddly: view.persona.cuddly,
          social: view.persona.social,
          ...(ctx.random && { random: ctx.random }),
          ...(two && { peer: PEERS[1 - i] }),
        },
        dt,
      )
      view.care = r.care
      view.bowl = r.bowl
      if (r.mess)
        view.care = addMess(view.care, {
          kind: r.mess.kind,
          ...messLocal(room.cam, r.mess.x, r.mess.z),
          createdAt: ctx.clock,
        })
      if (r.fed) {
        ev.fed = true
        if (view.food) view.care = savour(view.care, view.food, view.breed)
        view.food = null
      }
      if (r.fed || r.greeted || r.played) {
        const gain = r.fed ? FED_HAPPY : r.played ? PLAY_HAPPY : GREET_HAPPY
        view.behaviour.happy = Math.min(1, view.behaviour.happy + gain)
        view.behaviour.perk = 1
      }
      if (r.weighed)
        view.weighed = { kg: view.care.weightKg, status: weightStatus(view.care, view.breed) }
      if (r.yawn) yawn(view.behaviour)
      if (r.woke) {
        const { fx, fz } = playAxes(room.cam)
        goTo(M, room.cam.target.x - fx * HELLO, room.cam.target.z - fz * HELLO, {
          happy: view.behaviour.happy,
          energy: view.persona.energy,
          clamp: (x, z) => clampPlay(room.cam, x, z),
          ...(ctx.random && { random: ctx.random }),
        })
      }
    }
    const depth = spots ? soilingDepth(view, spots, ctx.underfoot ?? NOTHING_UNDERFOOT) : 0
    if (stepDirt(view.coat.dirt, depth, dt, wallowing(view.routine, M))) view.coat.dirty = true
    // The brush, while in hand, uses up the finger's travel before the bath can
    view.care = stepBrush(
      view.brush,
      {
        coat: view.coat,
        touch: view.coatTouch,
        reach: view.bathReach,
        grain: view.grain,
        care: view.care,
        cuddly: view.persona.cuddly,
      },
      dt,
    )
    stepBath(view.bath, { coat: view.coat, touch: view.coatTouch, reach: view.bathReach }, dt)
    if (flushCoat(view.coat, dt)) {
      view.coatAttr.needsUpdate = true
      view.care = withCoat(view.care, view.coat)
    }
    const { bath, fur } = view
    fur.uBlowAt.value.copy(bath.blowAt)
    fur.uBlow.value.copy(bath.blowDir).multiplyScalar(bath.blow)
    fur.uBlowT.value = t
    fur.uShine.value = view.care.shine
    stepPoses(M, dt)
    return { ev, body: stepLocomotion(M, view.legs, dt) }
  })
  // Always, so one left after the ball as the other leaves the room gives up
  pursueBall(
    views.map((v) => v.fetch),
    views.map((v) => v.motion),
    views.map((v) => v.persona.energy),
    views.map((v) => !v.routine.held && v.routine.routine !== 'sleeping'),
    ball,
    room.cam,
    ctx.random ?? Math.random,
  )
  if (room.furniture) showBowls(room.furniture, views)
  const motions = crowd
  motions.length = 0
  bodies.length = 0
  fixed.length = 0
  let owner: MotionState | null = null,
    catcher = -1
  for (let i = 0; i < views.length; i++) {
    const v = views[i]!
    motions.push(v.motion)
    fixed.push(staysPut(v.routine))
    if (weighing(v.routine)) owner = v.motion
    // The ball goes through the puppy catching it, carrying it or just letting it go
    if (v.fetch.holding || v.fetch.task === 'grab' || v.fetch.task === 'present') catcher = i
  }
  const inPlay = clampToIn(room)
  for (const v of views) bodies.push(placeBody(v))
  if (views.length > 1) {
    // The scale is the weighed puppy's: the other keeps clear of it, and cannot push it off
    let clear: ScaleClear | null = null
    if (owner && spots) {
      clear = scaleClear
      clear.owner = owner
      clear.x = spots.scale.center.x
      clear.z = spots.scale.center.z
    }
    separate(motions, bodies, inPlay, fixed, Math.min(dt, MAX_DT), clear)
    // Two on their way to their own places that block each other: one makes way
    routines.length = 0
    free.length = 0
    for (const v of views) {
      routines.push(v.routine)
      free.push(mayStepAside(v, ctx))
    }
    giveWay(routines, motions, bodies, free, clampIn(room), spots)
  }
  bounceOff(ball, bodies, catcher)
  rollOut(ball, bodies, catcher, room.cam, dt)
  // A chase that gets no nearer: one standing about in the way walks off. One the player is
  // busy with, or that is busy itself, stays; the ball rolls out from it or the chase gives up
  for (let i = 0; i < views.length; i++) {
    if (!moved[i]!.ev.blocked) continue
    free.length = 0
    for (const v of views) free.push(mayStepAside(v, ctx))
    const k = inTheWay(motions, bodies, free, i, ball.pos)
    if (k >= 0) stepAside(motions[k]!, ball.pos.x, ball.pos.z, clampIn(room))
  }
  cameraPosition(room.cam, camPos)
  views.forEach((view, i) => {
    const s = view.behaviour,
      M = view.motion,
      { body } = moved[i]!
    view.group.position.set(M.pos.x, 0, M.pos.z)
    view.group.rotation.y = M.heading
    view.group.updateMatrixWorld(true)
    const pose = stepBehaviour(
      view,
      s,
      {
        now: ctx.now,
        petting: ctx.petting === view,
        petHeadX: view.bones.head!.worldToLocal(tmp.copy(s.petPoint)).x,
        motion: M,
        body,
        fetch: view.fetch,
        ball,
        camera: camPos,
        routine: view.routine.routine,
        bath: view.bath,
        ...(view.brush.on && { brush: view.brush }),
        wet: view.care.wet,
        ...(ctx.random && { random: ctx.random }),
      },
      dt,
      t,
    )
    applyPose(view, pose, body, dt, t)
    cheerUp(view)
    view.group.updateMatrixWorld(true)
    if (view.fetch.holding) {
      mouthWorld(view, ball.pos)
      ball.yaw = M.heading
    }
    if (M.pose === 'sleep' && M.sleepW > 0.8) {
      view.snoreT -= dt
      if (view.snoreT <= 0) {
        view.snoreT = SNORE
        headWorld(view, tmp).y += 0.14
        room.emitZ(tmp)
      }
    } else view.snoreT = 0
  })
  return moved.map((m) => m.ev)
}

/**
 * Standing about with nothing to do: not touched lately, not doing a trick or lying down, in no
 * routine (a meal, the scale, the bath…). Only such a puppy steps aside for a chase.
 */
export function mayStepAside(
  view: Pick<PuppyView, 'motion' | 'routine' | 'behaviour'>,
  ctx: Pick<PuppyTickCtx, 'petting' | 'now'>,
): boolean {
  return (
    ctx.petting !== view &&
    ctx.now - view.behaviour.petLast >= TOUCHED &&
    view.motion.pose === 'stand' &&
    view.routine.routine === 'none' &&
    !view.routine.held &&
    !weighing(view.routine)
  )
}

/** Its spheres where it stands now; sitting to present the ball counts as sitting. */
function placeBody(view: Pick<PuppyView, 'motion' | 'shape' | 'body'>): Body {
  const M = view.motion
  const pose = M.pose === 'stand' && M.sit > 0.5 ? 'sit' : M.pose
  return bodyOf(M.pos, M.heading, pose, view.shape, view.body)
}

/** The share of a rise in mood that lasts as happiness, and the least written to the care at once. */
const CHEER_SHARE = 0.25,
  CHEER_STEP = 0.01

/**
 * Play, petting, a meal or a bath it likes lift its mood for a moment; a share of each rise lasts
 * as happiness in its care. The brush cheers the care up by itself.
 */
export function cheerUp(
  view: Pick<PuppyView, 'behaviour' | 'brush' | 'care' | 'moodWas' | 'joy'>,
): void {
  const lift = view.behaviour.happy - view.moodWas
  view.moodWas = view.behaviour.happy
  if (lift > 0 && !view.brush.on) view.joy += lift * CHEER_SHARE
  if (view.joy < CHEER_STEP) return
  view.care = cheer(view.care, view.joy)
  view.joy = 0
}

/** How deep in mud or a mess its paws are; in its bath, none, or it would soil as it is scrubbed. */
export function soilingDepth(
  view: Pick<PuppyView, 'routine' | 'motion' | 'legs'>,
  spots: Spots,
  underfoot: readonly Underfoot[],
): number {
  if (view.routine.held) return 0
  return Math.max(mudDepth(spots, view.motion.pos, view.legs), messDepth(underfoot, view.legs))
}

const camPos = new THREE.Vector3()
const eul = new THREE.Euler(0, 0, 0, 'YXZ')
const setRot = (o: THREE.Object3D, r: readonly [number, number, number]) =>
  o.quaternion.setFromEuler(eul.set(r[0], r[1], r[2], 'YXZ'))

/** Thin layer: writes the behaviour pose onto the bones and solves the legs. */
function applyPose(view: PuppyView, pose: BehaviourPose, body: BodyPose, dt: number, t: number) {
  const b = view.bones,
    M = view.motion,
    fk = M.fk,
    sc = pose.scratch
  for (const e of view.eyes) {
    e.lid.rotation.x = pose.lid
    e.low.rotation.x = pose.lowLid
    const l = e.pivot.worldToLocal(tmp.copy(pose.target))
    const gy = clamp(Math.atan2(l.x, l.z) + pose.sacc.x, -0.42, 0.42)
    const gx = clamp(-Math.atan2(l.y, Math.hypot(l.x, l.z)) + pose.sacc.y, -0.3, 0.3)
    e.ball.rotation.set(damp(e.ball.rotation.x, gx, 30, dt), damp(e.ball.rotation.y, gy, 30, dt), 0)
  }
  setRot(b.neck!, pose.neck)
  setRot(b.head!, pose.head)
  setRot(b.spine!, pose.spine)
  b.spine!.position.y = view.rest.spine!.y + pose.spineDy
  b.chest!.position.y = view.rest.chest!.y + pose.chestDy
  setRot(b.pelvis!, pose.pelvis)

  // Legs: inverse kinematics towards each paw's footfall, in the leg's parent frame
  view.group.updateMatrixWorld(true)
  view.legs.forEach((L, i) => {
    const lb = view.legBones[i]!
    let [a1, a2, a3] = solveTwoBone(
      L.rig,
      lb.up.parent!.worldToLocal(tmp.copy(L.pos)),
      body.pitch,
      L.s,
    )
    if (fk > 0.001) {
      const lp = M.legPose[i]!,
        kick =
          (M.bellyW + M.rollW) *
          (i < 2 ? 0.25 * Math.sin(t * 6 + i * 2) : 0.2 * Math.sin(t * 5 + i * 2.5))
      a1 += (lp[0] + kick - a1) * fk
      a2 += (lp[1] - a2) * fk
      a3 += (lp[2] + kick - a3) * fk
    }
    if (i < 2 && pose.dig > 0.01) {
      const [d1, d2, d3] = pose.digLegs[i]!
      a1 += (d1 - a1) * pose.dig
      a2 += (d2 - a2) * pose.dig
      a3 += (d3 - a3) * pose.dig
    }
    if (i === 3 && sc > 0.01) {
      a1 += (SCRATCH[0] - 0.28 * Math.sin(t * 19) - a1) * sc
      a2 += (SCRATCH[1] - a2) * sc
      a3 += (SCRATCH[2] - a3) * sc
    }
    const splay =
      (i === 3 ? -0.22 * sc : 0) + (i % 2 ? -1 : 1) * (M.spread * fk + (i >= 2 ? 0.22 * M.sit : 0))
    setRot(lb.up, [a1, 0, splay])
    setRot(lb.lo, [a2, 0, 0])
    setRot(lb.end, [a3, 0, 0])
  })

  setRot(b.tail0!, pose.tail[0])
  setRot(b.tail1!, pose.tail[1])
  setRot(b.tail2!, pose.tail[2])
  view.anatomy.ears.forEach((ear, i) => {
    const e = pose.ears[i]!
    setRot(b[ear.nm]!, e.base)
    if (ear.tip) setRot(b[ear.tip]!, e.tip)
  })
  setRot(b.jaw!, [pose.jaw, 0, 0])
  shapeTongue(view.tongue, pose.tongue)
}

export function headWorld(view: PuppyView, out: Vec3 = new THREE.Vector3()): Vec3 {
  return view.bones.head!.getWorldPosition(out)
}

/**
 * Asleep (but for a nap by day, which the ball ends), in the bath, or too hungry to leave its
 * meal: the ball goes on without it.
 */
const away = (v: Pick<PuppyView, 'routine' | 'care'>) =>
  (v.routine.routine === 'sleeping' && !v.routine.nap) ||
  v.routine.held ||
  keepsEating(v.routine, v.care)

/**
 * The ball comes out: the puppies awake stand and wait for the throw; sleepers sleep on and a
 * very hungry one eats on.
 */
export function offerBall(
  views: Pick<PuppyView, 'motion' | 'fetch' | 'behaviour' | 'routine' | 'care'>[],
  ball: BallState,
): void {
  if (ball.state === 'mouth') return
  ball.state = 'hand'
  ball.vel.set(0, 0, 0)
  for (const v of views) {
    if (away(v)) continue
    setPose(v.motion, 'stand')
    v.fetch.task = 'wait'
    v.fetch.taskT = 0
    v.motion.goal = null
    v.behaviour.perk = 1
  }
}

export function putBallAway(views: PuppyView[], ball: BallState): void {
  ball.state = 'none'
  for (const v of views) if (v.fetch.task === 'wait') v.fetch.task = 'free'
}

/** Every puppy awake and not deep in a meal perks up at the throw; one goes for it, or two race. */
export function throwBall(
  views: PuppyView[],
  ball: BallState,
  vel: Vec3,
  random: () => number = Math.random,
): void {
  ball.vel.copy(vel)
  // A toy that does not roll turns as it flies, the way it was flung
  ball.spin = vel.x >= 0 ? TOY_SPIN : -TOY_SPIN
  ball.state = 'air'
  ball.stolen = false
  for (const v of views) {
    if (away(v)) continue
    v.fetch.task = 'chase'
    v.fetch.taskT = 0
    v.behaviour.perk = 1
    setPose(v.motion, 'stand')
  }
  claimBall(
    views.map((v) => v.fetch),
    views.map((v) => v.motion),
    ball,
    {
      random,
      energies: views.map((v) => v.persona.energy),
      mouths: views.map((v) => mouthWorld(v, new THREE.Vector3())),
    },
  )
}

/**
 * A tap on the floor at (x, z): the puppy at `index` comes over, or the only one in the room,
 * unless it is busy where it is.
 */
export function callOver<V extends Pick<PuppyView, 'motion' | 'routine' | 'behaviour' | 'care'>>(
  views: readonly V[],
  index: number,
  x: number,
  z: number,
  opts: (v: V) => GoToOpts,
): void {
  const v = views.length > 1 ? views[index] : views[0]
  if (!v || touch(v.routine) || v.routine.held || keepsEating(v.routine, v.care)) return
  goTo(v.motion, x, z, opts(v))
  v.behaviour.perk = 1
}

/** Seconds a puppy keeps looking at the player after a loud sound, short of POINTER_ATTENTION. */
const HEARD_LOOK = 1.5
/** A call brings it this much happiness: it comes gladly. */
const CALLED_JOY = 0.2

/**
 * A loud sound from the player: an awake puppy free to, ears up, looks at `at` (the camera) for a
 * moment, as if called. Returns whether it looked.
 */
export function hearNoise(
  view: Pick<PuppyView, 'routine' | 'fetch' | 'behaviour'>,
  at: Vec3,
  now: number,
): boolean {
  if (view.routine.routine === 'sleeping' || view.routine.held || view.fetch.task !== 'free')
    return false
  view.behaviour.pointerLook.copy(at)
  view.behaviour.pointerAt = now - (POINTER_ATTENTION - HEARD_LOOK)
  view.behaviour.perk = 1
  return true
}

/**
 * Called by sounds again and again: the puppy comes to (x, z) in glad hops. One napping by day
 * wakes and comes once it has stretched; one asleep for the night, held, playing ball or deep in a
 * meal stays. Returns whether it comes.
 */
export function comeHopping<
  V extends Pick<PuppyView, 'motion' | 'routine' | 'behaviour' | 'care' | 'fetch'>,
>(view: V, x: number, z: number, opts: GoToOpts): boolean {
  const { routine } = view
  if (routine.routine === 'sleeping' && !routine.nap) return false
  if (routine.held || view.fetch.task !== 'free' || keepsEating(routine, view.care)) return false
  view.behaviour.happy = Math.min(1, view.behaviour.happy + CALLED_JOY)
  view.behaviour.perk = 1
  // Woken from a nap, it says hello in front of the room once it has stretched
  if (touch(routine)) return true
  goTo(view.motion, x, z, { ...opts, gait: 'hop' })
  return true
}

/**
 * Asks for a trick; only while the puppy is not playing ball or deep in a meal. A sleeping one
 * wakes instead.
 */
export function askTrick(
  view: PuppyView,
  pose: Exclude<PoseId, 'stand' | 'sleep' | 'roll' | 'dig'>,
): boolean {
  if (
    touch(view.routine) ||
    view.routine.held ||
    view.fetch.task !== 'free' ||
    keepsEating(view.routine, view.care)
  )
    return false
  setPose(view.motion, pose)
  view.behaviour.happy = Math.min(1, view.behaviour.happy + 0.05)
  return true
}
