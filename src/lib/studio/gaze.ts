import * as THREE from 'three'

export interface GazeVector {
  yaw: number
  pitch: number
}

export interface GazeLookOptions {
  /** Eye center offset in Head bone local space (meters). Default: (0, 0.08, 0.06). */
  eyeOffsetLocal?: THREE.Vector3
  /** Horizontal angle (degrees) that maps to |yaw| = 1. Default: 28°. */
  maxEyeYawDeg?: number
  /** Vertical angle (degrees) that maps to |pitch| = 1. Default: 20°. */
  maxEyePitchDeg?: number
  /** Behind-head angle (degrees) where gaze begins attenuating toward 0. Default: 110°. */
  behindStartDeg?: number
  /** Behind-head angle (degrees) where gaze finishes attenuating to 0. Default: 150°. */
  behindEndDeg?: number
}

export const LOOK_CHANNELS = {
  left: 'BS_look.look_left',
  right: 'BS_look.look_right',
  up: 'BS_look.look_up',
  down: 'BS_look.look_down',
} as const

const DEFAULT_EYE_OFFSET = new THREE.Vector3(0, 0.08, 0.06)
const MAX_HEAD_FOLLOW_DEG = 18
const NECK_SHARE = 0.35
const HEAD_SHARE = 0.65

/**
 * Computes normalized gaze `(yaw, pitch) ∈ [-1, 1]²` from Head world transform to camera world position.
 * Smoothly attenuates to `(0, 0)` when the camera orbits behind the character (`|thetaX| > 110°`).
 */
export function computeLookAtCameraGaze(
  headWorldPos: THREE.Vector3,
  headWorldQuat: THREE.Quaternion,
  cameraWorldPos: THREE.Vector3,
  options: GazeLookOptions = {},
): GazeVector {
  const eyeOffsetLocal = options.eyeOffsetLocal ?? DEFAULT_EYE_OFFSET
  const maxEyeYawDeg = options.maxEyeYawDeg ?? 28
  const maxEyePitchDeg = options.maxEyePitchDeg ?? 20
  const behindStartDeg = options.behindStartDeg ?? 110
  const behindEndDeg = options.behindEndDeg ?? 150

  const eyeWorldPos = eyeOffsetLocal.clone().applyQuaternion(headWorldQuat).add(headWorldPos)
  const worldDir = cameraWorldPos.clone().sub(eyeWorldPos)
  if (worldDir.lengthSq() < 1e-10) {
    return { yaw: 0, pitch: 0 }
  }

  const invHeadQuat = headWorldQuat.clone().invert()
  const localDir = worldDir.applyQuaternion(invHeadQuat).normalize()

  // Character faces +Z in glTF space; +X is viewer's right when facing front, +Y is up.
  const thetaXDeg = THREE.MathUtils.radToDeg(Math.atan2(localDir.x, localDir.z))
  const horiz = Math.hypot(localDir.x, localDir.z)
  const thetaYDeg = THREE.MathUtils.radToDeg(Math.atan2(localDir.y, horiz))

  const absX = Math.abs(thetaXDeg)
  let attenuation = 1
  if (absX > behindStartDeg) {
    if (absX >= behindEndDeg) {
      attenuation = 0
    } else {
      const t = (absX - behindStartDeg) / (behindEndDeg - behindStartDeg)
      // Smoothstep fade to 0
      attenuation = 1 - t * t * (3 - 2 * t)
    }
  }

  const yaw = THREE.MathUtils.clamp(thetaXDeg / maxEyeYawDeg, -1, 1) * attenuation
  const pitch = THREE.MathUtils.clamp(thetaYDeg / maxEyePitchDeg, -1, 1) * attenuation

  return { yaw, pitch }
}

/**
 * Converts normalized `(yaw, pitch) ∈ [-1, 1]²` into the 4 orthogonal `BS_look.*` weights.
 * Positive `yaw` drives `look_right`, negative drives `look_left`.
 * Positive `pitch` drives `look_up`, negative drives `look_down`.
 */
export function gazeToBlendShapeWeights(yaw: number, pitch: number): Record<string, number> {
  const clampedYaw = THREE.MathUtils.clamp(yaw, -1, 1)
  const clampedPitch = THREE.MathUtils.clamp(pitch, -1, 1)
  return {
    [LOOK_CHANNELS.right]: Math.max(0, clampedYaw),
    [LOOK_CHANNELS.left]: Math.max(0, -clampedYaw),
    [LOOK_CHANNELS.up]: Math.max(0, clampedPitch),
    [LOOK_CHANNELS.down]: Math.max(0, -clampedPitch),
  }
}

/**
 * Computes incremental local quaternions for `Neck` (35%) and `Head` (65%) gaze follow,
 * bounded to `±18°` per axis at `headFollowWeight = 1`.
 */
export function computeHeadNeckFollowQuaternions(
  yaw: number,
  pitch: number,
  headFollowWeight: number,
): { neckDelta: THREE.Quaternion; headDelta: THREE.Quaternion } {
  const w = THREE.MathUtils.clamp(headFollowWeight, 0, 1)
  if (w <= 1e-5) {
    return {
      neckDelta: new THREE.Quaternion(),
      headDelta: new THREE.Quaternion(),
    }
  }

  const totalYawRad = THREE.MathUtils.degToRad(
    THREE.MathUtils.clamp(yaw, -1, 1) * MAX_HEAD_FOLLOW_DEG * w,
  )
  // Negative X rotation pitches head upward in right-handed +Z forward space
  const totalPitchRad = THREE.MathUtils.degToRad(
    -THREE.MathUtils.clamp(pitch, -1, 1) * MAX_HEAD_FOLLOW_DEG * w,
  )

  const neckDelta = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(totalPitchRad * NECK_SHARE, totalYawRad * NECK_SHARE, 0, 'YXZ'),
  )
  const headDelta = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(totalPitchRad * HEAD_SHARE, totalYawRad * HEAD_SHARE, 0, 'YXZ'),
  )

  return { neckDelta, headDelta }
}
