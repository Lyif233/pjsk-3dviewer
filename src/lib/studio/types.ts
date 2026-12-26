import type { MotionPhase } from '@/lib/stage/motion'

export type StudioTab = 'expression' | 'pose' | 'environment' | 'camera'
export type GazeMode = 'off' | 'manual' | 'camera'
export type LightSpace = 'view' | 'world'
export type BackgroundKind = 'unit-gradient' | 'solid' | 'linear-gradient' | 'radial-gradient'
export type AspectPreset = 'free' | '1:1' | '3:4' | '9:16' | '16:9'

export interface MotionSourceRef {
  characterId: number
  unit: string
}

export type BodyMotionSource = 'self' | MotionSourceRef
export type FaceMotionSource = 'self' | 'follow-body' | MotionSourceRef

export interface BoneOverride {
  quaternion: [number, number, number, number]
  position?: [number, number, number]
}

export interface StudioWindState {
  angleDeg: number
  strength: number
  gust: boolean
}

export interface StudioExpressionState {
  overrides: Record<string, number>
  gazeMode: GazeMode
  gazeYaw: number
  gazePitch: number
  headFollowWeight: number
}

export interface StudioPoseState {
  motionPhase: MotionPhase
  motionTime: number
  playing: boolean
  playbackRate: number
  loopCurrentPhase: boolean
  bodyMotionSource: BodyMotionSource
  faceMotionSource: FaceMotionSource
  boneOverrides: Record<string, BoneOverride>
  physicsFrozen: boolean
  frozenSpringBaseline: Record<string, [number, number, number, number]>
  wind: StudioWindState
}

export interface StudioLightingState {
  space: LightSpace
  azimuthDeg: number
  elevationDeg: number
  lightColor: string
  lightIntensity: number
  shadowStrength: number
  ambientTint: string
  rimIntensity: number
  outlineWidth: number
  outlinesVisible: boolean
}

export interface StudioBackgroundState {
  kind: BackgroundKind
  colorA: string
  colorB: string
  angleDeg: number
  showPlatform: boolean
  showFeetShadow: boolean
}

export interface StudioCameraState {
  fov: number
  dollyZoom: boolean
  aspectPreset: AspectPreset
  showGrid: boolean
  screenshotScale: 1 | 2 | 4
  transparentPng: boolean
}

export interface StudioState {
  expression: StudioExpressionState
  pose: StudioPoseState
  lighting: StudioLightingState
  background: StudioBackgroundState
  camera: StudioCameraState
}

export interface StudioLookHint {
  server: string
  characterId: number
  unit: string
  costumeNumber: number
  colorId: number
  hair: number | null
  head: number | null
}

export interface StudioPresetDocument {
  format: 'pjsk-3dviewer-studio-preset'
  version: 1
  name: string
  createdAt: number
  lookHint?: StudioLookHint
  expression: {
    overrides: Record<string, number>
    gazeMode: GazeMode
    gazeYaw: number
    gazePitch: number
    headFollowWeight: number
  }
  pose: {
    motionPhase: MotionPhase
    motionTime: number
    playing: boolean
    playbackRate: number
    bodyMotionSource: BodyMotionSource
    faceMotionSource: FaceMotionSource
    boneOverrides: Record<string, BoneOverride>
    physicsFrozen: boolean
    wind: StudioWindState
  }
  environment: {
    lighting: StudioLightingState
    background: StudioBackgroundState
  }
  camera: {
    position: [number, number, number]
    target: [number, number, number]
    fov: number
    aspectPreset: AspectPreset
  }
}

export interface StudioPresetApplyOptions {
  expression: boolean
  pose: boolean
  environment: boolean
  camera: boolean
  lookHint: boolean
}

export const DEFAULT_PRESET_APPLY_OPTIONS: StudioPresetApplyOptions = {
  expression: true,
  pose: true,
  environment: true,
  camera: true,
  lookHint: false,
}

