import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Move,
  Pause,
  Play,
  Repeat,
  Rotate3d,
} from 'lucide-react'
import type { MotionPhase } from '@/lib/stage/motion'
import type { TimelineSnapshot } from '@/lib/stage/StageController'

const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const

export interface StageTimelineBarProps {
  timeline: TimelineSnapshot
  playbackRate: number
  loopCurrentPhase: boolean
  showJoints: boolean
  showGizmo: boolean
  selectedBoneName: string | null
  gizmoMode: 'rotate' | 'translate'
  onTogglePlay: () => void
  onSelectPhase: (phase: MotionPhase) => void
  onScrub: (time: number) => void
  onStepFrames: (delta: number) => void
  onPlaybackRateChange: (rate: number) => void
  onToggleLoopPhase: () => void
  onToggleJoints: () => void
  onToggleGizmo: () => void
  onGizmoModeChange: (mode: 'rotate' | 'translate') => void
}

function formatTimeSec(sec: number): string {
  const s = Math.max(0, sec)
  const mins = Math.floor(s / 60)
  const rem = s - mins * 60
  const whole = Math.floor(rem)
  const frames = Math.floor((rem - whole) * 60)
  return `${mins > 0 ? `${mins}:` : ''}${String(whole).padStart(2, '0')}.${String(frames).padStart(2, '0')}f`
}

export function StageTimelineBar({
  timeline,
  playbackRate,
  loopCurrentPhase,
  showJoints,
  showGizmo,
  selectedBoneName,
  gizmoMode,
  onTogglePlay,
  onSelectPhase,
  onScrub,
  onStepFrames,
  onPlaybackRateChange,
  onToggleLoopPhase,
  onToggleJoints,
  onToggleGizmo,
  onGizmoModeChange,
}: StageTimelineBarProps) {
  const duration = Math.max(0.01, timeline.duration)
  const isRest = timeline.phase === 'rest'

  return (
    <div className="stage-timeline-bar" id="stage-timeline-bar" aria-label="动作逐帧时间轴">
      <div className="timeline-row">
        <button
          type="button"
          className="timeline-icon-btn"
          data-primary="true"
          title={timeline.playing ? '暂停 (Space)' : '播放 (Space)'}
          aria-label={timeline.playing ? '暂停' : '播放'}
          onClick={onTogglePlay}
        >
          {timeline.playing ? <Pause size={14} /> : <Play size={14} />}
        </button>

        <div className="timeline-phase-group" role="group" aria-label="动作分段">
          <button
            type="button"
            className="timeline-chip"
            data-active={timeline.phase === 'intro' ? 'true' : undefined}
            disabled={!timeline.hasIntro}
            onClick={() => onSelectPhase('intro')}
          >
            入场
          </button>
          <button
            type="button"
            className="timeline-chip"
            data-active={timeline.phase === 'loop' ? 'true' : undefined}
            disabled={!timeline.hasLoop}
            onClick={() => onSelectPhase('loop')}
          >
            循环
          </button>
        </div>

        <button
          type="button"
          className="timeline-icon-btn"
          data-active={loopCurrentPhase ? 'true' : undefined}
          title="当前段循环锁（调试入场动作时不自动切至循环段）"
          aria-label="当前段循环锁"
          onClick={onToggleLoopPhase}
        >
          <Repeat size={13} />
        </button>

        <button
          type="button"
          className="timeline-icon-btn"
          title="后退 1 帧 (-1/60s)"
          aria-label="后退 1 帧"
          onClick={() => onStepFrames(-1)}
        >
          <ChevronLeft size={14} />
        </button>

        <input
          type="range"
          className="timeline-slider"
          aria-label="时间轴进度"
          min={0}
          max={duration}
          step={1 / 60}
          disabled={isRest}
          value={isRest ? 0 : Math.min(timeline.time, duration)}
          onChange={(e) => onScrub(Number(e.target.value))}
        />

        <button
          type="button"
          className="timeline-icon-btn"
          title="前进 1 帧 (+1/60s)"
          aria-label="前进 1 帧"
          onClick={() => onStepFrames(1)}
        >
          <ChevronRight size={14} />
        </button>

        <span className="timeline-readout" title="当前时间 / 总时长（60fps）">
          {isRest ? 'T-Pose' : `${formatTimeSec(timeline.time)} / ${formatTimeSec(timeline.duration)}`}
        </span>

        <select
          className="timeline-rate-select"
          aria-label="播放倍速"
          value={playbackRate}
          onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
        >
          {PLAYBACK_RATES.map((rate) => (
            <option key={rate} value={rate}>
              {rate}x
            </option>
          ))}
        </select>

        <span className="tool-divider" />

        <button
          type="button"
          className="timeline-chip"
          data-active={showJoints ? 'true' : undefined}
          title="显示/隐藏 3D 关节交互圆点"
          onClick={onToggleJoints}
        >
          <Crosshair size={12} />
          关节点
        </button>

        {selectedBoneName && (
          <button
            type="button"
            className="timeline-chip"
            data-active={showGizmo ? 'true' : undefined}
            title="显示/隐藏当前骨骼轴环 Gizmo"
            onClick={onToggleGizmo}
          >
            轴环
          </button>
        )}

        {selectedBoneName === 'Hip' && (
          <div className="timeline-phase-group" role="group" aria-label="Hip 变换模式">
            <button
              type="button"
              className="timeline-chip"
              data-active={gizmoMode === 'rotate' ? 'true' : undefined}
              title="旋转 Hip"
              onClick={() => onGizmoModeChange('rotate')}
            >
              <Rotate3d size={12} />
              旋转
            </button>
            <button
              type="button"
              className="timeline-chip"
              data-active={gizmoMode === 'translate' ? 'true' : undefined}
              title="平移 Hip（坐姿/悬空/前后站位）"
              onClick={() => onGizmoModeChange('translate')}
            >
              <Move size={12} />
              平移
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
