import * as THREE from 'three'
import type { BoneOverride } from './types'

export interface BoneTreeEntry {
  name: string
  label: string
  allowTranslate?: boolean
}

export interface BoneTreeGroup {
  id: string
  label: string
  defaultCollapsed?: boolean
  isPhysics?: boolean
  bones: BoneTreeEntry[]
}

export const HUMANOID_BONE_GROUPS: BoneTreeGroup[] = [
  {
    id: 'torso',
    label: '躯干与头部',
    bones: [
      { name: 'Hip', label: '骨盆根骨 (Hip)', allowTranslate: true },
      { name: 'Waist', label: '腰部 (Waist)' },
      { name: 'Spine', label: '下脊柱 (Spine)' },
      { name: 'Chest', label: '胸部 (Chest)' },
      { name: 'Neck', label: '颈部 (Neck)' },
      { name: 'Head', label: '头部 (Head)' },
    ],
  },
  {
    id: 'left-arm',
    label: '左上肢',
    bones: [
      { name: 'Left_Shoulder', label: '左肩' },
      { name: 'Left_Arm', label: '左上臂' },
      { name: 'Left_Elbow', label: '左前臂/肘' },
      { name: 'Left_Wrist', label: '左手腕' },
    ],
  },
  {
    id: 'right-arm',
    label: '右上肢',
    bones: [
      { name: 'Right_Shoulder', label: '右肩' },
      { name: 'Right_Arm', label: '右上臂' },
      { name: 'Right_Elbow', label: '右前臂/肘' },
      { name: 'Right_Wrist', label: '右手腕' },
    ],
  },
  {
    id: 'left-leg',
    label: '左下肢',
    bones: [
      { name: 'Left_Thigh', label: '左大腿' },
      { name: 'Left_Knee', label: '左小腿/膝' },
      { name: 'Left_Ankle', label: '左脚踝' },
      { name: 'Left_Toe', label: '左脚尖' },
    ],
  },
  {
    id: 'right-leg',
    label: '右下肢',
    bones: [
      { name: 'Right_Thigh', label: '右大腿' },
      { name: 'Right_Knee', label: '右小腿/膝' },
      { name: 'Right_Ankle', label: '右脚踝' },
      { name: 'Right_Toe', label: '右脚尖' },
    ],
  },
  {
    id: 'left-fingers',
    label: '左手五指 (15)',
    defaultCollapsed: true,
    bones: [
      { name: 'Left_Thumb_01', label: '左拇指 1' },
      { name: 'Left_Thumb_02', label: '左拇指 2' },
      { name: 'Left_Thumb_03', label: '左拇指 3' },
      { name: 'Left_Index_01', label: '左食指 1' },
      { name: 'Left_Index_02', label: '左食指 2' },
      { name: 'Left_Index_03', label: '左食指 3' },
      { name: 'Left_Middle_01', label: '左中指 1' },
      { name: 'Left_Middle_02', label: '左中指 2' },
      { name: 'Left_Middle_03', label: '左中指 3' },
      { name: 'Left_Ring_01', label: '左无名指 1' },
      { name: 'Left_Ring_02', label: '左无名指 2' },
      { name: 'Left_Ring_03', label: '左无名指 3' },
      { name: 'Left_Pinky_01', label: '左小指 1' },
      { name: 'Left_Pinky_02', label: '左小指 2' },
      { name: 'Left_Pinky_03', label: '左小指 3' },
    ],
  },
  {
    id: 'right-fingers',
    label: '右手五指 (15)',
    defaultCollapsed: true,
    bones: [
      { name: 'Right_Thumb_01', label: '右拇指 1' },
      { name: 'Right_Thumb_02', label: '右拇指 2' },
      { name: 'Right_Thumb_03', label: '右拇指 3' },
      { name: 'Right_Index_01', label: '右食指 1' },
      { name: 'Right_Index_02', label: '右食指 2' },
      { name: 'Right_Index_03', label: '右食指 3' },
      { name: 'Right_Middle_01', label: '右中指 1' },
      { name: 'Right_Middle_02', label: '右中指 2' },
      { name: 'Right_Middle_03', label: '右中指 3' },
      { name: 'Right_Ring_01', label: '右无名指 1' },
      { name: 'Right_Ring_02', label: '右无名指 2' },
      { name: 'Right_Ring_03', label: '右无名指 3' },
      { name: 'Right_Pinky_01', label: '右小指 1' },
      { name: 'Right_Pinky_02', label: '右小指 2' },
      { name: 'Right_Pinky_03', label: '右小指 3' },
    ],
  },
]

