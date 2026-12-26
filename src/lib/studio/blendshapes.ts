import type * as THREE from 'three'

export type BlendShapeGroupId = 'eyeblow' | 'eye' | 'mouth' | 'other'

export interface BlendShapeDescriptor {
  channel: string
  shortName: string
  label: string
  group: BlendShapeGroupId
}

export interface ExpressionPreset {
  id: string
  name: string
  weights: Record<string, number>
}

export const BLENDSHAPE_GROUP_LABELS: Record<BlendShapeGroupId, string> = {
  eyeblow: '眉毛',
  eye: '眼睛',
  mouth: '口型',
  other: '其他',
}

/**
 * Chinese semantic labels for PJSK's standard 59 Face BlendShape channels.
 */
export const BLENDSHAPE_LABELS: Record<string, string> = {
  // Eyebrows (10)
  'BS_eyeblow.eyeblow_happy': '开心眉',
  'BS_eyeblow.eyeblow_sad': '悲伤眉',
  'BS_eyeblow.eyeblow_kime': '认真/决胜眉',
  'BS_eyeblow.eyeblow_smile': '微笑眉',
  'BS_eyeblow.eyeblow_komari': '困扰八字眉',
  'BS_eyeblow.eyeblow_nikori': '弯弯笑眉',
  'BS_eyeblow.eyeblow_ikari': '生气眉',
  'BS_eyeblow.eyeblow_up': '挑眉',
  'BS_eyeblow.eyeblow_dw': '压眉',
  'BS_eyeblow.eyeblow_ce': '眉心聚拢',

  // Eyes (18)
  'BS_eye.eye_happy': '笑眼弯弯',
  'BS_eye.eye_close': '闭眼',
  'BS_eye.eye_wink_L': '左眼眨眼 Wink',
  'BS_eye.eye_wink_R': '右眼眨眼 Wink',
  'BS_eye.eye_close_L': '左眼轻闭',
  'BS_eye.eye_close_R': '右眼轻闭',
  'BS_eye.eye_sad': '哀伤眼',
  'BS_eye.eye_bikkuri': '惊讶瞪大',
  'BS_eye.eye_jitome': '死鱼眼/半睁盯视',
  'BS_eye.eye_kiritsu': '凛然眼',
  'BS_eye.eye_wail': '哭泣眼',
  'BS_eye.eye_nagomi': '柔和眯眼',
  'BS_eye.eye_scale': '瞳孔缩放',
  'BS_eye.eye_wup': '上眼睑抬起',
  'BS_eye.eye_wdw': '下眼睑上抬',
  'BS_eye.eye_elup': '眼神上扬',
  'BS_eye.eye_chikara_L': '左眼用力眯',
  'BS_eye.eye_chikara_R': '右眼用力眯',

  // Mouth (27)
  'BS_mouth.mouth_a': '母音 A（张嘴）',
  'BS_mouth.mouth_i': '母音 I（扁嘴）',
  'BS_mouth.mouth_u': '母音 U（嘟嘴）',
  'BS_mouth.mouth_e': '母音 E（微张）',
  'BS_mouth.mouth_o': '母音 O（圆口）',
  'BS_mouth.mouth_a2': '母音 A2（大张）',
  'BS_mouth.mouth_i2': '母音 I2（宽扁）',
  'BS_mouth.mouth_u2': '母音 U2（小圆）',
  'BS_mouth.mouth_e2': '母音 E2（中张）',
  'BS_mouth.mouth_o2': '母音 O2（大圆）',
  'BS_mouth.mouth_i3': '母音 I3（紧扁）',
  'BS_mouth.mouth_e3': '母音 E3（轻张）',
  'BS_mouth.mouth_happy': '开心张嘴笑',
  'BS_mouth.mouth_niko': '甜甜微笑',
  'BS_mouth.mouth_grin': '露齿笑',
  'BS_mouth.mouth_niyari': '坏笑/自信勾唇',
  'BS_mouth.mouth_sad': '悲伤撇嘴',
  'BS_mouth.mouth_mu': '鼓腮嘟嘴',
  'BS_mouth.mouth_fukigen': '不满撇嘴',
  'BS_mouth.mouth_odoroki': '吃惊张口',
  'BS_mouth.mouth_shout': '呐喊大叫',
  'BS_mouth.mouth_kime': '决胜自信嘴',
  'BS_mouth.mouth_funbari': '咬牙用力',
  'BS_mouth.mouth_akire': '无语微张',
  'BS_mouth.mouth_spread': '嘴角拉宽',
  'BS_mouth.mouth_thin': '嘴唇变薄',
  'BS_mouth.mouth_up': '嘴角上扬',

  // Look (4 - handled by gaze module)
  'BS_look.look_left': '视线向左',
  'BS_look.look_right': '视线向右',
  'BS_look.look_up': '视线向上',
  'BS_look.look_down': '视线向下',
}

