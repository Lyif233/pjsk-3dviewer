import { Palette, Sun } from 'lucide-react'
import { useRef } from 'react'
import type {
  BackgroundKind,
  LightSpace,
  StudioBackgroundState,
  StudioLightingState,
} from '@/lib/studio/types'

export interface EnvironmentTabProps {
  lighting: StudioLightingState
  background: StudioBackgroundState
  onLightingChange: (next: StudioLightingState) => void
  onBackgroundChange: (next: StudioBackgroundState) => void
}

const SOLID_SWATCHES = [
  { label: '纯白棚拍', hex: '#ffffff' },
  { label: '深灰摄影棚', hex: '#1e222a' },
  { label: '绿幕抠像', hex: '#00ff00' },
  { label: '蓝幕抠像', hex: '#0047bb' },
]

export function EnvironmentTab({
  lighting,
  background,
  onLightingChange,
  onBackgroundChange,
}: EnvironmentTabProps) {
  const padRef = useRef<HTMLDivElement | null>(null)
  const draggingRef = useRef(false)

  const updateLightPad = (clientX: number, clientY: number) => {
    const el = padRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
    const azimuthDeg = Math.round((nx * 360 - 180) * 10) / 10
    const elevationDeg = Math.round((85 - ny * 145) * 10) / 10
    onLightingChange({ ...lighting, azimuthDeg, elevationDeg })
  }

  return (
    <div className="studio-tab-content">
      {/* Section 1: Toon Lighting */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Sun size={14} />
            Toon 光源与描边
          </h4>
        </div>

        <div className="studio-segmented" role="group" aria-label="光源空间">
          {(
            [
              { id: 'view', label: '镜头空间 (View)' },
              { id: 'world', label: '世界空间 (World)' },
            ] as Array<{ id: LightSpace; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="studio-seg-btn"
              data-active={lighting.space === item.id ? 'true' : undefined}
              onClick={() => onLightingChange({ ...lighting, space: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="xy-pad-wrap">
          <div
            ref={padRef}
            className="xy-pad light-pad"
            role="slider"
            aria-label="球面光源方向盘"
            aria-valuetext={`方位 ${lighting.azimuthDeg}°, 仰角 ${lighting.elevationDeg}°`}
            tabIndex={0}
            onPointerDown={(e) => {
              draggingRef.current = true
              e.currentTarget.setPointerCapture(e.pointerId)
              updateLightPad(e.clientX, e.clientY)
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return
              updateLightPad(e.clientX, e.clientY)
            }}
            onPointerUp={(e) => {
              if (!draggingRef.current) return
              draggingRef.current = false
              e.currentTarget.releasePointerCapture(e.pointerId)
            }}
          >
            <span className="xy-axis-h" />
            <span className="xy-axis-v" />
            <span
              className="xy-dot light-dot"
              style={{
                left: `${((lighting.azimuthDeg + 180) / 360) * 100}%`,
                top: `${((85 - lighting.elevationDeg) / 145) * 100}%`,
              }}
            />
          </div>
          <div className="xy-pad-meta">
            <span>方位角 {Math.round(lighting.azimuthDeg)}°</span>
            <span>仰角 {Math.round(lighting.elevationDeg)}°</span>
          </div>
        </div>

        <div className="studio-color-grid">
          <label className="studio-color-field">
            <span>主光染色</span>
            <input
              type="color"
              value={lighting.lightColor}
              onChange={(e) => onLightingChange({ ...lighting, lightColor: e.target.value })}
            />
          </label>
          <label className="studio-color-field">
            <span>暗部补光色</span>
            <input
              type="color"
              value={lighting.ambientTint}
              onChange={(e) => onLightingChange({ ...lighting, ambientTint: e.target.value })}
            />
          </label>
        </div>

        <label className="studio-slider-row">
          <div className="studio-slider-label">
            <span>主光强度</span>
            <span>{Math.round(lighting.lightIntensity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={1.5}
            step={0.01}
            value={lighting.lightIntensity}
            onChange={(e) =>
              onLightingChange({ ...lighting, lightIntensity: Number(e.target.value) })
            }
          />
        </label>

        <label className="studio-slider-row">
          <div className="studio-slider-label">
            <span>暗部阴影对比</span>
            <span>{Math.round(lighting.shadowStrength * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.01}
            value={lighting.shadowStrength}
            onChange={(e) =>
              onLightingChange({ ...lighting, shadowStrength: Number(e.target.value) })
            }
          />
        </label>

        <label className="studio-slider-row">
          <div className="studio-slider-label">
            <span>边缘轮廓光 (Rim)</span>
            <span>{Math.round((lighting.rimIntensity / 0.6) * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.01}
            value={lighting.rimIntensity}
            onChange={(e) =>
              onLightingChange({ ...lighting, rimIntensity: Number(e.target.value) })
            }
          />
        </label>

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={lighting.outlinesVisible}
            onChange={(e) =>
              onLightingChange({ ...lighting, outlinesVisible: e.target.checked })
            }
          />
          <span>显示卡通背面描边</span>
        </label>

        {lighting.outlinesVisible && (
          <label className="studio-slider-row">
            <div className="studio-slider-label">
              <span>描边粗细</span>
              <span>{(lighting.outlineWidth * 1000).toFixed(2)} mm</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.004}
              step={0.0001}
              value={lighting.outlineWidth}
              onChange={(e) =>
                onLightingChange({ ...lighting, outlineWidth: Number(e.target.value) })
              }
            />
          </label>
        )}
      </section>

      {/* Section 2: Stage Background & Platform */}
      <section className="studio-section">
        <div className="studio-section-header">
          <h4>
            <Palette size={14} />
            舞台背景与底座
          </h4>
        </div>

        <div className="studio-preset-grid">
          {(
            [
              { id: 'unit-gradient', label: '团体渐变' },
              { id: 'solid', label: '自定义纯色' },
              { id: 'linear-gradient', label: '双色线性' },
              { id: 'radial-gradient', label: '双色径向' },
            ] as Array<{ id: BackgroundKind; label: string }>
          ).map((bg) => (
            <button
              key={bg.id}
              type="button"
              className="studio-chip-btn"
              data-active={background.kind === bg.id ? 'true' : undefined}
              onClick={() => onBackgroundChange({ ...background, kind: bg.id })}
            >
              {bg.label}
            </button>
          ))}
        </div>

        {background.kind === 'solid' && (
          <>
            <div className="studio-swatch-row">
              {SOLID_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  className="studio-swatch-btn"
                  title={s.label}
                  data-active={
                    background.colorA.toLowerCase() === s.hex.toLowerCase() ? 'true' : undefined
                  }
                  onClick={() => onBackgroundChange({ ...background, colorA: s.hex })}
                >
                  <span className="swatch-dot" style={{ backgroundColor: s.hex }} />
                  {s.label}
                </button>
              ))}
            </div>
            <label className="studio-color-field">
              <span>自定义背景色</span>
              <input
                type="color"
                value={background.colorA}
                onChange={(e) => onBackgroundChange({ ...background, colorA: e.target.value })}
              />
            </label>
          </>
        )}

        {(background.kind === 'linear-gradient' || background.kind === 'radial-gradient') && (
          <>
            <div className="studio-color-grid">
              <label className="studio-color-field">
                <span>起色 / 中心色</span>
                <input
                  type="color"
                  value={background.colorA}
                  onChange={(e) => onBackgroundChange({ ...background, colorA: e.target.value })}
                />
              </label>
              <label className="studio-color-field">
                <span>止色 / 外围色</span>
                <input
                  type="color"
                  value={background.colorB}
                  onChange={(e) => onBackgroundChange({ ...background, colorB: e.target.value })}
                />
              </label>
            </div>
            {background.kind === 'linear-gradient' && (
              <label className="studio-slider-row">
                <div className="studio-slider-label">
                  <span>渐变角度</span>
                  <span>{Math.round(background.angleDeg)}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={1}
                  value={background.angleDeg}
                  onChange={(e) =>
                    onBackgroundChange({ ...background, angleDeg: Number(e.target.value) })
                  }
                />
              </label>
            )}
          </>
        )}

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={background.showPlatform}
            onChange={(e) =>
              onBackgroundChange({ ...background, showPlatform: e.target.checked })
            }
          />
          <span>显示圆形舞台底座（关闭便于低机位仰拍）</span>
        </label>

        <label className="studio-checkbox-row">
          <input
            type="checkbox"
            checked={background.showFeetShadow}
            onChange={(e) =>
              onBackgroundChange({ ...background, showFeetShadow: e.target.checked })
            }
          />
          <span>显示脚底接触阴影</span>
        </label>
      </section>
    </div>
  )
}