export const MAJOR_OVERLAY_JOINTS: readonly string[] = [
  'Hip',
  'Chest',
  'Head',
  'Left_Shoulder',
  'Right_Shoulder',
  'Left_Arm',
  'Right_Arm',
  'Left_Elbow',
  'Right_Elbow',
  'Left_Wrist',
  'Right_Wrist',
  'Left_Thigh',
  'Right_Thigh',
  'Left_Knee',
  'Right_Knee',
  'Left_Ankle',
  'Right_Ankle',
]

export const CENTER_TORSO_BONES = new Set(['Hip', 'Waist', 'Spine', 'Chest', 'Neck', 'Head'])

export const HUMANOID_BONE_WHITELIST = new Set<string>(
  HUMANOID_BONE_GROUPS.flatMap((g) => g.bones.map((b) => b.name)),
)

export function isPhysicsBoneName(name: string): boolean {
  return /^EX_/i.test(name)
}

export function isEditableHumanoidBone(name: string): boolean {
  return HUMANOID_BONE_WHITELIST.has(name)
}

export function isBoneEditable(name: string, physicsFrozen: boolean): boolean {
  if (HUMANOID_BONE_WHITELIST.has(name)) return true
  return physicsFrozen && isPhysicsBoneName(name)
}

/**
 * Strips all character/costume-specific `EX_*` physics bone overrides
 * (used automatically when switching characters or unfreezing physics).
 */
export function stripPhysicsBoneOverrides(
  boneOverrides: Record<string, BoneOverride>,
): Record<string, BoneOverride> {
  const next: Record<string, BoneOverride> = {}
  for (const [name, override] of Object.entries(boneOverrides)) {
    if (!isPhysicsBoneName(name)) {
      next[name] = override
    }
  }
  return next
}

/**
 * Scans an actor's scene graph for `EX_*` spring bones and groups them into Hair / Skirt / Accessories.
 */
export function collectPhysicsBoneGroups(rootGroup: THREE.Object3D): BoneTreeGroup[] {
  const hair: BoneTreeEntry[] = []
  const skirt: BoneTreeEntry[] = []
  const accessory: BoneTreeEntry[] = []
  const seen = new Set<string>()

  rootGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) return
    if (!isPhysicsBoneName(obj.name) || seen.has(obj.name)) return
    if (/_end$/i.test(obj.name) || /Collider/i.test(obj.name)) return
    seen.add(obj.name)
    const entry: BoneTreeEntry = { name: obj.name, label: obj.name }
    if (/hair|kami|pony|twin|bang|side|back|ahoge|braid/i.test(obj.name)) {
      hair.push(entry)
    } else if (/skirt|sk_|dress|coat|mantle|hem|frill/i.test(obj.name)) {
      skirt.push(entry)
    } else {
      accessory.push(entry)
    }
  })

  const groups: BoneTreeGroup[] = []
  if (hair.length > 0) {
    groups.push({
      id: 'ex-hair',
      label: `头发物理骨 (${hair.length})`,
      defaultCollapsed: true,
      isPhysics: true,
      bones: hair,
    })
  }
  if (skirt.length > 0) {
    groups.push({
      id: 'ex-skirt',
      label: `裙摆物理骨 (${skirt.length})`,
      defaultCollapsed: true,
      isPhysics: true,
      bones: skirt,
    })
  }
  if (accessory.length > 0) {
    groups.push({
      id: 'ex-accessory',
      label: `胸饰/配件物理骨 (${accessory.length})`,
      defaultCollapsed: true,
      isPhysics: true,
      bones: accessory,
    })
  }
  return groups
}

// ---------------------------------------------------------------- Mirroring / Symmetry

export function mirrorBoneName(name: string): string | null {
  if (name.startsWith('Left_')) return `Right_${name.slice(5)}`
  if (name.startsWith('Right_')) return `Left_${name.slice(6)}`
  return null
}