export function isLookChannel(channel: string): boolean {
  return channel.startsWith('BS_look.')
}

export function groupOfBlendShape(channel: string): BlendShapeGroupId {
  if (channel.startsWith('BS_eyeblow.')) return 'eyeblow'
  if (channel.startsWith('BS_eye.')) return 'eye'
  if (channel.startsWith('BS_mouth.')) return 'mouth'
  return 'other'
}

export function shortNameOfBlendShape(channel: string): string {
  const dot = channel.indexOf('.')
  return dot >= 0 ? channel.slice(dot + 1) : channel
}

export function describeBlendShape(channel: string): BlendShapeDescriptor {
  const shortName = shortNameOfBlendShape(channel)
  return {
    channel,
    shortName,
    label: BLENDSHAPE_LABELS[channel] ?? shortName,
    group: groupOfBlendShape(channel),
  }
}

/**
 * Dynamically discovers all non-`BS_look.*` morph target channels mounted on the actor's face meshes.
 */
export function collectExpressionDescriptors(faceMeshes: THREE.Mesh[]): BlendShapeDescriptor[] {
  const seen = new Set<string>()
  const list: BlendShapeDescriptor[] = []

  for (const mesh of faceMeshes) {
    const dict = mesh.morphTargetDictionary
    if (!dict) continue
    const entries = Object.entries(dict).sort(([, a], [, b]) => a - b)
    for (const [channel] of entries) {
      if (isLookChannel(channel) || seen.has(channel)) continue
      seen.add(channel)
      list.push(describeBlendShape(channel))
    }
  }

  return list
}

export function filterBlendShapes(
  descriptors: BlendShapeDescriptor[],
  query: string,
): BlendShapeDescriptor[] {
  const q = query.trim().toLowerCase()
  if (!q) return descriptors
  return descriptors.filter(
    (d) =>
      d.label.toLowerCase().includes(q) ||
      d.shortName.toLowerCase().includes(q) ||
      d.channel.toLowerCase().includes(q),
  )
}

