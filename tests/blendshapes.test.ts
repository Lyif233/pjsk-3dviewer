import { describe, expect, it } from 'vitest'
import {
  applyExpressionPreset,
  clearSingleExpressionOverride,
  describeBlendShape,
  EXPRESSION_PRESETS,
  filterBlendShapes,
  setSingleExpressionOverride,
} from '@/lib/studio/blendshapes'

const SAMPLE_CHANNELS = [
  'BS_eyeblow.eyeblow_happy',
  'BS_eyeblow.eyeblow_sad',
  'BS_eye.eye_happy',
  'BS_eye.eye_wink_L',
  'BS_eye.eye_jitome',
  'BS_mouth.mouth_happy',
  'BS_mouth.mouth_a',
  'BS_mouth.mouth_niko',
  'BS_look.look_left',
  'BS_look.look_right',
  'BS_look.look_up',
  'BS_look.look_down',
]

describe('studio/blendshapes', () => {
  it('single-channel override only modifies the targeted channel and ignores BS_look.*', () => {
    let overrides: Record<string, number> = {}
    overrides = setSingleExpressionOverride(overrides, 'BS_eye.eye_wink_L', 0.75)
    expect(overrides).toEqual({ 'BS_eye.eye_wink_L': 0.75 })

    // Clamps to [0, 1]
    overrides = setSingleExpressionOverride(overrides, 'BS_mouth.mouth_a', 1.4)
    expect(overrides['BS_mouth.mouth_a']).toBe(1)

    // Never writes BS_look.*
    const afterLook = setSingleExpressionOverride(overrides, 'BS_look.look_left', 0.8)
    expect(afterLook).toBe(overrides)
    expect('BS_look.look_left' in afterLook).toBe(false)

    // Clear single channel
    const afterClear = clearSingleExpressionOverride(afterLook, 'BS_eye.eye_wink_L')
    expect(afterClear).toEqual({ 'BS_mouth.mouth_a': 1 })
  })

  it('applying an expression preset explicitly zeroes all unmentioned non-look channels without polluting BS_look.*', () => {
    const winkPreset = EXPRESSION_PRESETS.find((p) => p.id === 'wink-left')!
    const result = applyExpressionPreset(SAMPLE_CHANNELS, winkPreset)

    expect(result['BS_eye.eye_wink_L']).toBe(1)
    expect(result['BS_mouth.mouth_niko']).toBe(0.9)
    // Channels not in the preset MUST be explicitly 0 to prevent face_loop clipping
    expect(result['BS_eye.eye_happy']).toBe(0)
    expect(result['BS_mouth.mouth_a']).toBe(0)
    expect(result['BS_eyeblow.eyeblow_sad']).toBe(0)
    // BS_look.* must never be written
    expect('BS_look.look_left' in result).toBe(false)
    expect('BS_look.look_right' in result).toBe(false)
    expect('BS_look.look_up' in result).toBe(false)
    expect('BS_look.look_down' in result).toBe(false)
  })

  it('supports fuzzy search across Chinese labels and native short names', () => {
    const descriptors = SAMPLE_CHANNELS.filter((c) => !c.startsWith('BS_look.')).map(
      describeBlendShape,
    )
    expect(filterBlendShapes(descriptors, '死鱼眼').map((d) => d.channel)).toEqual([
      'BS_eye.eye_jitome',
    ])
    expect(filterBlendShapes(descriptors, 'wink').map((d) => d.channel)).toEqual([
      'BS_eye.eye_wink_L',
    ])
  })
})
