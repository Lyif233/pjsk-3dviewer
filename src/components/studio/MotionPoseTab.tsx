import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FlipHorizontal2,
  Hand,
  Loader2,
  Lock,
  Move,
  Rotate3d,
  RotateCcw,
  Unlock,
  Wind,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { getCharacterName, getUnitDisplayName } from '@/lib/characters'
import type { RoleRef } from '@/lib/resolver/AssetResolver'
import {
  applyHandGesture,
  clearHandOverrides,
  copySidePose,
  flipPose,
  HAND_GESTURE_PRESETS,
  HUMANOID_BONE_GROUPS,
  type BoneTreeGroup,
  type RestQuatLookup,
} from '@/lib/studio/skeleton'
import type { BodyMotionSource, FaceMotionSource, MotionSourceRef, StudioPoseState } from '@/lib/studio/types'

export interface MotionPoseTabProps {
  pose: StudioPoseState
  activeRole: RoleRef | null
  availableMotionRoles: RoleRef[]
  physicsBoneGroups: BoneTreeGroup[]
  availableBones: Set<string>
  selectedBoneName: string | null
  gizmoMode: 'rotate' | 'translate'
  localApiAvailable: boolean
  isMotionRoleCached: (ref: MotionSourceRef) => boolean
  motionCacheProgress: (ref: MotionSourceRef) => number | null
  onCacheMotionRole: (ref: MotionSourceRef) => void
  onSelectBone: (boneName: string | null) => void
  onGizmoModeChange: (mode: 'rotate' | 'translate') => void
  onPoseChange: (next: StudioPoseState) => void
  onPoseDiscreteChange: (next: StudioPoseState) => void
  onToggleFreezePhysics: () => void
  getBoneRestQuaternion?: RestQuatLookup
}

function encodeRoleRef(ref: MotionSourceRef): string {
  return `${ref.characterId}:${ref.unit}`
}

function decodeRoleRef(value: string): MotionSourceRef | null {
  const [cidStr, unit] = value.split(':')
  const cid = Number(cidStr)
  if (!Number.isFinite(cid) || !unit) return null
  return { characterId: cid, unit }
}

function roleLabel(r: RoleRef): string {
  const charName = getCharacterName(r.characterId)
  return r.characterId >= 21 ? `${charName} (${getUnitDisplayName(r.unit)})` : charName
}