/**
 * Sagittal (YZ-plane, X -> -X) reflection of a local rotation quaternion in right-handed glTF space.
 * Pitch (X) is preserved; Yaw (Y) and Roll (Z) are negated. Strictly idempotent: M(M(q)) === q.
 */
export function mirrorQuaternionSagittal(
  q: readonly [number, number, number, number],
): [number, number, number, number] {
  return [q[0], q[1] === 0 ? 0 : -q[1], q[2] === 0 ? 0 : -q[2], q[3]]
}

export function mirrorPositionSagittal(
  p: readonly [number, number, number],
): [number, number, number] {
  return [p[0] === 0 ? 0 : -p[0], p[1], p[2]]
}

export function copySidePose(
  boneOverrides: Record<string, BoneOverride>,
  direction: 'left-to-right' | 'right-to-left',
): Record<string, BoneOverride> {
  const srcPrefix = direction === 'left-to-right' ? 'Left_' : 'Right_'
  const dstPrefix = direction === 'left-to-right' ? 'Right_' : 'Left_'
  const next: Record<string, BoneOverride> = { ...boneOverrides }

  // Clear destination side first so un-overridden source bones don't leave stale dest overrides
  for (const key of Object.keys(next)) {
    if (key.startsWith(dstPrefix)) {
      delete next[key]
    }
  }

  for (const [name, override] of Object.entries(boneOverrides)) {
    if (!name.startsWith(srcPrefix)) continue
    const mirrored = mirrorBoneName(name)
    if (!mirrored) continue
    next[mirrored] = {
      quaternion: mirrorQuaternionSagittal(override.quaternion),
      ...(override.position ? { position: mirrorPositionSagittal(override.position) } : {}),
    }
  }

  return next
}

export function flipPose(
  boneOverrides: Record<string, BoneOverride>,
): Record<string, BoneOverride> {
  const next: Record<string, BoneOverride> = {}

  for (const [name, override] of Object.entries(boneOverrides)) {
    const mirrored = mirrorBoneName(name)
    if (mirrored) {
      next[mirrored] = {
        quaternion: mirrorQuaternionSagittal(override.quaternion),
        ...(override.position ? { position: mirrorPositionSagittal(override.position) } : {}),
      }
    } else if (CENTER_TORSO_BONES.has(name)) {
      next[name] = {
        quaternion: mirrorQuaternionSagittal(override.quaternion),
        ...(override.position ? { position: mirrorPositionSagittal(override.position) } : {}),
      }
    } else {
      next[name] = override
    }
  }

  return next
}

// ---------------------------------------------------------------- Hand Gesture Presets

type FingerName = 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Pinky'

export interface HandGesturePreset {
  id: string
  name: string
  /** Local Euler curl angles (degrees) for Left hand per finger [01, 02, 03] as [x, y, z]. */
  leftAngles: Record<FingerName, [[number, number, number], [number, number, number], [number, number, number]]>
}

export type QuatTuple = [number, number, number, number]
export type Vec3Tuple = [number, number, number]
export type RestQuatLookup = (boneName: string) => readonly [number, number, number, number] | undefined

export const IDENTITY_QUAT: QuatTuple = [0, 0, 0, 1]

export function eulerDegToQuat(x: number, y: number, z: number): QuatTuple {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(x),
      THREE.MathUtils.degToRad(y),
      THREE.MathUtils.degToRad(z),
      'XYZ',
    ),
  )
  return [q.x, q.y, q.z, q.w]
}

/**
 * Computes `q_final = q_rest * q_eulerXYZ` so that `[0, 0, 0]` always restores
 * the bone's exact bind-pose rest quaternion even when `restQuat` is non-identity.
 */
export function bindRelativeEulerToQuat(
  restQuat: readonly [number, number, number, number],
  eulerDeg: readonly [number, number, number],
): QuatTuple {
  const qRest = new THREE.Quaternion(restQuat[0], restQuat[1], restQuat[2], restQuat[3]).normalize()
  const qDelta = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(eulerDeg[0]),
      THREE.MathUtils.degToRad(eulerDeg[1]),
      THREE.MathUtils.degToRad(eulerDeg[2]),
      'XYZ',
    ),
  )
  qRest.multiply(qDelta).normalize()
  return [qRest.x, qRest.y, qRest.z, qRest.w]
}