/**
 * Matches Phase 1 default key light direction `normalize(-0.35, 0.55, 0.76)`:
 *   azimuth = atan2(-0.35, 0.76) ≈ -24.73 deg
 *   elevation = asin(0.55 / sqrt(1.0026)) ≈ 33.32 deg
 */
export const DEFAULT_LIGHT_AZIMUTH_DEG = -24.73
export const DEFAULT_LIGHT_ELEVATION_DEG = 33.32
export const DEFAULT_OUTLINE_WIDTH = 0.0016
export const DEFAULT_CAMERA_FOV = 24

export const STUDIO_PRESETS_STORAGE_KEY = 'pjsk-3dviewer:studio-presets:v1'

export function createDefaultExpressionState(): StudioExpressionState {
  return {
    overrides: {},
    gazeMode: 'off',
    gazeYaw: 0,
    gazePitch: 0,
    headFollowWeight: 0.25,
  }
}

export function createDefaultPoseState(): StudioPoseState {
  return {
    motionPhase: 'intro',
    motionTime: 0,
    playing: true,
    playbackRate: 1,
    loopCurrentPhase: false,
    bodyMotionSource: 'self',
    faceMotionSource: 'self',
    boneOverrides: {},
    physicsFrozen: false,
    frozenSpringBaseline: {},
    wind: {
      angleDeg: 90,
      strength: 0,
      gust: true,
    },
  }
}

export function createDefaultLightingState(): StudioLightingState {
  return {
    space: 'view',
    azimuthDeg: DEFAULT_LIGHT_AZIMUTH_DEG,
    elevationDeg: DEFAULT_LIGHT_ELEVATION_DEG,
    lightColor: '#ffffff',
    lightIntensity: 1,
    shadowStrength: 1,
    ambientTint: '#ffffff',
    rimIntensity: 0.1,
    outlineWidth: DEFAULT_OUTLINE_WIDTH,
    outlinesVisible: true,
  }
}

export function createDefaultBackgroundState(): StudioBackgroundState {
  return {
    kind: 'unit-gradient',
    colorA: '#1e222a',
    colorB: '#384359',
    angleDeg: 135,
    showPlatform: true,
    showFeetShadow: true,
  }
}

export function createDefaultCameraState(): StudioCameraState {
  return {
    fov: DEFAULT_CAMERA_FOV,
    dollyZoom: false,
    aspectPreset: 'free',
    showGrid: false,
    screenshotScale: 2,
    transparentPng: true,
  }
}

export function createDefaultStudioState(): StudioState {
  return {
    expression: createDefaultExpressionState(),
    pose: createDefaultPoseState(),
    lighting: createDefaultLightingState(),
    background: createDefaultBackgroundState(),
    camera: createDefaultCameraState(),
  }
}

export function isSameMotionSource(
  a: BodyMotionSource | FaceMotionSource,
  b: BodyMotionSource | FaceMotionSource,
): boolean {
  if (a === b) return true
  if (typeof a === 'string' || typeof b === 'string') return false
  return a.characterId === b.characterId && a.unit === b.unit
}

