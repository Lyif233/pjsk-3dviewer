import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { interpolateStudioState } from '@/lib/mcp/poseTransition'
import { BODY_POSE_PRESETS, buildBodyPoseOverrides } from '@/lib/studio/bodyPosePresets'
import {
  bindRelativeEulerToQuat,
  eulerDegToQuat,
  HAND_GESTURE_PRESETS,
  HUMANOID_BONE_WHITELIST,
  mirrorBoneName,
  mirrorQuaternionSagittal,
  quatToBindRelativeEuler,
} from '@/lib/studio/skeleton'
import { createDefaultStudioState } from '@/lib/studio/types'

describe('MCP bind-relative pose math & body presets', () => {
  it('restores arbitrary non-identity restQuat when eulerDeg is [0, 0, 0]', () => {
    const nonIdentityRest = eulerDegToQuat(27.5, -42.3, 18.9)
    const result = bindRelativeEulerToQuat(nonIdentityRest, [0, 0, 0])

    expect(result[0]).toBeCloseTo(nonIdentityRest[0], 5)
    expect(result[1]).toBeCloseTo(nonIdentityRest[1], 5)
    expect(result[2]).toBeCloseTo(nonIdentityRest[2], 5)
    expect(result[3]).toBeCloseTo(nonIdentityRest[3], 5)
  })

  it('round-trips bind-relative Euler angles across non-identity rest quaternions', () => {
    const rest = eulerDegToQuat(-15, 33, 48)
    const targetEuler: [number, number, number] = [22.4, -35.6, 14.2]
    const finalQuat = bindRelativeEulerToQuat(rest, targetEuler)
    const recovered = quatToBindRelativeEuler(rest, finalQuat)

    expect(recovered[0]).toBeCloseTo(targetEuler[0], 1)
    expect(recovered[1]).toBeCloseTo(targetEuler[1], 1)
    expect(recovered[2]).toBeCloseTo(targetEuler[2], 1)
  })

  it('defines 7 valid full-body pose presets using only whitelisted humanoid bones & valid gestures', () => {
    expect(BODY_POSE_PRESETS).toHaveLength(7)
    const gestureIds = new Set(HAND_GESTURE_PRESETS.map((g) => g.id))

    for (const preset of BODY_POSE_PRESETS) {
      for (const boneName of Object.keys(preset.bones)) {
        expect(HUMANOID_BONE_WHITELIST.has(boneName)).toBe(true)
      }
      if (preset.leftHandGesture) {
        expect(gestureIds.has(preset.leftHandGesture)).toBe(true)
      }
      if (preset.rightHandGesture) {
        expect(gestureIds.has(preset.rightHandGesture)).toBe(true)
      }
    }
  })

  it('preserves strict sagittal left/right symmetry on symmetric presets', () => {
    const symmetricIds = ['natural-stand', 'hands-on-hips', 'crossed-arms']
    const identityLookup = () => [0, 0, 0, 1] as const

    for (const id of symmetricIds) {
      const overrides = buildBodyPoseOverrides(id, identityLookup)
      expect(overrides).not.toBeNull()
      if (!overrides) continue

      for (const [boneName, override] of Object.entries(overrides)) {
        if (!boneName.startsWith('Left_')) continue
        const rightName = mirrorBoneName(boneName)
        expect(rightName).not.toBeNull()
        if (!rightName) continue
        const rightOv = overrides[rightName]
        expect(rightOv).toBeDefined()

        const expectedRight = mirrorQuaternionSagittal(override.quaternion)
        // Quaternions q and -q represent the same rotation; compare via dot product
        const qa = new THREE.Quaternion(...expectedRight).normalize()
        const qb = new THREE.Quaternion(...rightOv.quaternion).normalize()
        expect(Math.abs(qa.dot(qb))).toBeCloseTo(1, 5)
      }
    }
  })

  it('interpolates bone quaternions via slerp and expression weights via easeOutCubic', () => {
    const from = createDefaultStudioState()
    const to = createDefaultStudioState()
    const startQuat: [number, number, number, number] = [0, 0, 0, 1]
    const endQuat = eulerDegToQuat(0, 0, -90)

    to.pose.boneOverrides = { Left_Arm: { quaternion: endQuat } }
    to.expression.overrides = { BS_eye_smile: 1 }
    to.expression.gazeYaw = 20

    const mid = interpolateStudioState(from, to, 0.5, {
      startBoneQuats: { Left_Arm: startQuat },
    })

    // easeOutCubic(0.5) = 1 - 0.125 = 0.875
    expect(mid.expression.overrides.BS_eye_smile).toBeCloseTo(0.875, 4)
    expect(mid.expression.gazeYaw).toBeCloseTo(17.5, 4)
    expect(mid.pose.boneOverrides.Left_Arm).toBeDefined()
    const midEuler = quatToBindRelativeEuler(startQuat, mid.pose.boneOverrides.Left_Arm.quaternion)
    expect(midEuler[2]).toBeCloseTo(-90 * 0.875, 0)

    const done = interpolateStudioState(from, to, 1)
    expect(done).toBe(to)
  })
})
