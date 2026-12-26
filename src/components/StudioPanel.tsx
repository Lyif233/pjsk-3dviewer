import {
  Camera,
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
import type { BoneTreeGroup } from '@/lib/studio/skeleton'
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