export function hasActiveStudioOverrides(state: StudioState): boolean {
  if (Object.keys(state.expression.overrides).length > 0) return true
  if (state.expression.gazeMode !== 'off') return true
  if (Object.keys(state.pose.boneOverrides).length > 0) return true
  if (state.pose.physicsFrozen) return true
  if (state.pose.wind.strength > 0) return true
  if (state.pose.bodyMotionSource !== 'self' || state.pose.faceMotionSource !== 'self') return true
  if (state.pose.playbackRate !== 1 || state.pose.loopCurrentPhase) return true
  const defLight = createDefaultLightingState()
  if (
    state.lighting.space !== defLight.space ||
    Math.abs(state.lighting.azimuthDeg - defLight.azimuthDeg) > 0.1 ||
    Math.abs(state.lighting.elevationDeg - defLight.elevationDeg) > 0.1 ||
    state.lighting.lightColor.toLowerCase() !== defLight.lightColor ||
    Math.abs(state.lighting.lightIntensity - defLight.lightIntensity) > 0.005 ||
    Math.abs(state.lighting.shadowStrength - defLight.shadowStrength) > 0.005 ||
    state.lighting.ambientTint.toLowerCase() !== defLight.ambientTint ||
    Math.abs(state.lighting.rimIntensity - defLight.rimIntensity) > 0.005 ||
    Math.abs(state.lighting.outlineWidth - defLight.outlineWidth) > 0.00005 ||
    state.lighting.outlinesVisible !== defLight.outlinesVisible
  ) {
    return true
  }
  if (
    state.background.kind !== 'unit-gradient' ||
    !state.background.showPlatform ||
    !state.background.showFeetShadow
  ) {
    return true
  }
  if (state.camera.fov !== DEFAULT_CAMERA_FOV || state.camera.aspectPreset !== 'free') {
    return true
  }
  return false
}

export function sphericalToLightDirection(
  azimuthDeg: number,
  elevationDeg: number,
): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180
  const el = (elevationDeg * Math.PI) / 180
  const cosEl = Math.cos(el)
  return [cosEl * Math.sin(az), Math.sin(el), cosEl * Math.cos(az)]
}

export function aspectRatioValue(preset: AspectPreset): number | null {
  switch (preset) {
    case '1:1':
      return 1
    case '3:4':
      return 3 / 4
    case '9:16':
      return 9 / 16
    case '16:9':
      return 16 / 9
    default:
      return null
  }
}

