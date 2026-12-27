import {
  Camera,
  ChevronDown,
  ChevronUp,
  PersonStanding,
  Redo2,
  RotateCcw,
  Shirt,
  Smile,
  Sun,
  Undo2,
} from 'lucide-react'
import type { RoleRef } from '@/lib/resolver/AssetResolver'
import type { BlendShapeDescriptor } from '@/lib/studio/blendshapes'
import type { BoneTreeGroup, RestQuatLookup } from '@/lib/studio/skeleton'
import type {
  MotionSourceRef,
  StoredStudioPresetEntry,
  StudioPresetApplyOptions,
  StudioPresetDocument,
  StudioState,
  StudioTab,
} from '@/lib/studio/types'
import { CameraPresetTab } from './studio/CameraPresetTab'
import { EnvironmentTab } from './studio/EnvironmentTab'
import { ExpressionGazeTab } from './studio/ExpressionGazeTab'
import { MotionPoseTab } from './studio/MotionPoseTab'

export interface StudioPanelProps {
  studioTab: StudioTab
  onStudioTabChange: (tab: StudioTab) => void
  studioState: StudioState
  characterTitle: string
  costumeSubtitle: string
  characterIconUrl?: string | null
  unitColor?: string
  headerCollapsed?: boolean
  onToggleHeaderCollapsed?: () => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onResetCurrentTab: () => void
  onResetAll: () => void
  onJumpToWardrobe: () => void
  // Expression tab
  expressionDescriptors: BlendShapeDescriptor[]
  onExpressionChange: (next: StudioState['expression']) => void
  onExpressionDiscreteChange: (next: StudioState['expression']) => void
  onBeginDrag: () => void
  onEndDrag: () => void
  // Pose tab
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
  onPoseChange: (next: StudioState['pose']) => void
  onPoseDiscreteChange: (next: StudioState['pose']) => void
  onToggleFreezePhysics: () => void
  getBoneRestQuaternion?: RestQuatLookup
  // Environment tab
  onLightingChange: (next: StudioState['lighting']) => void
  onBackgroundChange: (next: StudioState['background']) => void
  // Camera & Presets tab
  savedPresets: StoredStudioPresetEntry[]
  capturing: boolean
  onCameraChange: (next: StudioState['camera']) => void
  onViewBody: () => void
  onViewHead: () => void
  onCaptureScreenshot: () => void
  onSavePreset: (name: string) => void
  onOverwritePreset: (id: string) => void
  onRenamePreset: (id: string, name: string) => void
  onDeletePreset: (id: string) => void
  onExportPresetJson: (preset: StudioPresetDocument) => void
  onApplyPreset: (preset: StudioPresetDocument, options: StudioPresetApplyOptions) => void
}

const STUDIO_TABS: Array<{ id: StudioTab; label: string; icon: typeof Smile }> = [
  { id: 'expression', label: '表情·视线', icon: Smile },
  { id: 'pose', label: '动作·姿势', icon: PersonStanding },
  { id: 'environment', label: '灯光·背景', icon: Sun },
  { id: 'camera', label: '镜头·方案', icon: Camera },
]

