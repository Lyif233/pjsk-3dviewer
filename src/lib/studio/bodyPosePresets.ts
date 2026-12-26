import {
  applyHandGesture,
  bindRelativeEulerToQuat,
  IDENTITY_QUAT,
  type RestQuatLookup,
  type Vec3Tuple,
} from './skeleton'
import type { BoneOverride } from './types'

export interface BodyPosePreset {
  id: string
  name: string
  description: string
  /** Bind-relative Euler XYZ degrees per bone */
  bones: Record<string, Vec3Tuple>
  leftHandGesture?: string
  rightHandGesture?: string
  hipOffset?: Vec3Tuple
  isRestPose?: boolean
}

export const BODY_POSE_PRESETS: BodyPosePreset[] = [
  {
    id: 't-pose',
    name: '标准 T-Pose',
    description: '清空所有身体骨骼覆盖并切回原始绑定 T-Pose。',
    bones: {},
    isRestPose: true,
  },
  {
    id: 'natural-stand',
    name: '自然放松站立',
    description: '双臂自然下垂于身侧并微留空气感，肘部与手指自然微曲，胸腰微挺。',
    bones: {
      Spine: [-2, 0, 0],
      Chest: [-3, 0, 0],
      Head: [-2, 0, 0],
      Left_Shoulder: [0, 0, -5],
      Right_Shoulder: [0, 0, 5],
      Left_Arm: [4, -6, -68],
      Right_Arm: [4, 6, 68],
      Left_Elbow: [0, -14, -6],
      Right_Elbow: [0, 14, 6],
      Left_Wrist: [0, 0, -6],
      Right_Wrist: [0, 0, 6],
      Left_Thigh: [0, 4, 3],
      Right_Thigh: [0, -4, -3],
    },
    leftHandGesture: 'natural',
    rightHandGesture: 'natural',
  },
  {
    id: 'hands-on-hips',
    name: '自信双手叉腰',
    description: '双上臂外展下沉、前臂内折抵住腰胯两侧，脊柱微后仰、头部微扬。',
    bones: {
      Spine: [-4, 0, 0],
      Chest: [-5, 0, 0],
      Head: [-5, 0, 0],
      Left_Shoulder: [0, 6, -6],
      Right_Shoulder: [0, -6, 6],
      Left_Arm: [12, 18, -42],
      Right_Arm: [12, -18, 42],
      Left_Elbow: [-12, -92, -18],
      Right_Elbow: [-12, 92, 18],
      Left_Wrist: [0, -18, -28],
      Right_Wrist: [0, 18, 28],
      Left_Thigh: [0, 5, 4],
      Right_Thigh: [0, -5, -4],
    },
    leftHandGesture: 'fist',
    rightHandGesture: 'fist',
  },
  {
    id: 'wave-hello',
    name: '元气挥手打招呼',
    description: '右臂抬起屈肘至肩头旁五指张开打招呼，左臂自然下垂，头部向左微歪 8°。',
    bones: {
      Spine: [-2, -6, 2],
      Chest: [-3, -6, 3],
      Neck: [0, 4, -3],
      Head: [-4, 6, -8],
      Right_Shoulder: [0, -4, -14],
      Right_Arm: [-10, 18, -32],
      Right_Elbow: [0, 96, 12],
      Right_Wrist: [0, 8, -10],
      Left_Shoulder: [0, 0, -5],
      Left_Arm: [4, -6, -66],
      Left_Elbow: [0, -16, -6],
      Left_Wrist: [0, 0, -6],
      Left_Thigh: [0, 4, 3],
      Right_Thigh: [0, -4, -3],
    },
    leftHandGesture: 'natural',
    rightHandGesture: 'open',
  },
  {
    id: 'peace-pose',
    name: '俏皮脸旁比耶',
    description: '右臂屈肘举至脸颊侧前方比耶 V 字，左臂自然轻摆，头部微侧倾。',
    bones: {
      Spine: [-2, 6, -2],
      Chest: [-2, 6, -2],
      Head: [-3, -6, 9],
      Right_Shoulder: [0, 6, -6],
      Right_Arm: [-24, 48, 24],
      Right_Elbow: [-8, 118, 12],
      Right_Wrist: [10, -24, 14],
      Left_Shoulder: [0, 0, -5],
      Left_Arm: [6, -10, -64],
      Left_Elbow: [0, -24, -8],
      Left_Wrist: [0, 0, -6],
      Left_Thigh: [0, 4, 3],
      Right_Thigh: [0, -4, -3],
    },
    leftHandGesture: 'natural',
    rightHandGesture: 'peace',
  },
  {
    id: 'crossed-arms',
    name: '酷飒抱胸站姿',
    description: '双肩微沉，左右上臂前收、双前臂在胸前交叉叠放。',
    bones: {
      Spine: [-3, 0, 0],
      Chest: [-4, 0, 0],
      Head: [-3, 0, 0],
      Left_Shoulder: [0, -12, -8],
      Right_Shoulder: [0, 12, 8],
      Left_Arm: [18, -56, -48],
      Right_Arm: [18, 56, 48],
      Left_Elbow: [10, -102, -16],
      Right_Elbow: [10, 102, 16],
      Left_Wrist: [0, -12, 8],
      Right_Wrist: [0, 12, -8],
      Left_Thigh: [0, 4, 3],
      Right_Thigh: [0, -4, -3],
    },
    leftHandGesture: 'natural',
    rightHandGesture: 'natural',
  },
  {
    id: 'idol-point',
    name: '偶像指点决胜姿',
    description: '右臂向前斜上方伸展食指指点镜头方向，左手叉腰稳住重心，躯干微侧转。',
    bones: {
      Spine: [-3, 10, -2],
      Chest: [-4, 12, -2],
      Neck: [0, -8, 0],
      Head: [-4, -12, 6],
      Right_Shoulder: [0, 12, -8],
      Right_Arm: [-18, 62, -14],
      Right_Elbow: [0, 22, 6],
      Right_Wrist: [0, -8, 6],
      Left_Shoulder: [0, 6, -6],
      Left_Arm: [12, 18, -42],
      Left_Elbow: [-12, -92, -18],
      Left_Wrist: [0, -18, -28],
      Left_Thigh: [0, 6, 4],
      Right_Thigh: [-6, -8, -4],
    },
    leftHandGesture: 'fist',
    rightHandGesture: 'point',
  },
]

