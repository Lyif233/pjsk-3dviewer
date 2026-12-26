import { describe, expect, it } from 'vitest'
import { StudioHistoryStack, type CreativeSnapshot } from '@/lib/studio/history'
import { createDefaultExpressionState } from '@/lib/studio/types'

function makeSnap(wink: number): CreativeSnapshot {
  return {
    expression: {
      ...createDefaultExpressionState(),
      overrides: wink > 0 ? { 'BS_eye.eye_wink_L': wink } : {},
    },
    boneOverrides: {},
    physicsFrozen: false,
    frozenSpringBaseline: {},
  }
}

describe('studio/history', () => {
  it('coalesces continuous drag transactions into a single history step', () => {
    const history = new StudioHistoryStack(50)
    const s0 = makeSnap(0)
    history.beginTransaction(s0)
    // Simulate live drag updates (none pushed individually)
    const sMid = makeSnap(0.4)
    const sEnd = makeSnap(0.9)
    expect(history.undoCount).toBe(0)
    expect(history.commitTransaction(sEnd)).toBe(true)
    expect(history.undoCount).toBe(1)

    const undone = history.undo(sEnd)
    expect(undone).toEqual(s0)
    expect(history.canRedo).toBe(true)

    const redone = history.redo(s0)
    expect(redone).toEqual(sEnd)
    expect(sMid.expression.overrides['BS_eye.eye_wink_L']).toBe(0.4)
  })

  it('ignores no-op transactions when pointerup value equals pointerdown baseline', () => {
    const history = new StudioHistoryStack(50)
    const s0 = makeSnap(0.5)
    history.beginTransaction(s0)
    expect(history.commitTransaction(makeSnap(0.5))).toBe(false)
    expect(history.undoCount).toBe(0)
  })

  it('enforces the 50-step stack limit and truncates redo branch on new edit', () => {
    const history = new StudioHistoryStack(50)
    let cur = makeSnap(0)
    for (let i = 1; i <= 60; i++) {
      const next = makeSnap(i / 100)
      history.recordBefore(cur, next)
      cur = next
    }
    expect(history.undoCount).toBe(50)

    const prev = history.undo(cur)!
    expect(history.canRedo).toBe(true)

    // New edit truncates redo branch
    const branched = makeSnap(0.99)
    history.recordBefore(prev, branched)
    expect(history.canRedo).toBe(false)
  })
})
