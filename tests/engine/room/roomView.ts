import * as THREE from 'three'
import { cameraPosition, createCamera, fitCamera } from '@/engine/room/camera'

const W = 400

export const view = (aspect: number) => {
  const cam = fitCamera(createCamera(), aspect)
  const camera = new THREE.PerspectiveCamera(cam.fov, aspect, 0.05, 60)
  cameraPosition(cam, camera.position)
  camera.lookAt(cam.target)
  camera.updateMatrixWorld()
  return { cam, camera, w: W, h: W / aspect }
}

/** Where a floor point shows on a `w` × `h` screen, in pixels from the top left. */
export const onScreen = (camera: THREE.Camera, x: number, z: number, w: number, h: number) => {
  const v = new THREE.Vector3(x, 0, z).project(camera)
  return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, ndc: v }
}