function round1(v: number): number {
  const r = Math.round(v * 10) / 10
  return Object.is(r, -0) ? 0 : r
}

/**
 * Inverse of `bindRelativeEulerToQuat`: computes `q_delta = q_rest^{-1} * q_current`
 * and returns XYZ Euler angles in degrees (rounded to 1 decimal place).
 */
export function quatToBindRelativeEuler(
  restQuat: readonly [number, number, number, number],
  currentQuat: readonly [number, number, number, number],
): Vec3Tuple {
  const qRestInv = new THREE.Quaternion(restQuat[0], restQuat[1], restQuat[2], restQuat[3])
    .normalize()
    .invert()
  const qCurr = new THREE.Quaternion(
    currentQuat[0],
    currentQuat[1],
    currentQuat[2],
    currentQuat[3],
  ).normalize()
  const qDelta = qRestInv.multiply(qCurr).normalize()
  const euler = new THREE.Euler().setFromQuaternion(qDelta, 'XYZ')
  return [
    round1(THREE.MathUtils.radToDeg(euler.x)),
    round1(THREE.MathUtils.radToDeg(euler.y)),
    round1(THREE.MathUtils.radToDeg(euler.z)),
  ]
}

/**
 * Concise anatomical axis reference for T-Pose bind-relative Euler XYZ degrees
 * (character faces +Z, up +Y, character's left is +X, character's right is -X).
 */
export const ANATOMICAL_AXIS_GUIDE: Record<string, string> = {
  coordinateSystem: 'Right-handed glTF T-Pose (character faces +Z, up +Y, left +X, right -X). All bone angles are XYZ Euler degrees relative to each bone bind rest quaternion ([0,0,0] = T-Pose).',
  Head_and_Neck: '+x nods chin down / -x tilts chin up; +y turns toward character left / -y turns right; +z tilts toward right shoulder / -z tilts toward left shoulder.',
  Spine_Chest_Waist: '+x leans forward / -x leans back; +y twists torso left / -y twists right; +z bends right / -z bends left.',
  Left_Arm: 'Extends along +X in T-Pose. -z lowers arm down toward side (-68 = natural hang), +z raises arm up; -y swings arm forward across chest, +y swings backward.',
  Right_Arm: 'Extends along -X in T-Pose (sagittal mirror of Left_Arm). +z lowers arm down toward side (+68 = natural hang), -z raises arm up; +y swings arm forward across chest, -y swings backward.',
  Left_Elbow: '-y bends left forearm forward/inward (e.g. -90 = right angle bend).',
  Right_Elbow: '+y bends right forearm forward/inward (e.g. +90 = right angle bend).',
  Left_Thigh_and_Right_Thigh: '-x lifts thigh forward, +x swings thigh back; +z abducts Left_Thigh outward, -z abducts Right_Thigh outward.',
  Left_Knee_and_Right_Knee: '+x bends knee backward (0..135).',
  Fingers: '+z curls Left_* fingers inward toward the palm (e.g. +78/+88/+60 for fist), -z extends them backward; Right_* fingers are sagittal mirrors (-z curls inward, +z extends backward).',
  mirrorRule: 'Sagittal mirror between Left_* and Right_* preserves x and negates y and z.',
}