export function buildStudioPresetDocument(params: {
  name: string
  state: StudioState
  cameraPose: { position: [number, number, number]; target: [number, number, number] }
  lookHint?: StudioLookHint
}): StudioPresetDocument {
  const { name, state, cameraPose, lookHint } = params
  return {
    format: 'pjsk-3dviewer-studio-preset',
    version: 1,
    name: name.trim() || '未命名摆拍方案',
    createdAt: Date.now(),
    ...(lookHint ? { lookHint: { ...lookHint } } : {}),
    expression: {
      overrides: { ...state.expression.overrides },
      gazeMode: state.expression.gazeMode,
      gazeYaw: state.expression.gazeYaw,
      gazePitch: state.expression.gazePitch,
      headFollowWeight: state.expression.headFollowWeight,
    },
    pose: {
      motionPhase: state.pose.motionPhase,
      motionTime: state.pose.motionTime,
      playing: state.pose.playing,
      playbackRate: state.pose.playbackRate,
      bodyMotionSource:
        typeof state.pose.bodyMotionSource === 'string'
          ? state.pose.bodyMotionSource
          : { ...state.pose.bodyMotionSource },
      faceMotionSource:
        typeof state.pose.faceMotionSource === 'string'
          ? state.pose.faceMotionSource
          : { ...state.pose.faceMotionSource },
      boneOverrides: Object.fromEntries(
        Object.entries(state.pose.boneOverrides).map(([k, v]) => [
          k,
          {
            quaternion: [...v.quaternion] as [number, number, number, number],
            ...(v.position ? { position: [...v.position] as [number, number, number] } : {}),
          },
        ]),
      ),
      physicsFrozen: state.pose.physicsFrozen,
      wind: { ...state.pose.wind },
    },
    environment: {
      lighting: { ...state.lighting },
      background: { ...state.background },
    },
    camera: {
      position: [...cameraPose.position] as [number, number, number],
      target: [...cameraPose.target] as [number, number, number],
      fov: state.camera.fov,
      aspectPreset: state.camera.aspectPreset,
    },
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const isTuple3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(isNum)

const isTuple4 = (v: unknown): v is [number, number, number, number] =>
  Array.isArray(v) && v.length === 4 && v.every(isNum)

const VALID_GAZE = new Set<GazeMode>(['off', 'manual', 'camera'])
const VALID_PHASE = new Set<MotionPhase>(['intro', 'loop', 'rest'])
const VALID_SPACE = new Set<LightSpace>(['view', 'world'])
const VALID_BG = new Set<BackgroundKind>([
  'unit-gradient',
  'solid',
  'linear-gradient',
  'radial-gradient',
])
const VALID_ASPECT = new Set<AspectPreset>(['free', '1:1', '3:4', '9:16', '16:9'])

function parseMotionSourceRef(v: unknown): MotionSourceRef | null {
  if (!isRecord(v)) return null
  if (!isNum(v.characterId) || typeof v.unit !== 'string' || !v.unit) return null
  return { characterId: Math.trunc(v.characterId), unit: v.unit }
}

export function validateStudioPresetDocument(
  raw: unknown,
): { ok: true; preset: StudioPresetDocument } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: '方案文件不是有效的 JSON 对象' }
  }
  if (raw.format !== 'pjsk-3dviewer-studio-preset') {
    return { ok: false, error: '不支持的方案格式标识（期望 pjsk-3dviewer-studio-preset）' }
  }
  if (raw.version !== 1) {
    return { ok: false, error: `不支持的方案版本：${String(raw.version)}（仅支持 v1）` }
  }

  const defExpr = createDefaultExpressionState()
  const defPose = createDefaultPoseState()
  const defLight = createDefaultLightingState()
  const defBg = createDefaultBackgroundState()

  const rawExpr = isRecord(raw.expression) ? raw.expression : {}
  const overrides: Record<string, number> = {}
  if (isRecord(rawExpr.overrides)) {
    for (const [k, v] of Object.entries(rawExpr.overrides)) {
      if (isNum(v)) overrides[k] = Math.min(1, Math.max(0, v))
    }
  }
  const gazeMode = VALID_GAZE.has(rawExpr.gazeMode as GazeMode)
    ? (rawExpr.gazeMode as GazeMode)
    : defExpr.gazeMode

  const rawPose = isRecord(raw.pose) ? raw.pose : {}
  const motionPhase = VALID_PHASE.has(rawPose.motionPhase as MotionPhase)
    ? (rawPose.motionPhase as MotionPhase)
    : defPose.motionPhase

  let bodyMotionSource: BodyMotionSource = 'self'
  if (rawPose.bodyMotionSource !== 'self') {
    bodyMotionSource = parseMotionSourceRef(rawPose.bodyMotionSource) ?? 'self'
  }
  let faceMotionSource: FaceMotionSource = 'self'
  if (rawPose.faceMotionSource === 'follow-body') {
    faceMotionSource = 'follow-body'
  } else if (rawPose.faceMotionSource !== 'self') {
    faceMotionSource = parseMotionSourceRef(rawPose.faceMotionSource) ?? 'self'
  }

  const boneOverrides: Record<string, BoneOverride> = {}
  if (isRecord(rawPose.boneOverrides)) {
    for (const [boneName, entry] of Object.entries(rawPose.boneOverrides)) {
      if (!isRecord(entry) || !isTuple4(entry.quaternion)) continue
      boneOverrides[boneName] = {
        quaternion: entry.quaternion,
        ...(isTuple3(entry.position) ? { position: entry.position } : {}),
      }
    }
  }

  const rawWind = isRecord(rawPose.wind) ? rawPose.wind : {}
  const rawEnv = isRecord(raw.environment) ? raw.environment : {}
  const rawLight = isRecord(rawEnv.lighting) ? rawEnv.lighting : {}
  const rawBg = isRecord(rawEnv.background) ? rawEnv.background : {}
  const rawCam = isRecord(raw.camera) ? raw.camera : {}

  let lookHint: StudioLookHint | undefined
  if (isRecord(raw.lookHint)) {
    const lh = raw.lookHint
    if (
      typeof lh.server === 'string' &&
      isNum(lh.characterId) &&
      typeof lh.unit === 'string' &&
      isNum(lh.costumeNumber) &&
      isNum(lh.colorId)
    ) {
      lookHint = {
        server: lh.server,
        characterId: Math.trunc(lh.characterId),
        unit: lh.unit,
        costumeNumber: Math.trunc(lh.costumeNumber),
        colorId: Math.trunc(lh.colorId),
        hair: isNum(lh.hair) ? Math.trunc(lh.hair) : null,
        head: isNum(lh.head) ? Math.trunc(lh.head) : null,
      }
    }
  }

  const preset: StudioPresetDocument = {
    format: 'pjsk-3dviewer-studio-preset',
    version: 1,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '导入的摆拍方案',
    createdAt: isNum(raw.createdAt) ? raw.createdAt : Date.now(),
    ...(lookHint ? { lookHint } : {}),
    expression: {
      overrides,
      gazeMode,
      gazeYaw: isNum(rawExpr.gazeYaw) ? Math.min(1, Math.max(-1, rawExpr.gazeYaw)) : 0,
      gazePitch: isNum(rawExpr.gazePitch) ? Math.min(1, Math.max(-1, rawExpr.gazePitch)) : 0,
      headFollowWeight: isNum(rawExpr.headFollowWeight)
        ? Math.min(1, Math.max(0, rawExpr.headFollowWeight))
        : defExpr.headFollowWeight,
    },
    pose: {
      motionPhase,
      motionTime: isNum(rawPose.motionTime) ? Math.max(0, rawPose.motionTime) : 0,
      playing: typeof rawPose.playing === 'boolean' ? rawPose.playing : false,
      playbackRate: isNum(rawPose.playbackRate)
        ? Math.min(2, Math.max(0.25, rawPose.playbackRate))
        : 1,
      bodyMotionSource,
      faceMotionSource,
      boneOverrides,
      physicsFrozen: Boolean(rawPose.physicsFrozen),
      wind: {
        angleDeg: isNum(rawWind.angleDeg) ? ((rawWind.angleDeg % 360) + 360) % 360 : 90,
        strength: isNum(rawWind.strength) ? Math.min(1, Math.max(0, rawWind.strength)) : 0,
        gust: typeof rawWind.gust === 'boolean' ? rawWind.gust : true,
      },
    },
    environment: {
      lighting: {
        space: VALID_SPACE.has(rawLight.space as LightSpace)
          ? (rawLight.space as LightSpace)
          : defLight.space,
        azimuthDeg: isNum(rawLight.azimuthDeg)
          ? Math.min(180, Math.max(-180, rawLight.azimuthDeg))
          : defLight.azimuthDeg,
        elevationDeg: isNum(rawLight.elevationDeg)
          ? Math.min(85, Math.max(-60, rawLight.elevationDeg))
          : defLight.elevationDeg,
        lightColor:
          typeof rawLight.lightColor === 'string' ? rawLight.lightColor : defLight.lightColor,
        lightIntensity: isNum(rawLight.lightIntensity)
          ? Math.min(1.5, Math.max(0.5, rawLight.lightIntensity))
          : defLight.lightIntensity,
        shadowStrength: isNum(rawLight.shadowStrength)
          ? Math.min(1.5, Math.max(0, rawLight.shadowStrength))
          : defLight.shadowStrength,
        ambientTint:
          typeof rawLight.ambientTint === 'string' ? rawLight.ambientTint : defLight.ambientTint,
        rimIntensity: isNum(rawLight.rimIntensity)
          ? Math.min(0.6, Math.max(0, rawLight.rimIntensity))
          : defLight.rimIntensity,
        outlineWidth: isNum(rawLight.outlineWidth)
          ? Math.min(0.004, Math.max(0, rawLight.outlineWidth))
          : defLight.outlineWidth,
        outlinesVisible:
          typeof rawLight.outlinesVisible === 'boolean'
            ? rawLight.outlinesVisible
            : defLight.outlinesVisible,
      },
      background: {
        kind: VALID_BG.has(rawBg.kind as BackgroundKind)
          ? (rawBg.kind as BackgroundKind)
          : defBg.kind,
        colorA: typeof rawBg.colorA === 'string' ? rawBg.colorA : defBg.colorA,
        colorB: typeof rawBg.colorB === 'string' ? rawBg.colorB : defBg.colorB,
        angleDeg: isNum(rawBg.angleDeg) ? ((rawBg.angleDeg % 360) + 360) % 360 : defBg.angleDeg,
        showPlatform:
          typeof rawBg.showPlatform === 'boolean' ? rawBg.showPlatform : defBg.showPlatform,
        showFeetShadow:
          typeof rawBg.showFeetShadow === 'boolean' ? rawBg.showFeetShadow : defBg.showFeetShadow,
      },
    },
    camera: {
      position: isTuple3(rawCam.position) ? rawCam.position : [0.85, 1.45, 2.65],
      target: isTuple3(rawCam.target) ? rawCam.target : [0, 0.5, 0],
      fov: isNum(rawCam.fov) ? Math.min(55, Math.max(12, rawCam.fov)) : DEFAULT_CAMERA_FOV,
      aspectPreset: VALID_ASPECT.has(rawCam.aspectPreset as AspectPreset)
        ? (rawCam.aspectPreset as AspectPreset)
        : 'free',
    },
  }

  return { ok: true, preset }
}

