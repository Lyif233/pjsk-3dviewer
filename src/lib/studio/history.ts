import type { BoneOverride, StudioExpressionState } from './types'

export interface CreativeSnapshot {
  expression: StudioExpressionState
  boneOverrides: Record<string, BoneOverride>
  physicsFrozen: boolean
  frozenSpringBaseline: Record<string, [number, number, number, number]>
}

export function cloneCreativeSnapshot(s: CreativeSnapshot): CreativeSnapshot {
  return {
    expression: {
      overrides: { ...s.expression.overrides },
      gazeMode: s.expression.gazeMode,
      gazeYaw: s.expression.gazeYaw,
      gazePitch: s.expression.gazePitch,
      headFollowWeight: s.expression.headFollowWeight,
    },
    boneOverrides: Object.fromEntries(
      Object.entries(s.boneOverrides).map(([k, v]) => [
        k,
        {
          quaternion: [...v.quaternion] as [number, number, number, number],
          ...(v.position ? { position: [...v.position] as [number, number, number] } : {}),
        },
      ]),
    ),
    physicsFrozen: s.physicsFrozen,
    frozenSpringBaseline: Object.fromEntries(
      Object.entries(s.frozenSpringBaseline).map(([k, q]) => [
        k,
        [...q] as [number, number, number, number],
      ]),
    ),
  }
}

export function snapshotsEqual(a: CreativeSnapshot, b: CreativeSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * 50-step Undo/Redo history stack with transaction coalescing for slider/gizmo drags.
 */
export class StudioHistoryStack {
  private readonly limit: number
  private past: CreativeSnapshot[] = []
  private future: CreativeSnapshot[] = []
  private pendingBaseline: CreativeSnapshot | null = null

  constructor(limit = 50) {
    this.limit = Math.max(1, limit)
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  get undoCount(): number {
    return this.past.length
  }

  get redoCount(): number {
    return this.future.length
  }

  get inTransaction(): boolean {
    return this.pendingBaseline !== null
  }

  /**
   * Captures the baseline snapshot at `pointerdown` before a continuous drag.
   */
  beginTransaction(current: CreativeSnapshot): void {
    if (this.pendingBaseline) return
    this.pendingBaseline = cloneCreativeSnapshot(current)
  }

  /**
   * Commits a continuous drag at `pointerup` as a single history step (skipped if unchanged).
   */
  commitTransaction(current: CreativeSnapshot): boolean {
    const baseline = this.pendingBaseline
    this.pendingBaseline = null
    if (!baseline) return false
    if (snapshotsEqual(baseline, current)) return false
    this.pushBaseline(baseline)
    return true
  }

  cancelTransaction(): void {
    this.pendingBaseline = null
  }

  /**
   * Records a discrete edit by storing the pre-edit snapshot.
   */
  recordBefore(before: CreativeSnapshot, after: CreativeSnapshot): boolean {
    if (snapshotsEqual(before, after)) return false
    this.pushBaseline(cloneCreativeSnapshot(before))
    return true
  }

  private pushBaseline(baseline: CreativeSnapshot): void {
    this.past.push(baseline)
    if (this.past.length > this.limit) {
      this.past.shift()
    }
    this.future = []
  }

  undo(current: CreativeSnapshot): CreativeSnapshot | null {
    this.pendingBaseline = null
    const previous = this.past.pop()
    if (!previous) return null
    this.future.push(cloneCreativeSnapshot(current))
    if (this.future.length > this.limit) {
      this.future.shift()
    }
    return cloneCreativeSnapshot(previous)
  }

  redo(current: CreativeSnapshot): CreativeSnapshot | null {
    this.pendingBaseline = null
    const next = this.future.pop()
    if (!next) return null
    this.past.push(cloneCreativeSnapshot(current))
    if (this.past.length > this.limit) {
      this.past.shift()
    }
    return cloneCreativeSnapshot(next)
  }

  clear(): void {
    this.past = []
    this.future = []
    this.pendingBaseline = null
  }
}