export function MotionPoseTab({
  pose,
  activeRole,
  availableMotionRoles,
  physicsBoneGroups,
  availableBones,
  selectedBoneName,
  gizmoMode,
  localApiAvailable,
  isMotionRoleCached,
  motionCacheProgress,
  onCacheMotionRole,
  onSelectBone,
  onGizmoModeChange,
  onPoseChange,
  onPoseDiscreteChange,
  onToggleFreezePhysics,
  getBoneRestQuaternion,
}: MotionPoseTabProps) {
  const [handTarget, setHandTarget] = useState<'left' | 'right' | 'both'>('both')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    for (const g of HUMANOID_BONE_GROUPS) {
      if (g.defaultCollapsed) init[g.id] = true
    }
    return init
  })

  const boneOverrideCount = Object.keys(pose.boneOverrides).length

  const bodySourceValue =
    pose.bodyMotionSource === 'self' ? 'self' : encodeRoleRef(pose.bodyMotionSource)
  const faceSourceValue =
    typeof pose.faceMotionSource === 'string'
      ? pose.faceMotionSource
      : encodeRoleRef(pose.faceMotionSource)

  const borrowedBodyRef =
    typeof pose.bodyMotionSource === 'object' ? pose.bodyMotionSource : null
  const borrowedFaceRef =
    typeof pose.faceMotionSource === 'object' ? pose.faceMotionSource : null

  const sortedRoles = useMemo(
    () =>
      [...availableMotionRoles].sort(
        (a, b) => a.characterId - b.characterId || a.unit.localeCompare(b.unit),
      ),
    [availableMotionRoles],
  )

  const allGroups = useMemo(() => {
    if (!pose.physicsFrozen) return HUMANOID_BONE_GROUPS
    return [...HUMANOID_BONE_GROUPS, ...physicsBoneGroups]
  }, [pose.physicsFrozen, physicsBoneGroups])

  const renderMotionCacheBtn = (ref: MotionSourceRef) => {
    if (!localApiAvailable) return null
    if (activeRole && ref.characterId === activeRole.characterId && ref.unit === activeRole.unit) {
      return null
    }
    const cached = isMotionRoleCached(ref)
    const progress = motionCacheProgress(ref)
    return (
      <button
        type="button"
        className="mini-action-btn"
        data-cached={cached ? 'true' : undefined}
        disabled={cached || progress != null}
        onClick={() => onCacheMotionRole(ref)}
        title="仅下载该角色的 4 段轻量动作曲线（约 100~300 KB，不含 3D 素体模型）"
      >
        {progress != null ? (
          <>
            <Loader2 size={12} className="spin-icon" />
            {Math.round(progress * 100)}%
          </>
        ) : cached ? (
          <>
            <Check size={12} />
            已缓存动作包
          </>
        ) : (
          <>
            <Download size={12} />
            缓存动作包
          </>
        )}
      </button>
    )
  }

  return (
    <div className="studio-tab-content">
      {/* Section 1: Cross-character Motion Source */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>跨角色动作混搭</h4>
        </div>

        <div className="studio-field-row">
          <label className="studio-field-label" htmlFor="studio-body-motion-select">
            身体动作
          </label>
          <div className="studio-field-inline">
            <select
              id="studio-body-motion-select"
              className="studio-select"
              value={bodySourceValue}
              onChange={(e) => {
                const val = e.target.value
                const next: BodyMotionSource = val === 'self' ? 'self' : (decodeRoleRef(val) ?? 'self')
                onPoseChange({ ...pose, bodyMotionSource: next })
              }}
            >
              <option value="self">跟随当前角色默认</option>
              {sortedRoles.map((r) => (
                <option key={encodeRoleRef(r)} value={encodeRoleRef(r)}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
            {borrowedBodyRef && renderMotionCacheBtn(borrowedBodyRef)}
          </div>
        </div>

        <div className="studio-field-row">
          <label className="studio-field-label" htmlFor="studio-face-motion-select">
            表情动作
          </label>
          <div className="studio-field-inline">
            <select
              id="studio-face-motion-select"
              className="studio-select"
              value={faceSourceValue}
              onChange={(e) => {
                const val = e.target.value
                const next: FaceMotionSource =
                  val === 'self' || val === 'follow-body'
                    ? val
                    : (decodeRoleRef(val) ?? 'self')
                onPoseChange({ ...pose, faceMotionSource: next })
              }}
            >
              <option value="self">跟随当前角色默认</option>
              <option value="follow-body">同步跟随身体动作源</option>
              {sortedRoles.map((r) => (
                <option key={encodeRoleRef(r)} value={encodeRoleRef(r)}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
            {borrowedFaceRef && renderMotionCacheBtn(borrowedFaceRef)}
          </div>
        </div>
      </section>

      {/* Section 2: Mirror & Symmetry */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <FlipHorizontal2 size={14} />
            左右镜像与对称
          </h4>
        </div>
        <div className="studio-btn-row">
          <button
            type="button"
            className="studio-chip-btn"
            onClick={() =>
              onPoseDiscreteChange({
                ...pose,
                boneOverrides: copySidePose(pose.boneOverrides, 'left-to-right'),
              })
            }
          >
            左 → 右复制
          </button>
          <button
            type="button"
            className="studio-chip-btn"
            onClick={() =>
              onPoseDiscreteChange({
                ...pose,
                boneOverrides: copySidePose(pose.boneOverrides, 'right-to-left'),
              })
            }
          >
            右 → 左复制
          </button>
          <button
            type="button"
            className="studio-chip-btn"
            onClick={() =>
              onPoseDiscreteChange({
                ...pose,
                boneOverrides: flipPose(pose.boneOverrides),
              })
            }
          >
            左右互换
          </button>
        </div>
      </section>

      {/* Section 3: Hand Gesture Presets */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Hand size={14} />
            双手快捷手势
          </h4>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() =>
              onPoseDiscreteChange({
                ...pose,
                boneOverrides: clearHandOverrides(pose.boneOverrides, handTarget),
              })
            }
          >
            <RotateCcw size={12} />
            重置指骨
          </button>
        </div>

        <div className="studio-segmented" role="group" aria-label="手势作用目标">
          {(
            [
              { id: 'left', label: '左手' },
              { id: 'both', label: '双手' },
              { id: 'right', label: '右手' },
            ] as const
          ).map((h) => (
            <button
              key={h.id}
              type="button"
              className="studio-seg-btn"
              data-active={handTarget === h.id ? 'true' : undefined}
              onClick={() => setHandTarget(h.id)}
            >
              {h.label}
            </button>
          ))}
        </div>

        <div className="studio-preset-grid">
          {HAND_GESTURE_PRESETS.map((g) => (
            <button
              key={g.id}
              type="button"
              className="studio-chip-btn"
              onClick={() =>
                onPoseDiscreteChange({
                  ...pose,
                  boneOverrides: applyHandGesture(
                    pose.boneOverrides,
                    handTarget,
                    g.id,
                    getBoneRestQuaternion,
                  ),
                })
              }
            >
              {g.name}
            </button>
          ))}
        </div>
      </section>

      {/* Section 4: SpringBone Wind & Freeze Physics */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Wind size={14} />
            物理风力与定格精调
          </h4>
          <button
            type="button"
            className="mini-action-btn"
            data-active={pose.physicsFrozen ? 'true' : undefined}
            onClick={onToggleFreezePhysics}
          >
            {pose.physicsFrozen ? <Lock size={12} /> : <Unlock size={12} />}
            {pose.physicsFrozen ? '已定格物理' : '定格物理'}
          </button>
        </div>

        {pose.physicsFrozen ? (
          <p className="studio-info-note">
            当前已定格发丝与裙摆瞬间姿态，可在下方骨骼树展开 <code>EX_*</code> 物理骨进行手动旋转精调。关闭定格将恢复实时物理。
          </p>
        ) : (
          <>
            <label className="studio-slider-row">
              <div className="studio-slider-label">
                <span>风力强度</span>
                <span>{Math.round(pose.wind.strength * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={pose.wind.strength}
                onChange={(e) =>
                  onPoseChange({
                    ...pose,
                    wind: { ...pose.wind, strength: Number(e.target.value) },
                  })
                }
              />
            </label>

            <label className="studio-slider-row">
              <div className="studio-slider-label">
                <span>风向水平角</span>
                <span>{Math.round(pose.wind.angleDeg)}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                step={1}
                value={pose.wind.angleDeg}
                onChange={(e) =>
                  onPoseChange({
                    ...pose,
                    wind: { ...pose.wind, angleDeg: Number(e.target.value) },
                  })
                }
              />
            </label>

            <label className="studio-checkbox-row">
              <input
                type="checkbox"
                checked={pose.wind.gust}
                onChange={(e) =>
                  onPoseChange({
                    ...pose,
                    wind: { ...pose.wind, gust: e.target.checked },
                  })
                }
              />
              <span>微风律动（自然周期阵风波动）</span>
            </label>
          </>
        )}
      </section>

      {/* Section 5: Humanoid & EX_* Bone Tree */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>骨骼树（已调 {boneOverrideCount}）</h4>
          {boneOverrideCount > 0 && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => onPoseDiscreteChange({ ...pose, boneOverrides: {} })}
            >
              <RotateCcw size={12} />
              清空骨骼
            </button>
          )}
        </div>

        {selectedBoneName === 'Hip' && (
          <div className="studio-segmented" role="group" aria-label="Hip Gizmo 模式">
            <button
              type="button"
              className="studio-seg-btn"
              data-active={gizmoMode === 'rotate' ? 'true' : undefined}
              onClick={() => onGizmoModeChange('rotate')}
            >
              <Rotate3d size={13} />
              局部旋转
            </button>
            <button
              type="button"
              className="studio-seg-btn"
              data-active={gizmoMode === 'translate' ? 'true' : undefined}
              onClick={() => onGizmoModeChange('translate')}
            >
              <Move size={13} />
              局部平移
            </button>
          </div>
        )}

        <div className="bone-tree">
          {allGroups.map((group) => {
            const isCollapsed = Boolean(collapsed[group.id] ?? group.defaultCollapsed)
            const presentBones = group.bones.filter(
              (b) => availableBones.size === 0 || availableBones.has(b.name),
            )
            if (presentBones.length === 0) return null
            const modifiedInGroup = presentBones.filter((b) => b.name in pose.boneOverrides).length

            return (
              <div key={group.id} className="bone-group">
                <button
                  type="button"
                  className="bone-group-header"
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [group.id]: !isCollapsed }))
                  }
                >
                  <span className="bone-group-title">
                    {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    {group.label}
                  </span>
                  {modifiedInGroup > 0 && (
                    <span className="bone-group-badge">{modifiedInGroup}</span>
                  )}
                </button>

                {!isCollapsed && (
                  <div className="bone-group-list">
                    {presentBones.map((bone) => {
                      const isSelected = selectedBoneName === bone.name
                      const isModified = bone.name in pose.boneOverrides
                      return (
                        <div
                          key={bone.name}
                          className="bone-row"
                          data-selected={isSelected ? 'true' : undefined}
                          data-modified={isModified ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="bone-select-btn"
                            onClick={() => onSelectBone(isSelected ? null : bone.name)}
                          >
                            <span className="bone-dot" />
                            <span>{bone.label}</span>
                          </button>
                          {isModified && (
                            <button
                              type="button"
                              className="tiny-reset-btn"
                              title={`复位 ${bone.label}`}
                              onClick={() => {
                                const next = { ...pose.boneOverrides }
                                delete next[bone.name]
                                onPoseDiscreteChange({ ...pose, boneOverrides: next })
                              }}
                            >
                              <RotateCcw size={11} />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