export const HAND_GESTURE_PRESETS: HandGesturePreset[] = [
  {
    id: 'natural',
    name: '自然微曲',
    leftAngles: {
      Thumb: [[5, -8, 10], [0, 0, 12], [0, 0, 10]],
      Index: [[0, 0, 16], [0, 0, 22], [0, 0, 14]],
      Middle: [[0, 0, 20], [0, 0, 26], [0, 0, 16]],
      Ring: [[0, 0, 24], [0, 0, 30], [0, 0, 18]],
      Pinky: [[0, 0, 28], [0, 0, 32], [0, 0, 20]],
    },
  },
  {
    id: 'fist',
    name: '握拳',
    leftAngles: {
      Thumb: [[18, -28, 32], [0, 0, 38], [0, 0, 30]],
      Index: [[0, 0, 78], [0, 0, 88], [0, 0, 60]],
      Middle: [[0, 0, 82], [0, 0, 90], [0, 0, 64]],
      Ring: [[0, 0, 84], [0, 0, 90], [0, 0, 64]],
      Pinky: [[0, 0, 86], [0, 0, 88], [0, 0, 62]],
    },
  },
  {
    id: 'open',
    name: '五指张开',
    leftAngles: {
      Thumb: [[-10, 12, -14], [0, 0, -6], [0, 0, -4]],
      Index: [[0, 10, -4], [0, 0, -2], [0, 0, 0]],
      Middle: [[0, 2, -4], [0, 0, -2], [0, 0, 0]],
      Ring: [[0, -6, -4], [0, 0, -2], [0, 0, 0]],
      Pinky: [[0, -14, -4], [0, 0, -2], [0, 0, 0]],
    },
  },
  {
    id: 'peace',
    name: '比耶 (V 字)',
    leftAngles: {
      Thumb: [[20, -25, 30], [0, 0, 36], [0, 0, 26]],
      Index: [[0, 12, -4], [0, 0, -2], [0, 0, 0]],
      Middle: [[0, -12, -4], [0, 0, -2], [0, 0, 0]],
      Ring: [[0, 0, 84], [0, 0, 90], [0, 0, 62]],
      Pinky: [[0, 0, 86], [0, 0, 88], [0, 0, 60]],
    },
  },
  {
    id: 'point',
    name: '食指指点',
    leftAngles: {
      Thumb: [[16, -24, 26], [0, 0, 32], [0, 0, 24]],
      Index: [[0, 0, -2], [0, 0, 0], [0, 0, 0]],
      Middle: [[0, 0, 82], [0, 0, 90], [0, 0, 62]],
      Ring: [[0, 0, 84], [0, 0, 90], [0, 0, 64]],
      Pinky: [[0, 0, 86], [0, 0, 88], [0, 0, 62]],
    },
  },
  {
    id: 'hold-mic',
    name: '轻握麦克风',
    leftAngles: {
      Thumb: [[14, -20, 22], [0, 0, 22], [0, 0, 18]],
      Index: [[0, 0, 48], [0, 0, 56], [0, 0, 36]],
      Middle: [[0, 0, 54], [0, 0, 60], [0, 0, 40]],
      Ring: [[0, 0, 58], [0, 0, 62], [0, 0, 42]],
      Pinky: [[0, 0, 62], [0, 0, 64], [0, 0, 44]],
    },
  },
]

const FINGER_NAMES: FingerName[] = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']

export function applyHandGesture(
  boneOverrides: Record<string, BoneOverride>,
  hand: 'left' | 'right' | 'both',
  gestureId: string,
  restLookup?: RestQuatLookup,
): Record<string, BoneOverride> {
  const preset = HAND_GESTURE_PRESETS.find((p) => p.id === gestureId)
  if (!preset) return boneOverrides

  const next: Record<string, BoneOverride> = { ...boneOverrides }
  const sides: Array<'Left' | 'Right'> =
    hand === 'both' ? ['Left', 'Right'] : hand === 'left' ? ['Left'] : ['Right']

  for (const side of sides) {
    for (const finger of FINGER_NAMES) {
      const joints = preset.leftAngles[finger]
      joints.forEach(([x, y, z], idx) => {
        const boneName = `${side}_${finger}_0${idx + 1}`
        const euler: Vec3Tuple = side === 'Left' ? [x, y, z] : [x, y === 0 ? 0 : -y, z === 0 ? 0 : -z]
        const rest = restLookup?.(boneName)
        const quaternion = rest
          ? bindRelativeEulerToQuat(rest, euler)
          : side === 'Left'
            ? eulerDegToQuat(x, y, z)
            : mirrorQuaternionSagittal(eulerDegToQuat(x, y, z))
        next[boneName] = { quaternion }
      })
    }
  }

  return next
}

export function clearHandOverrides(
  boneOverrides: Record<string, BoneOverride>,
  hand: 'left' | 'right' | 'both',
): Record<string, BoneOverride> {
  const next: Record<string, BoneOverride> = { ...boneOverrides }
  const sides: Array<'Left' | 'Right'> =
    hand === 'both' ? ['Left', 'Right'] : hand === 'left' ? ['Left'] : ['Right']
  for (const side of sides) {
    for (const finger of FINGER_NAMES) {
      for (let i = 1; i <= 3; i++) {
        delete next[`${side}_${finger}_0${i}`]
      }
    }
  }
  return next
}
