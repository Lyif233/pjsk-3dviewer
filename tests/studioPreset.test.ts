import { describe, expect, it } from 'vitest'
import {
  applyStudioPresetToState,
  buildStudioPresetDocument,
  createDefaultStudioState,
  validateStudioPresetDocument,
} from '@/lib/studio/types'

describe('studio/preset', () => {
  it('builds and validates a StudioPresetDocument v1 round-trip', () => {
    const state = createDefaultStudioState()
    state.expression.overrides = { 'BS_eye.eye_happy': 0.85 }
    state.expression.gazeMode = 'camera'
    state.pose.boneOverrides = { Head: { quaternion: [0, 0.2, 0, 0.98] } }
    state.lighting.space = 'world'
    state.lighting.rimIntensity = 0.45
    state.background.kind = 'solid'
    state.background.colorA = '#00ff00'
    state.camera.fov = 18
    state.camera.aspectPreset = '3:4'

    const doc = buildStudioPresetDocument({
      name: '逆光微笑',
      state,
      cameraPose: { position: [1, 1.2, 2.5], target: [0, 0.6, 0] },
      lookHint: {
        server: 'jp',
        characterId: 21,
        unit: 'piapro',
        costumeNumber: 1,
        colorId: 1,
        hair: null,
        head: null,
      },
    })

    const validated = validateStudioPresetDocument(JSON.parse(JSON.stringify(doc)))
    expect(validated.ok).toBe(true)
    if (validated.ok) {
      expect(validated.preset.name).toBe('逆光微笑')
      expect(validated.preset.expression.gazeMode).toBe('camera')
      expect(validated.preset.environment.lighting.space).toBe('world')
      expect(validated.preset.camera.aspectPreset).toBe('3:4')
      expect(validated.preset.lookHint?.characterId).toBe(21)
    }
  })

  it('rejects unsupported formats and versions', () => {
    expect(validateStudioPresetDocument(null).ok).toBe(false)
    expect(validateStudioPresetDocument({ format: 'other', version: 1 }).ok).toBe(false)
    expect(
      validateStudioPresetDocument({ format: 'pjsk-3dviewer-studio-preset', version: 2 }).ok,
    ).toBe(false)
  })

  it('applies only selected categories during selective restore', () => {
    const current = createDefaultStudioState()
    current.expression.overrides = { 'BS_mouth.mouth_a': 0.5 }
    current.lighting.lightColor = '#ffaa00'
    current.camera.fov = 30

    const presetState = createDefaultStudioState()
    presetState.expression.overrides = { 'BS_eye.eye_wink_L': 1 }
    presetState.lighting.lightColor = '#00ccff'
    presetState.camera.fov = 16
    const preset = buildStudioPresetDocument({
      name: '测试方案',
      state: presetState,
      cameraPose: { position: [0, 1, 2], target: [0, 0.5, 0] },
    })

    // Apply ONLY expression & camera; keep current environment/lighting untouched
    const merged = applyStudioPresetToState(current, preset, {
      expression: true,
      pose: false,
      environment: false,
      camera: true,
      lookHint: false,
    })

    expect(merged.expression.overrides).toEqual({ 'BS_eye.eye_wink_L': 1 })
    expect(merged.camera.fov).toBe(16)
    expect(merged.lighting.lightColor).toBe('#ffaa00')
  })
})