export const EXPRESSION_PRESETS: ExpressionPreset[] = [
  {
    id: 'neutral',
    name: '默认自然',
    weights: {},
  },
  {
    id: 'bright-smile',
    name: '元气笑颜',
    weights: {
      'BS_eyeblow.eyeblow_happy': 0.85,
      'BS_eye.eye_happy': 0.9,
      'BS_mouth.mouth_happy': 0.9,
    },
  },
  {
    id: 'gentle-smile',
    name: '温柔微笑',
    weights: {
      'BS_eyeblow.eyeblow_smile': 0.65,
      'BS_eye.eye_nagomi': 0.45,
      'BS_mouth.mouth_niko': 0.85,
    },
  },
  {
    id: 'wink-left',
    name: '单眼 Wink',
    weights: {
      'BS_eyeblow.eyeblow_nikori': 0.7,
      'BS_eye.eye_wink_L': 1.0,
      'BS_mouth.mouth_niko': 0.9,
    },
  },
  {
    id: 'jitome',
    name: '死鱼眼无语',
    weights: {
      'BS_eyeblow.eyeblow_dw': 0.6,
      'BS_eye.eye_jitome': 0.95,
      'BS_mouth.mouth_akire': 0.75,
    },
  },
  {
    id: 'shy-troubled',
    name: '害羞困扰',
    weights: {
      'BS_eyeblow.eyeblow_komari': 0.9,
      'BS_eye.eye_sad': 0.35,
      'BS_mouth.mouth_mu': 0.65,
    },
  },
  {
    id: 'surprised',
    name: '吃惊',
    weights: {
      'BS_eyeblow.eyeblow_up': 0.85,
      'BS_eye.eye_bikkuri': 0.9,
      'BS_mouth.mouth_odoroki': 0.85,
    },
  },
  {
    id: 'determined',
    name: '认真决胜',
    weights: {
      'BS_eyeblow.eyeblow_kime': 0.9,
      'BS_eye.eye_kiritsu': 0.85,
      'BS_mouth.mouth_kime': 0.75,
    },
  },
  {
    id: 'smirk',
    name: '自信坏笑',
    weights: {
      'BS_eyeblow.eyeblow_kime': 0.55,
      'BS_eye.eye_kiritsu': 0.5,
      'BS_mouth.mouth_niyari': 0.95,
    },
  },
  {
    id: 'sing-a',
    name: '歌唱 A',
    weights: {
      'BS_eyeblow.eyeblow_happy': 0.5,
      'BS_mouth.mouth_a': 0.9,
    },
  },
  {
    id: 'sing-i',
    name: '歌唱 I',
    weights: {
      'BS_eyeblow.eyeblow_smile': 0.4,
      'BS_mouth.mouth_i': 0.85,
    },
  },
  {
    id: 'sing-u',
    name: '歌唱 U',
    weights: {
      'BS_eyeblow.eyeblow_smile': 0.35,
      'BS_mouth.mouth_u': 0.85,
    },
  },
  {
    id: 'sing-e',
    name: '歌唱 E',
    weights: {
      'BS_eyeblow.eyeblow_happy': 0.4,
      'BS_mouth.mouth_e': 0.85,
    },
  },
  {
    id: 'sing-o',
    name: '歌唱 O',
    weights: {
      'BS_eyeblow.eyeblow_up': 0.35,
      'BS_mouth.mouth_o': 0.9,
    },
  },
]

/**
 * Applies a single BlendShape channel override without disturbing other channels
 * (other channels continue to follow the underlying motion curve).
 */
export function setSingleExpressionOverride(
  current: Record<string, number>,
  channel: string,
  value: number,
): Record<string, number> {
  if (isLookChannel(channel)) return current
  return {
    ...current,
    [channel]: Math.min(1, Math.max(0, value)),
  }
}

export function clearSingleExpressionOverride(
  current: Record<string, number>,
  channel: string,
): Record<string, number> {
  if (!(channel in current)) return current
  const next = { ...current }
  delete next[channel]
  return next
}

/**
 * Anti-clipping preset takeover: writes EVERY non-`BS_look.*` facial channel explicitly
 * (setting channels not in the preset to `0`) so residual `face_loop` weights never overlap
 * and distort eyes/mouth. Never writes `BS_look.*`.
 */
export function applyExpressionPreset(
  availableChannels: readonly string[],
  preset: ExpressionPreset,
): Record<string, number> {
  const next: Record<string, number> = {}
  for (const ch of availableChannels) {
    if (isLookChannel(ch)) continue
    const target = preset.weights[ch]
    next[ch] = typeof target === 'number' ? Math.min(1, Math.max(0, target)) : 0
  }
  // Also include preset keys if availableChannels was empty (e.g. before model finished loading)
  for (const [ch, val] of Object.entries(preset.weights)) {
    if (isLookChannel(ch)) continue
    if (!(ch in next)) {
      next[ch] = Math.min(1, Math.max(0, val))
    }
  }
  return next
}