export function StudioPanel(props: StudioPanelProps) {
  const {
    studioTab,
    onStudioTabChange,
    studioState,
    characterTitle,
    costumeSubtitle,
    characterIconUrl,
    unitColor = '#33ccbb',
    headerCollapsed = false,
    onToggleHeaderCollapsed,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onResetCurrentTab,
    onResetAll,
    onJumpToWardrobe,
  } = props

  return (
    <div className="studio-panel" id="studio-console-panel">
      {headerCollapsed ? (
        <div className="studio-collapsed-bar">
          <div className="studio-collapsed-identity" title={`${characterTitle} · ${costumeSubtitle}`}>
            {characterIconUrl && (
              <img
                src={characterIconUrl}
                alt={characterTitle || '角色'}
                className="studio-collapsed-avatar"
                style={{ '--char-unit-color': unitColor } as React.CSSProperties}
              />
            )}
            <strong className="studio-collapsed-name">{characterTitle || '未选择角色'}</strong>
          </div>
          <div className="studio-collapsed-actions">
            <button
              type="button"
              className="studio-compact-icon-btn"
              onClick={onJumpToWardrobe}
              title="返回衣柜换装（保留全部摄影棚状态）"
              aria-label="返回衣柜换装"
            >
              <Shirt size={13} />
            </button>
            <span className="studio-compact-divider" aria-hidden="true" />
            <button
              type="button"
              className="studio-compact-icon-btn"
              disabled={!canUndo}
              onClick={onUndo}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="studio-compact-icon-btn"
              disabled={!canRedo}
              onClick={onRedo}
              title="重做 (Ctrl+Y)"
              aria-label="重做"
            >
              <Redo2 size={13} />
            </button>
            <button
              type="button"
              className="studio-compact-icon-btn"
              onClick={onResetCurrentTab}
              title="重置当前子页签参数"
              aria-label="重置当前子页签参数"
            >
              <RotateCcw size={13} />
            </button>
            {onToggleHeaderCollapsed && (
              <button
                type="button"
                className="studio-compact-icon-btn studio-compact-expand-btn"
                aria-expanded="false"
                aria-label="展开角色摘要与完整操作栏"
                title="展开角色摘要与完整操作栏"
                onClick={onToggleHeaderCollapsed}
              >
                <ChevronDown size={15} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="studio-header-expanded">
          {/* Compact character/look summary bar */}
          <div className="studio-look-summary">
            <div className="studio-look-text">
              <strong>{characterTitle || '未选择角色'}</strong>
              <span>{costumeSubtitle}</span>
            </div>
            <button
              type="button"
              className="mini-action-btn"
              onClick={onJumpToWardrobe}
              title="返回衣柜换装（保留全部摄影棚状态）"
            >
              <Shirt size={12} />
              去换装
            </button>
          </div>

          {/* Persistent Undo/Redo/Reset action bar */}
          <div className="studio-action-bar">
            <div className="studio-action-group">
              <button
                type="button"
                className="mini-action-btn"
                disabled={!canUndo}
                onClick={onUndo}
                title="撤销 (Ctrl+Z)"
              >
                <Undo2 size={13} />
                撤销
              </button>
              <button
                type="button"
                className="mini-action-btn"
                disabled={!canRedo}
                onClick={onRedo}
                title="重做 (Ctrl+Y)"
              >
                <Redo2 size={13} />
                重做
              </button>
            </div>
            <div className="studio-action-group">
              <button
                type="button"
                className="mini-action-btn"
                onClick={onResetCurrentTab}
                title="重置当前子页签参数"
              >
                <RotateCcw size={12} />
                重置本页
              </button>
              <button
                type="button"
                className="danger-btn"
                onClick={onResetAll}
                title="一键复位所有摄影棚参数至默认"
              >
                全部复位
              </button>
            </div>
          </div>

          {onToggleHeaderCollapsed && (
            <div className="panel-collapse-divider studio-collapse-divider">
              <button
                type="button"
                className="panel-collapse-handle"
                aria-expanded="true"
                aria-label="收起上方信息栏"
                title="收起上方信息栏"
                onClick={onToggleHeaderCollapsed}
              >
                <ChevronUp size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Four sub-tabs */}
      <div className="studio-subtabs" role="tablist" aria-label="摄影棚功能分类">
        {STUDIO_TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={studioTab === t.id}
              className="studio-subtab-btn"
              data-active={studioTab === t.id ? 'true' : undefined}
              onClick={() => onStudioTabChange(t.id)}
            >
              <Icon size={13} />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Active tab body */}
      <div className="studio-panel-body">
        {studioTab === 'expression' && (
          <ExpressionGazeTab
            expression={studioState.expression}
            descriptors={props.expressionDescriptors}
            onChange={props.onExpressionChange}
            onDiscreteChange={props.onExpressionDiscreteChange}
            onBeginDrag={props.onBeginDrag}
            onEndDrag={props.onEndDrag}
          />
        )}

        {studioTab === 'pose' && (
          <MotionPoseTab
            pose={studioState.pose}
            activeRole={props.activeRole}
            availableMotionRoles={props.availableMotionRoles}
            physicsBoneGroups={props.physicsBoneGroups}
            availableBones={props.availableBones}
            selectedBoneName={props.selectedBoneName}
            gizmoMode={props.gizmoMode}
            localApiAvailable={props.localApiAvailable}
            isMotionRoleCached={props.isMotionRoleCached}
            motionCacheProgress={props.motionCacheProgress}
            onCacheMotionRole={props.onCacheMotionRole}
            onSelectBone={props.onSelectBone}
            onGizmoModeChange={props.onGizmoModeChange}
            onPoseChange={props.onPoseChange}
            onPoseDiscreteChange={props.onPoseDiscreteChange}
            onToggleFreezePhysics={props.onToggleFreezePhysics}
            getBoneRestQuaternion={props.getBoneRestQuaternion}
          />
        )}

        {studioTab === 'environment' && (
          <EnvironmentTab
            lighting={studioState.lighting}
            background={studioState.background}
            onLightingChange={props.onLightingChange}
            onBackgroundChange={props.onBackgroundChange}
          />
        )}

        {studioTab === 'camera' && (
          <CameraPresetTab
            camera={studioState.camera}
            savedPresets={props.savedPresets}
            capturing={props.capturing}
            onCameraChange={props.onCameraChange}
            onViewBody={props.onViewBody}
            onViewHead={props.onViewHead}
            onCaptureScreenshot={props.onCaptureScreenshot}
            onSavePreset={props.onSavePreset}
            onOverwritePreset={props.onOverwritePreset}
            onRenamePreset={props.onRenamePreset}
            onDeletePreset={props.onDeletePreset}
            onExportPresetJson={props.onExportPresetJson}
            onApplyPreset={props.onApplyPreset}
          />
        )}
      </div>
    </div>
  )
}