export function applyStudioPresetToState(
  current: StudioState,
  preset: StudioPresetDocument,
  options: StudioPresetApplyOptions,
): StudioState {
  return {
    expression: options.expression
      ? {
          overrides: { ...preset.expression.overrides },
          gazeMode: preset.expression.gazeMode,
          gazeYaw: preset.expression.gazeYaw,
          gazePitch: preset.expression.gazePitch,
          headFollowWeight: preset.expression.headFollowWeight,
        }
      : current.expression,
    pose: options.pose
      ? {
          ...current.pose,
          motionPhase: preset.pose.motionPhase,
          motionTime: preset.pose.motionTime,
          playing: preset.pose.playing,
          playbackRate: preset.pose.playbackRate,
          bodyMotionSource:
            typeof preset.pose.bodyMotionSource === 'string'
              ? preset.pose.bodyMotionSource
              : { ...preset.pose.bodyMotionSource },
          faceMotionSource:
            typeof preset.pose.faceMotionSource === 'string'
              ? preset.pose.faceMotionSource
              : { ...preset.pose.faceMotionSource },
          boneOverrides: Object.fromEntries(
            Object.entries(preset.pose.boneOverrides).map(([k, v]) => [
              k,
              {
                quaternion: [...v.quaternion] as [number, number, number, number],
                ...(v.position ? { position: [...v.position] as [number, number, number] } : {}),
              },
            ]),
          ),
          physicsFrozen: preset.pose.physicsFrozen,
          wind: { ...preset.pose.wind },
        }
      : current.pose,
    lighting: options.environment ? { ...preset.environment.lighting } : current.lighting,
    background: options.environment ? { ...preset.environment.background } : current.background,
    camera: options.camera
      ? {
          ...current.camera,
          fov: preset.camera.fov,
          aspectPreset: preset.camera.aspectPreset,
        }
      : current.camera,
  }
}

export interface StoredStudioPresetEntry {
  id: string
  preset: StudioPresetDocument
}

export function loadSavedStudioPresets(): StoredStudioPresetEntry[] {
  try {
    const raw = localStorage.getItem(STUDIO_PRESETS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const result: StoredStudioPresetEntry[] = []
    for (const item of parsed) {
      if (!isRecord(item) || typeof item.id !== 'string') continue
      const validated = validateStudioPresetDocument(item.preset)
      if (validated.ok) {
        result.push({ id: item.id, preset: validated.preset })
      }
    }
    return result
  } catch {
    return []
  }
}

export function saveSavedStudioPresets(entries: StoredStudioPresetEntry[]): void {
  try {
    localStorage.setItem(STUDIO_PRESETS_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignore storage quota errors
  }
}
