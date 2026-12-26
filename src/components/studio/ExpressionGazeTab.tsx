import { Eye, RotateCcw, Search } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
  applyExpressionPreset,
  BLENDSHAPE_GROUP_LABELS,
  clearSingleExpressionOverride,
  EXPRESSION_PRESETS,
  filterBlendShapes,
  setSingleExpressionOverride,
  type BlendShapeDescriptor,
  type BlendShapeGroupId,
} from '@/lib/studio/blendshapes'
import type { GazeMode, StudioExpressionState } from '@/lib/studio/types'

export interface ExpressionGazeTabProps {
  expression: StudioExpressionState
  descriptors: BlendShapeDescriptor[]
  onChange: (next: StudioExpressionState) => void
  onDiscreteChange: (next: StudioExpressionState) => void
  onBeginDrag: () => void
  onEndDrag: () => void
}

const GROUP_FILTERS: Array<{ id: 'all' | BlendShapeGroupId; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'eyeblow', label: BLENDSHAPE_GROUP_LABELS.eyeblow },
  { id: 'eye', label: BLENDSHAPE_GROUP_LABELS.eye },
  { id: 'mouth', label: BLENDSHAPE_GROUP_LABELS.mouth },
  { id: 'other', label: BLENDSHAPE_GROUP_LABELS.other },
]