export function getBodyPosePreset(presetId: string): BodyPosePreset | undefined {
  return BODY_POSE_PRESETS.find((p) => p.id === presetId)
}

/**
 * Generates bind-safe `boneOverrides` for a full-body pose preset using the current
 * actor's bind rest quaternions.
 */
export function buildBodyPoseOverrides(
  presetId: string,
  restLookup: RestQuatLookup,
  availableBones?: ReadonlySet<string>,
): Record<string, BoneOverride> | null {
  const preset = getBodyPosePreset(presetId)
  if (!preset) return null
  if (preset.isRestPose) return {}

  let overrides: Record<string, BoneOverride> = {}
  for (const [boneName, eulerDeg] of Object.entries(preset.bones)) {
    if (availableBones && availableBones.size > 0 && !availableBones.has(boneName)) continue
    const restQuat = restLookup(boneName) ?? IDENTITY_QUAT
    overrides[boneName] = {
      quaternion: bindRelativeEulerToQuat(restQuat, eulerDeg),
    }
  }

  if (preset.leftHandGesture) {
    overrides = applyHandGesture(overrides, 'left', preset.leftHandGesture, restLookup)
  }
  if (preset.rightHandGesture) {
    overrides = applyHandGesture(overrides, 'right', preset.rightHandGesture, restLookup)
  }

  if (preset.hipOffset) {
    const hipRest = restLookup('Hip') ?? IDENTITY_QUAT
    const existingHip = overrides.Hip
    overrides.Hip = {
      quaternion: existingHip?.quaternion ?? [...hipRest],
      position: [...preset.hipOffset],
    }
  }

  return overrides
}
