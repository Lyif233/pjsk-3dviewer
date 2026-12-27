import { describe, expect, it } from 'vitest'
import {
  applyHandGesture,
  clearHandOverrides,
  copySidePose,
  eulerDegToQuat,
  flipPose,
  IDENTITY_QUAT,
  isBoneEditable,
  isEditableHumanoidBone,
  mirrorQuaternionSagittal,
  quatToBindRelativeEuler,
  stripPhysicsBoneOverrides,
} from '@/lib/studio/skeleton'
import type { BoneOverride } from '@/lib/studio/types'

describe('studio/skeleton', () => {
  it('sagittal quaternion mirroring is strictly idempotent', () => {
    const q: [number, number, number, number] = [0.25, -0.42, 0.31, 0.81]
    const once = mirrorQuaternionSagittal(q)
    expect(once).toEqual([0.25, 0.42, -0.31, 0.81])
    const twice = mirrorQuaternionSagittal(once)
    expect(twice).toEqual(q)
  })

  it('flipPose is idempotent across Left/Right limbs and center torso bones', () => {
    const initial: Record<string, BoneOverride> = {
      Hip: { quaternion: [0.1, 0.2, -0.1, 0.96], position: [0.15, 0.59, -0.05] },
      Left_Arm: { quaternion: [0.2, 0.3, -0.4, 0.84] },
      Right_Elbow: { quaternion: [-0.1, 0.25, 0.15, 0.95] },
    }
    const flipped = flipPose(initial)
    expect(flipped.Right_Arm?.quaternion).toEqual([0.2, -0.3, 0.4, 0.84])
    expect(flipped.Left_Elbow?.quaternion).toEqual([-0.1, -0.25, -0.15, 0.95])
    expect(flipped.Hip?.position).toEqual([-0.15, 0.59, -0.05])

    const restored = flipPose(flipped)
    expect(restored).toEqual(initial)
  })

  it('copySidePose mirrors Left_* onto Right_* cleanly', () => {
    const source: Record<string, BoneOverride> = {
      Left_Wrist: { quaternion: [0.1, 0.2, 0.3, 0.9] },
      Right_Elbow: { quaternion: [0.5, 0.5, 0.5, 0.5] },
    }
    const copied = copySidePose(source, 'left-to-right')
    expect(copied.Right_Wrist?.quaternion).toEqual([0.1, -0.2, -0.3, 0.9])
    expect(copied.Right_Elbow).toBeUndefined()
  })

  it('enforces humanoid bone whitelist and locks EX_* bones unless physicsFrozen is true', () => {
    expect(isEditableHumanoidBone('Hip')).toBe(true)
    expect(isEditableHumanoidBone('Left_Index_02')).toBe(true)
    expect(isEditableHumanoidBone('CL_BodyCollider')).toBe(false)
    expect(isEditableHumanoidBone('Left_ArmRoll')).toBe(false)
    expect(isBoneEditable('EX_Hair_01', false)).toBe(false)
    expect(isBoneEditable('EX_Hair_01', true)).toBe(true)
  })

  it('strips EX_* physics bone overrides on character switch while keeping humanoid overrides', () => {
    const overrides: Record<string, BoneOverride> = {
      Head: { quaternion: [0, 0.2, 0, 0.98] },
      Left_Arm: { quaternion: [0.1, 0, 0, 0.99] },
      EX_Hair_Back_01: { quaternion: [0.2, 0.1, 0, 0.97] },
      EX_Skirt_F_02: { quaternion: [0, 0, 0.3, 0.95] },
    }
    const stripped = stripPhysicsBoneOverrides(overrides)
    expect(Object.keys(stripped)).toEqual(['Head', 'Left_Arm'])
  })

  it('applies and clears 15-joint hand gesture presets per hand', () => {
    const peace = applyHandGesture({}, 'left', 'peace')
    expect(Object.keys(peace)).toHaveLength(15)
    expect(peace.Left_Index_01).toBeDefined()
    expect(peace.Right_Index_01).toBeUndefined()

    const cleared = clearHandOverrides(peace, 'left')
    expect(Object.keys(cleared)).toHaveLength(0)
  })

  it('curls Left fingers with +Z and Right fingers with -Z and respects bind restLookup', () => {
    const fist = applyHandGesture({}, 'both', 'fist', () => IDENTITY_QUAT)
    const leftIndex = quatToBindRelativeEuler(IDENTITY_QUAT, fist.Left_Index_01.quaternion)
    const rightIndex = quatToBindRelativeEuler(IDENTITY_QUAT, fist.Right_Index_01.quaternion)
    expect(leftIndex[2]).toBeGreaterThan(60)
    expect(rightIndex[2]).toBeLessThan(-60)

    const nonIdentityRest = eulerDegToQuat(15, -20, 10)
    const withRest = applyHandGesture({}, 'left', 'fist', () => nonIdentityRest)
    const delta = quatToBindRelativeEuler(nonIdentityRest, withRest.Left_Index_01.quaternion)
    expect(delta[2]).toBeCloseTo(78, 0)
  })
})
