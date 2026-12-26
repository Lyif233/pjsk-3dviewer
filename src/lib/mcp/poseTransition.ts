import * as THREE from 'three'
import { IDENTITY_QUAT, type QuatTuple, type Vec3Tuple } from '@/lib/studio/skeleton'
import type { BoneOverride, StudioState } from '@/lib/studio/types'

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return 1 - (1 - clamped) ** 3
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

function slerpQuat(a: readonly [number, number, number, number], b: readonly [number, number, number, number], t: number): QuatTuple {
  const qa = new THREE.Quaternion(a[0], a[1], a[2], a[3]).normalize()
  const qb = new THREE.Quaternion(b[0], b[1], b[2], b[3]).normalize()
  qa.slerp(qb, t)
  return [qa.x, qa.y, qa.z, qa.w]
}

export interface InterpolateStudioOptions {
  /** Fallback start quaternions (current live node quaternions) for bones not in `from.pose.boneOverrides`. */
  startBoneQuats?: Record<string, QuatTuple>
  /** Fallback end quaternions (rest quaternions) for bones being removed in `to.pose.boneOverrides`. */
  endBoneQuats?: Record<string, QuatTuple>
  /** Fallback start/end Hip positions when interpolating Hip translation. */
  defaultHipPosition?: Vec3Tuple
}

/**
 * Pure interpolation between two `StudioState` snapshots at normalized progress `rawT` in `[0, 1]`.
 * Uses `THREE.Quaternion.slerp` for bone rotations and `easeOutCubic` for scalar/vector channels.
 */
export function interpolateStudioState(
  from: StudioState,
  to: StudioState,
  rawT: number,
  options: InterpolateStudioOptions = {},
): StudioState {
  if (rawT >= 1) return to
  const t = easeOutCubic(rawT)

  const boneNames = new Set<string>([
    ...Object.keys(from.pose.boneOverrides),
    ...Object.keys(to.pose.boneOverrides),
  ])

  const nextBoneOverrides: Record<string, BoneOverride> = {}
  for (const name of boneNames) {
    const fromOv = from.pose.boneOverrides[name]
    const toOv = to.pose.boneOverrides[name]
    const qStart = fromOv?.quaternion ?? options.startBoneQuats?.[name] ?? IDENTITY_QUAT
    const qEnd = toOv?.quaternion ?? options.endBoneQuats?.[name] ?? IDENTITY_QUAT
    const quaternion = slerpQuat(qStart, qEnd, t)

    let position: Vec3Tuple | undefined
    if (name === 'Hip' && (fromOv?.position || toOv?.position)) {
      const pStart = fromOv?.position ?? options.defaultHipPosition ?? [0, 0, 0]
      const pEnd = toOv?.position ?? options.defaultHipPosition ?? [0, 0, 0]
      position = lerpVec3(pStart, pEnd, t)
    }

    nextBoneOverrides[name] = position ? { quaternion, position } : { quaternion }
  }

  const exprKeys = new Set<string>([
    ...Object.keys(from.expression.overrides),
    ...Object.keys(to.expression.overrides),
  ])
  const nextExprOverrides: Record<string, number> = {}
  for (const key of exprKeys) {
    const vStart = from.expression.overrides[key] ?? 0
    const vEnd = to.expression.overrides[key] ?? 0
    nextExprOverrides[key] = lerp(vStart, vEnd, t)
  }

  return {
    ...to,
    pose: {
      ...to.pose,
      boneOverrides: nextBoneOverrides,
    },
    expression: {
      ...to.expression,
      overrides: nextExprOverrides,
      gazeYaw: lerp(from.expression.gazeYaw, to.expression.gazeYaw, t),
      gazePitch: lerp(from.expression.gazePitch, to.expression.gazePitch, t),
      headFollowWeight: lerp(from.expression.headFollowWeight, to.expression.headFollowWeight, t),
    },
  }
}

export interface StartTransitionParams {
  from: StudioState
  to: StudioState
  durationMs: number
  startBoneQuats?: Record<string, QuatTuple>
  endBoneQuats?: Record<string, QuatTuple>
  defaultHipPosition?: Vec3Tuple
  onFrame: (state: StudioState) => void
  onComplete: (baseline: StudioState, finalState: StudioState) => void
}

type RafGlobal = typeof globalThis & {
  requestAnimationFrame?: (cb: (time: number) => void) => number
  cancelAnimationFrame?: (id: number) => void
}

/**
 * Manages a single active smooth MCP pose/expression transition with immediate
 * preemption on user interaction and atomic history commit upon completion.
 */
export class PoseTransitionController {
  private rafId: number | null = null
  private activeId = 0

  get isActive(): boolean {
    return this.rafId !== null
  }

  cancel(): void {
    const g = globalThis as RafGlobal
    if (this.rafId !== null) {
      g.cancelAnimationFrame?.(this.rafId)
      this.rafId = null
    }
    this.activeId += 1
  }

  start(params: StartTransitionParams): void {
    this.cancel()
    const duration = Math.max(0, Math.min(3000, params.durationMs))
    const g = globalThis as RafGlobal
    const raf = g.requestAnimationFrame

    if (duration <= 0 || typeof raf !== 'function') {
      params.onFrame(params.to)
      params.onComplete(params.from, params.to)
      return
    }

    const runId = ++this.activeId
    const startTime = performance.now()
    const interpOpts: InterpolateStudioOptions = {
      startBoneQuats: params.startBoneQuats,
      endBoneQuats: params.endBoneQuats,
      defaultHipPosition: params.defaultHipPosition,
    }

    const tick = (now: number) => {
      if (this.activeId !== runId) return
      const elapsed = now - startTime
      const rawT = Math.min(1, elapsed / duration)
      if (rawT >= 1) {
        this.rafId = null
        params.onFrame(params.to)
        params.onComplete(params.from, params.to)
        return
      }
      const frameState = interpolateStudioState(params.from, params.to, rawT, interpOpts)
      params.onFrame(frameState)
      this.rafId = raf(tick)
    }

    this.rafId = raf(tick)
  }
}
