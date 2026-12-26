import {
  Camera,
  Check,
  Download,
  FolderOpen,
  Grid,
  Save,
  ScanFace,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
  DEFAULT_PRESET_APPLY_OPTIONS,
  validateStudioPresetDocument,
  type AspectPreset,
  type StoredStudioPresetEntry,
  type StudioCameraState,
  type StudioPresetApplyOptions,
  type StudioPresetDocument,
} from '@/lib/studio/types'

export interface CameraPresetTabProps {
  camera: StudioCameraState
  savedPresets: StoredStudioPresetEntry[]
  capturing: boolean
  onCameraChange: (next: StudioCameraState) => void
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

const ASPECT_OPTIONS: Array<{ id: AspectPreset; label: string }> = [
  { id: 'free', label: '自由' },
  { id: '1:1', label: '1:1' },
  { id: '3:4', label: '3:4' },
  { id: '9:16', label: '9:16' },
  { id: '16:9', label: '16:9' },
]

export function CameraPresetTab({
  camera,
  savedPresets,
  capturing,
  onCameraChange,
  onViewBody,
  onViewHead,
  onCaptureScreenshot,
  onSavePreset,
  onOverwritePreset,
  onRenamePreset,
  onDeletePreset,
  onExportPresetJson,
  onApplyPreset,
}: CameraPresetTabProps) {
  const [presetName, setPresetName] = useState('')
  const [pendingApply, setPendingApply] = useState<StudioPresetDocument | null>(null)
  const [applyOptions, setApplyOptions] = useState<StudioPresetApplyOptions>(
    DEFAULT_PRESET_APPLY_OPTIONS,
  )
  const [importError, setImportError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleFileImport = async (file: File | undefined) => {
    if (!file) return
    setImportError(null)
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as unknown
      const validated = validateStudioPresetDocument(parsed)
      if (!validated.ok) {
        setImportError(validated.error)
        return
      }
      setPendingApply(validated.preset)
      setApplyOptions({ ...DEFAULT_PRESET_APPLY_OPTIONS, lookHint: false })
    } catch {
      setImportError('无法解析所选文件，请确认是有效的 .json 方案文件')
    }
  }

  return (
    <div className="studio-tab-content">
      {/* Section 1: Camera & Safe-Frame */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Camera size={14} />
            摄影镜头与取景构图
          </h4>
        </div>

        <label className="studio-slider-row">
          <div className="studio-slider-label">
            <span>焦距视角 (FOV)</span>
            <span>{Math.round(camera.fov)}°</span>
          </div>
          <input
            type="range"
            min={12}
            max={55}
            step={0.5}
            value={camera.fov}
            onChange={(e) => onCameraChange({ ...camera, fov: Number(e.target.value) })}
          />
        </label>

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={camera.dollyZoom}
            onChange={(e) => onCameraChange({ ...camera, dollyZoom: e.target.checked })}
          />
          <span>调整 FOV 时保持主体视觉大小（Dolly Zoom）</span>
        </label>

        <div className="studio-btn-row">
          <button type="button" className="studio-chip-btn" onClick={onViewBody}>
            <UserCheck size={13} />
            全身标准机位
          </button>
          <button type="button" className="studio-chip-btn" onClick={onViewHead}>
            <ScanFace size={13} />
            头部特写机位
          </button>
        </div>

        <div className="studio-field-row">
          <span className="studio-field-label">取景安全框画幅</span>
          <div className="studio-sub-pills">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="studio-pill-btn"
                data-active={camera.aspectPreset === opt.id ? 'true' : undefined}
                onClick={() => onCameraChange({ ...camera, aspectPreset: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={camera.showGrid}
            onChange={(e) => onCameraChange({ ...camera, showGrid: e.target.checked })}
          />
          <span>
            <Grid size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            显示九宫格三分线与中心十字
          </span>
        </label>
      </section>

      {/* Section 2: High-res Screenshot Export */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>按框高清截图导出</h4>
        </div>

        <div className="studio-segmented" role="group" aria-label="截图导出倍率">
          {([1, 2, 4] as const).map((scale) => (
            <button
              key={scale}
              type="button"
              className="studio-seg-btn"
              data-active={camera.screenshotScale === scale ? 'true' : undefined}
              onClick={() => onCameraChange({ ...camera, screenshotScale: scale })}
            >
              {scale}x {scale === 1 ? '标准' : scale === 2 ? '高清' : '超清'}
            </button>
          ))}
        </div>

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={camera.transparentPng}
            onChange={(e) => onCameraChange({ ...camera, transparentPng: e.target.checked })}
          />
          <span>透明底 PNG（自动隐藏背景、展台与脚底阴影）</span>
        </label>

        <button
          type="button"
          className="studio-primary-btn"
          disabled={capturing}
          onClick={onCaptureScreenshot}
        >
          <Camera size={15} />
          {capturing
            ? '正在渲染导出…'
            : `导出 ${camera.screenshotScale}x ${camera.aspectPreset === 'free' ? '当前视口' : camera.aspectPreset} PNG`}
        </button>
      </section>

      {/* Section 3: Studio Preset Library & JSON Import/Export */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <FolderOpen size={14} />
            摆拍方案库（JSON）
          </h4>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={12} />
            导入 JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleFileImport(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>

        {importError && <div className="studio-error-note">{importError}</div>}

        <div className="preset-save-row">
          <input
            type="text"
            className="studio-input"
            placeholder="输入方案名称（如：逆光仰拍微笑）…"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
          />
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => {
              onSavePreset(presetName.trim() || `方案 ${savedPresets.length + 1}`)
              setPresetName('')
            }}
          >
            <Save size={13} />
            保存
          </button>
        </div>

        {/* Selective Apply Panel */}
        {pendingApply && (
          <div className="selective-apply-card">
            <div className="selective-apply-title">
              应用方案：<strong>{pendingApply.name}</strong>
            </div>
            <label className="studio-checkbox-row">
              <input
                type="checkbox"
                checked={applyOptions.expression}
                onChange={(e) =>
                  setApplyOptions((o) => ({ ...o, expression: e.target.checked }))
                }
              />
              <span>表情与视线</span>
            </label>
            <label className="studio-checkbox-row">
              <input
                type="checkbox"
                checked={applyOptions.pose}
                onChange={(e) => setApplyOptions((o) => ({ ...o, pose: e.target.checked }))}
              />
              <span>骨骼姿势、时间轴与物理</span>
            </label>
            <label className="studio-checkbox-row">
              <input
                type="checkbox"
                checked={applyOptions.environment}
                onChange={(e) =>
                  setApplyOptions((o) => ({ ...o, environment: e.target.checked }))
                }
              />
              <span>灯光与舞台背景</span>
            </label>
            <label className="studio-checkbox-row">
              <input
                type="checkbox"
                checked={applyOptions.camera}
                onChange={(e) => setApplyOptions((o) => ({ ...o, camera: e.target.checked }))}
              />
              <span>镜头机位与画幅</span>
            </label>
            {pendingApply.lookHint && (
              <label className="studio-checkbox-row">
                <input
                  type="checkbox"
                  checked={applyOptions.lookHint}
                  onChange={(e) =>
                    setApplyOptions((o) => ({ ...o, lookHint: e.target.checked }))
                  }
                />
                <span>同步切换至方案记录的角色与穿搭</span>
              </label>
            )}
            <div className="studio-btn-row">
              <button
                type="button"
                className="studio-primary-btn"
                onClick={() => {
                  onApplyPreset(pendingApply, applyOptions)
                  setPendingApply(null)
                }}
              >
                <Check size={14} />
                确认还原
              </button>
              <button
                type="button"
                className="studio-chip-btn"
                onClick={() => setPendingApply(null)}
              >
                取消
              </button>
            </div>
          </div>
        )}

        <div className="preset-list">
          {savedPresets.length === 0 ? (
            <div className="studio-empty-hint">
              暂无本地收藏方案。点击上方「保存」可收藏至浏览器本地，或导出 .studio.json 备份分享。
            </div>
          ) : (
            savedPresets.map((entry) => (
              <div key={entry.id} className="preset-item-row">
                {editingId === entry.id ? (
                  <div className="preset-rename-row">
                    <input
                      type="text"
                      className="studio-input"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                    />
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() => {
                        if (editingName.trim()) onRenamePreset(entry.id, editingName.trim())
                        setEditingId(null)
                      }}
                    >
                      保存
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="preset-item-info">
                      <span
                        className="preset-item-name"
                        title="双击重命名"
                        onDoubleClick={() => {
                          setEditingId(entry.id)
                          setEditingName(entry.preset.name)
                        }}
                      >
                        {entry.preset.name}
                      </span>
                      <span className="preset-item-date">
                        {new Date(entry.preset.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="preset-item-actions">
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => {
                          setPendingApply(entry.preset)
                          setApplyOptions({ ...DEFAULT_PRESET_APPLY_OPTIONS, lookHint: false })
                        }}
                      >
                        应用
                      </button>
                      <button
                        type="button"
                        className="tiny-reset-btn"
                        title="用当前状态覆盖此方案"
                        onClick={() => onOverwritePreset(entry.id)}
                      >
                        <Save size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-reset-btn"
                        title="导出为 .studio.json 文件"
                        onClick={() => onExportPresetJson(entry.preset)}
                      >
                        <Download size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-reset-btn danger"
                        title="删除方案"
                        onClick={() => onDeletePreset(entry.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
