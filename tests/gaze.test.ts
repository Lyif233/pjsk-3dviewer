import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  computeHeadNeckFollowQuaternions,
  computeLookAtCameraGaze,
  gazeToBlendShapeWeights,
  LOOK_CHANNELS,
} from '@/lib/studio/gaze'

describe('studio/gaze', () => {
  const headPos = new THREE.Vector3(0, 1.4, 0)
  const headQuat = new THREE.Quaternion() // facing +Z

  it('produces near-zero gaze when camera is directly in front of the eyes', () => {
    const camPos = new THREE.Vector3(0, 1.48, 2.0)
    const { yaw, pitch } = computeLookAtCameraGaze(headPos, headQuat, camPos)
    expect(Math.abs(yaw)).toBeLessThan(0.05)
    expect(Math.abs(pitch)).toBeLessThan(0.05)
  })

  it('maps left/right/up/down camera offsets to matching BS_look weights', () => {
    // Camera to viewer's right (+X)
    const rightGaze = computeLookAtCameraGaze(headPos, headQuat, new THREE.Vector3(1.2, 1.48, 2.0))
    expect(rightGaze.yaw).toBeGreaterThan(0.5)
    const rightWeights = gazeToBlendShapeWeights(rightGaze.yaw, rightGaze.pitch)
    expect(rightWeights[LOOK_CHANNELS.right]).toBeGreaterThan(0.5)
    expect(rightWeights[LOOK_CHANNELS.left]).toBe(0)

    // Camera to viewer's left (-X)
    const leftGaze = computeLookAtCameraGaze(headPos, headQuat, new THREE.Vector3(-1.2, 1.48, 2.0))
    expect(leftGaze.yaw).toBeLessThan(-0.5)
    const leftWeights = gazeToBlendShapeWeights(leftGaze.yaw, leftGaze.pitch)
    expect(leftWeights[LOOK_CHANNELS.left]).toBeGreaterThan(0.5)
    expect(leftWeights[LOOK_CHANNELS.right]).toBe(0)

    // Camera above (+Y)
    const upGaze = computeLookAtCameraGaze(headPos, headQuat, new THREE.Vector3(0, 2.5, 2.0))
    expect(upGaze.pitch).toBeGreaterThan(0.5)
    expect(gazeToBlendShapeWeights(upGaze.yaw, upGaze.pitch)[LOOK_CHANNELS.up]).toBeGreaterThan(0.5)

    // Camera below (-Y)
    const downGaze = computeLookAtCameraGaze(headPos, headQuat, new THREE.Vector3(0, 0.4, 2.0))
    expect(downGaze.pitch).toBeLessThan(-0.5)
    expect(
      gazeToBlendShapeWeights(downGaze.yaw, downGaze.pitch)[LOOK_CHANNELS.down],
    ).toBeGreaterThan(0.5)
  })

  it('smoothly attenuates gaze to zero when camera is behind the character (|thetaX| > 110 deg)', () => {
    const behind = computeLookAtCameraGaze(headPos, headQuat, new THREE.Vector3(0.1, 1.48, -2.0))
    expect(behind.yaw).toBe(0)
    expect(behind.pitch).toBe(0)
  })

  it('splits head/neck follow rotation 35%/65% bounded within +/-18 deg total', () => {
    const { neckDelta, headDelta } = computeHeadNeckFollowQuaternions(1, 0, 1)
    const neckDeg = THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(neckDelta, 'YXZ').y)
    const headDeg = THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(headDelta, 'YXZ').y)
    expect(neckDeg).toBeCloseTo(18 * 0.35, 3)
    expect(headDeg).toBeCloseTo(18 * 0.65, 3)
    expect(Math.abs(neckDeg + headDeg)).toBeLessThanOrEqual(18.001)

    const zero = computeHeadNeckFollowQuaternions(1, 1, 0)
    expect(zero.neckDelta.w).toBe(1)
    expect(zero.headDelta.w).toBe(1)
  })
})