export function ExpressionGazeTab({
  expression,
  descriptors,
  onChange,
  onDiscreteChange,
  onBeginDrag,
  onEndDrag,
}: ExpressionGazeTabProps) {
  const [query, setQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState<'all' | BlendShapeGroupId>('all')
  const padRef = useRef<HTMLDivElement | null>(null)
  const draggingPadRef = useRef(false)

  const availableChannels = useMemo(() => descriptors.map((d) => d.channel), [descriptors])
  const overrideCount = Object.keys(expression.overrides).length

  const filteredDescriptors = useMemo(() => {
    const byQuery = filterBlendShapes(descriptors, query)
    if (groupFilter === 'all') return byQuery
    return byQuery.filter((d) => d.group === groupFilter)
  }, [descriptors, query, groupFilter])

  const updateGazeFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2
    const gazeYaw = Math.max(-1, Math.min(1, Number(nx.toFixed(3))))
    const gazePitch = Math.max(-1, Math.min(1, Number(ny.toFixed(3))))
    onChange({
      ...expression,
      gazeMode: 'manual',
      gazeYaw,
      gazePitch,
    })
  }

  return (
    <div className="studio-tab-content">
      {/* Section 1: Gaze Tracking */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Eye size={14} />
            双模式视线追踪
          </h4>
        </div>

        <div className="studio-segmented" role="group" aria-label="视线追踪模式">
          {(
            [
              { id: 'off', label: '跟随动作' },
              { id: 'camera', label: '自动看镜头' },
              { id: 'manual', label: '2D 摇杆盘' },
            ] as Array<{ id: GazeMode; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="studio-seg-btn"
              data-active={expression.gazeMode === item.id ? 'true' : undefined}
              onClick={() => onDiscreteChange({ ...expression, gazeMode: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>

        {expression.gazeMode === 'manual' && (
          <div className="xy-pad-wrap">
            <div
              ref={padRef}
              className="xy-pad"
              role="slider"
              aria-label="2D 视线摇杆盘"
              aria-valuetext={`水平 ${Math.round(expression.gazeYaw * 100)}%, 垂直 ${Math.round(expression.gazePitch * 100)}%`}
              tabIndex={0}
              onPointerDown={(e) => {
                draggingPadRef.current = true
                e.currentTarget.setPointerCapture(e.pointerId)
                onBeginDrag()
                updateGazeFromPointer(e.clientX, e.clientY)
              }}
              onPointerMove={(e) => {
                if (!draggingPadRef.current) return
                updateGazeFromPointer(e.clientX, e.clientY)
              }}
              onPointerUp={(e) => {
                if (!draggingPadRef.current) return
                draggingPadRef.current = false
                e.currentTarget.releasePointerCapture(e.pointerId)
                onEndDrag()
              }}
              onDoubleClick={() =>
                onDiscreteChange({
                  ...expression,
                  gazeYaw: 0,
                  gazePitch: 0,
                })
              }
            >
              <span className="xy-axis-h" />
              <span className="xy-axis-v" />
              <span
                className="xy-dot"
                style={{
                  left: `${(expression.gazeYaw * 0.5 + 0.5) * 100}%`,
                  top: `${(0.5 - expression.gazePitch * 0.5) * 100}%`,
                }}
              />
            </div>
            <div className="xy-pad-meta">
              <span>
                水平 {Math.round(expression.gazeYaw * 100)}% · 垂直{' '}
                {Math.round(expression.gazePitch * 100)}%
              </span>
              <span className="muted-hint">双击回中</span>
            </div>
          </div>
        )}

        {expression.gazeMode !== 'off' && (
          <label className="studio-slider-row">
            <div className="studio-slider-label">
              <span>头/颈联动跟随权重</span>
              <span>{Math.round(expression.headFollowWeight * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={expression.headFollowWeight}
              onPointerDown={onBeginDrag}
              onPointerUp={onEndDrag}
              onChange={(e) =>
                onChange({ ...expression, headFollowWeight: Number(e.target.value) })
              }
            />
          </label>
        )}
      </section>

      {/* Section 2: Built-in Expression Presets */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>组合表情预设</h4>
          {overrideCount > 0 && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => onDiscreteChange({ ...expression, overrides: {} })}
            >
              <RotateCcw size={12} />
              恢复动作表情
            </button>
          )}
        </div>
        <div className="studio-preset-grid">
          {EXPRESSION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="studio-chip-btn"
              onClick={() =>
                onDiscreteChange({
                  ...expression,
                  overrides: applyExpressionPreset(availableChannels, preset),
                })
              }
            >
              {preset.name}
            </button>
          ))}
        </div>
      </section>

      {/* Section 3: 59-Channel Sliders */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            五官细调（{descriptors.length} 通道
            {overrideCount > 0 ? ` · 已锁定 ${overrideCount}` : ''}）
          </h4>
        </div>

        <div className="studio-search-box">
          <Search size={14} />
          <input
            type="text"
            placeholder="搜索表情（如 笑眼、wink、口型 a）…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="studio-sub-pills">
          {GROUP_FILTERS.map((g) => (
            <button
              key={g.id}
              type="button"
              className="studio-pill-btn"
              data-active={groupFilter === g.id ? 'true' : undefined}
              onClick={() => setGroupFilter(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="blendshape-list">
          {filteredDescriptors.length === 0 ? (
            <div className="studio-empty-hint">
              {descriptors.length === 0 ? '等待角色脸部模型加载…' : '无匹配的五官通道'}
            </div>
          ) : (
            filteredDescriptors.map((d) => {
              const isLocked = d.channel in expression.overrides
              const value = isLocked ? expression.overrides[d.channel] : 0
              return (
                <div
                  key={d.channel}
                  className="blendshape-row"
                  data-locked={isLocked ? 'true' : undefined}
                >
                  <div className="blendshape-row-head">
                    <span className="blendshape-label">
                      {d.label}
                      <span className="blendshape-short">{d.shortName}</span>
                    </span>
                    <div className="blendshape-row-right">
                      <span className="blendshape-pct">
                        {isLocked ? `${Math.round(value * 100)}%` : '跟随'}
                      </span>
                      {isLocked && (
                        <button
                          type="button"
                          className="tiny-reset-btn"
                          title="取消该通道手动锁定，恢复动作驱动"
                          onClick={() =>
                            onDiscreteChange({
                              ...expression,
                              overrides: clearSingleExpressionOverride(
                                expression.overrides,
                                d.channel,
                              ),
                            })
                          }
                        >
                          <RotateCcw size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={value}
                    onPointerDown={onBeginDrag}
                    onPointerUp={onEndDrag}
                    onChange={(e) =>
                      onChange({
                        ...expression,
                        overrides: setSingleExpressionOverride(
                          expression.overrides,
                          d.channel,
                          Number(e.target.value),
                        ),
                      })
                    }
                  />
                </div>
              )
            })
          )}
        </div>
      </section>
    </div>
  )
}
