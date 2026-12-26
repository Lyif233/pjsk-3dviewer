import {
  Camera,
  Check,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PencilLine,
  PersonStanding,
  Play,
  RotateCcw,
  RotateCw,
  ScanFace,
  UserCheck,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MotionPhase } from '@/lib/stage/motion'
import {
  computeSafeFrameRect,
  StageAbortedError,
  StageController,
  type ActorMetadataSnapshot,
  type ProjectedJoint,
  type StageShowRequest,
  type TimelineSnapshot,
} from '@/lib/stage/StageController'
import { MAJOR_OVERLAY_JOINTS } from '@/lib/studio/skeleton'
import type { BoneOverride, StudioBackgroundState, StudioState } from '@/lib/studio/types'
import { StageTimelineBar } from './StageTimelineBar'

function canCreateWebGLContext(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') ??
      canvas.getContext('webgl')) as WebGLRenderingContext | null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return gl !== null
  } catch {
    return false
  }
}

function backgroundStyleForStage(
  bg: StudioBackgroundState,
  unitColor: string,
): React.CSSProperties {
  const base: Record<string, string> = { '--unit-color': unitColor }
  if (bg.kind === 'solid') {
    base.background = bg.colorA
  } else if (bg.kind === 'linear-gradient') {
    base.background = `linear-gradient(${bg.angleDeg}deg, ${bg.colorA}, ${bg.colorB})`
  } else if (bg.kind === 'radial-gradient') {
    base.background = `radial-gradient(circle at 50% 45%, ${bg.colorA} 0%, ${bg.colorB} 100%)`
  }
  return base as React.CSSProperties
}

export interface StageViewportProps {
  request: StageShowRequest | null
  requestKey: string | null
  unitColor: string
  characterTitle: string
  costumeSubtitle: string
  overrideTags: string[]
  notice: string | null
  screenshotBaseName: string
  currentLookCached: boolean
  currentLookProgress: number | null
  canSaveCurrentLook: boolean
  onSaveCurrentLook: () => void
  // Phase 2 Studio props
  studioMode: boolean
  studioState: StudioState
  selectedBoneName: string | null
  gizmoMode: 'rotate' | 'translate'
  onStageControllerChange: (controller: StageController | null) => void
  capturing: boolean
  onCaptureScreenshot: () => void
  onSelectBone: (boneName: string | null) => void
  onGizmoModeChange: (mode: 'rotate' | 'translate') => void
  onActorReady: (meta: ActorMetadataSnapshot) => void
  onBoneTransformStart: (boneName: string) => void
  onBoneTransformChange: (boneName: string, override: BoneOverride) => void
  onBoneTransformEnd: (boneName: string) => void
  onToggleOutlines: () => void
  onToggleTransparentPng: () => void
  onPlaybackRateChange: (rate: number) => void
  onToggleLoopPhase: () => void
  onCameraFovReset: (fov: number) => void
}

const DEFAULT_TIMELINE: TimelineSnapshot = {
  phase: 'intro',
  time: 0,
  duration: 1,
  hasIntro: false,
  hasLoop: false,
  playing: true,
}

export function StageViewport({
  request,
  requestKey,
  unitColor,
  characterTitle,
  costumeSubtitle,
  overrideTags,
  notice,
  currentLookCached,
  currentLookProgress,
  canSaveCurrentLook,
  onSaveCurrentLook,
  studioMode,
  studioState,
  selectedBoneName,
  gizmoMode,
  onStageControllerChange,
  capturing,
  onCaptureScreenshot,
  onSelectBone,
  onGizmoModeChange,
  onActorReady,
  onBoneTransformStart,
  onBoneTransformChange,
  onBoneTransformEnd,
  onToggleOutlines,
  onToggleTransparentPng,
  onPlaybackRateChange,
  onToggleLoopPhase,
  onCameraFovReset,
}: StageViewportProps) {
  const paneRef = useRef<HTMLElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<StageController | null>(null)
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null)

  const [webglUnavailable, setWebglUnavailable] = useState(
    () => typeof document !== 'undefined' && !canCreateWebGLContext(),
  )
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [contextLost, setContextLost] = useState(false)
  const [generation, setGeneration] = useState(0)

  const [timeline, setTimeline] = useState<TimelineSnapshot>(DEFAULT_TIMELINE)
  const [autoRotate, setAutoRotate] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [showJoints, setShowJoints] = useState(true)
  const [showGizmo, setShowGizmo] = useState(true)
  const [projectedJoints, setProjectedJoints] = useState<ProjectedJoint[]>([])
  const [hostSize, setHostSize] = useState({ width: 0, height: 0 })

  // Keep latest callbacks in refs so StageController doesn't recreate on handler identity changes
  const callbacksRef = useRef({
    onActorReady,
    onBoneTransformStart,
    onBoneTransformChange,
    onBoneTransformEnd,
    onCameraFovReset,
    onStageControllerChange,
  })
  useEffect(() => {
    callbacksRef.current = {
      onActorReady,
      onBoneTransformStart,
      onBoneTransformChange,
      onBoneTransformEnd,
      onCameraFovReset,
      onStageControllerChange,
    }
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host || webglUnavailable) return
    let controller: StageController
    try {
      controller = new StageController(host, {
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
        onActorReady: (meta) => callbacksRef.current.onActorReady(meta),
        onBoneTransformStart: (name) => callbacksRef.current.onBoneTransformStart(name),
        onBoneTransformChange: (name, ov) => callbacksRef.current.onBoneTransformChange(name, ov),
        onBoneTransformEnd: (name) => callbacksRef.current.onBoneTransformEnd(name),
        onTimelineUpdate: (snap) => setTimeline(snap),
        onJointsProjected: (joints) => setProjectedJoints(joints),
        onCameraFovReset: (fov) => callbacksRef.current.onCameraFovReset(fov),
      })
    } catch {
      queueMicrotask(() => setWebglUnavailable(true))
      return
    }
    stageRef.current = controller
    callbacksRef.current.onStageControllerChange(controller)
    queueMicrotask(() => {
      setReady(true)
    })

    const ro = new ResizeObserver(() => {
      setHostSize({ width: host.clientWidth, height: host.clientHeight })
    })
    ro.observe(host)
    setHostSize({ width: host.clientWidth, height: host.clientHeight })

    return () => {
      ro.disconnect()
      stageRef.current = null
      callbacksRef.current.onStageControllerChange(null)
      controller.dispose()
    }
  }, [generation, webglUnavailable])

  useEffect(() => {
    stageRef.current?.setUnitColor(unitColor)
  }, [unitColor, ready, generation])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.setStudioState(studioState)
    stage.setCameraFov(studioState.camera.fov, studioState.camera.dollyZoom)
  }, [studioState, ready, generation])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.selectBone(selectedBoneName)
    stage.setGizmoMode(gizmoMode)
    stage.setGizmoVisible(studioMode && showGizmo)
  }, [selectedBoneName, gizmoMode, studioMode, showGizmo, ready, generation])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const active = studioMode && showJoints
    stage.setJointOverlayNames(active ? [...MAJOR_OVERLAY_JOINTS] : [])
  }, [studioMode, showJoints, ready, generation])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !request || !requestKey) return
    const abort = new AbortController()

    stage
      .show(request, {
        signal: abort.signal,
        onProgress: (done, total) => {
          if (abort.signal.aborted) return
          setLoadError(null)
          setProgress(total > 0 ? done / total : 1)
        },
      })
      .then(
        () => {
          if (abort.signal.aborted) return
          setProgress(null)
          setShown(true)
        },
        (err: unknown) => {
          if (abort.signal.aborted || err instanceof StageAbortedError) return
          setProgress(null)
          setLoadError(err instanceof Error ? err.message : String(err))
        },
      )

    return () => abort.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, ready, retryCount, generation])

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === paneRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const togglePlay = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (stage.playing) {
      stage.pause()
    } else {
      stage.play()
    }
  }, [])

  const handleReplay = useCallback(() => {
    stageRef.current?.replay()
  }, [])

  const handleRestPose = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (timeline.phase === 'rest') {
      stage.play()
    } else {
      stage.restPose()
    }
  }, [timeline.phase])

  const handleToggleRotate = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.autoRotate = !stage.autoRotate
    setAutoRotate(stage.autoRotate)
  }, [])

  const handleSelectPhase = useCallback((phase: MotionPhase) => {
    stageRef.current?.scrubTo(phase, 0)
  }, [])

  const handleScrub = useCallback(
    (time: number) => {
      const targetPhase = timeline.phase === 'rest' ? 'loop' : timeline.phase
      stageRef.current?.scrubTo(targetPhase, time)
    },
    [timeline.phase],
  )

  const handleStepFrames = useCallback((delta: number) => {
    stageRef.current?.stepFrames(delta)
  }, [])

  const handleToggleFullscreen = useCallback(async () => {
    const pane = paneRef.current
    if (!pane) return
    try {
      if (document.fullscreenElement === pane) {
        await document.exitFullscreen()
      } else {
        await pane.requestFullscreen()
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  }, [])

  const safeFrame = useMemo(() => {
    if (
      hostSize.width <= 0 ||
      hostSize.height <= 0 ||
      (studioState.camera.aspectPreset === 'free' && !studioState.camera.showGrid)
    ) {
      return null
    }
    return computeSafeFrameRect(hostSize.width, hostSize.height, studioState.camera.aspectPreset)
  }, [hostSize.width, hostSize.height, studioState.camera.aspectPreset, studioState.camera.showGrid])

  const stageStyle = useMemo(
    () => backgroundStyleForStage(studioState.background, unitColor),
    [studioState.background, unitColor],
  )

  const inRestPose = timeline.phase === 'rest'

  return (
    <section
      ref={paneRef}
      className="stage-pane"
      id="stage-viewport-section"
      aria-label="3D 角色试衣间舞台"
      style={stageStyle}
    >
      {progress != null && (
        <div className="stage-progress-track" aria-hidden="true">
          <div
            className="stage-progress-bar"
            style={{ width: `${Math.max(8, Math.round(progress * 100))}%` }}
          />
        </div>
      )}

      {webglUnavailable ? (
        <div className="stage-center-status">
          <div>
            <strong>当前浏览器环境未启用 WebGL 硬件渲染</strong>
            <p>请在支持 WebGL2 / WebGL 的浏览器中打开以查看 3D 角色舞台。</p>
          </div>
        </div>
      ) : (
        <div
          ref={hostRef}
          id="stage-canvas-host"
          className="stage-canvas-host"
          tabIndex={0}
          onPointerDown={(e) => {
            pointerDownPosRef.current = { x: e.clientX, y: e.clientY }
          }}
          onClick={(e) => {
            if (!studioMode || !selectedBoneName || !pointerDownPosRef.current) return
            const dx = e.clientX - pointerDownPosRef.current.x
            const dy = e.clientY - pointerDownPosRef.current.y
            if (Math.hypot(dx, dy) < 4) {
              onSelectBone(null)
            }
          }}
          onDoubleClick={() => stageRef.current?.viewBody()}
        />
      )}

      {/* 3D Joint Overlay (Studio Mode only, never rendered into screenshots) */}
      {studioMode && showJoints && shown && !webglUnavailable && (
        <div className="stage-joint-overlay" aria-label="3D 骨骼关节交互点">
          {projectedJoints.map((j) => {
            if (!j.visible) return null
            const isSelected = selectedBoneName === j.name
            const isModified = j.name in studioState.pose.boneOverrides
            return (
              <button
                key={j.name}
                type="button"
                className="joint-dot-btn"
                data-selected={isSelected ? 'true' : undefined}
                data-modified={isModified ? 'true' : undefined}
                style={{ left: `${j.x}px`, top: `${j.y}px` }}
                title={`选中骨骼：${j.name}`}
                aria-label={`选中骨骼 ${j.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectBone(isSelected ? null : j.name)
                }}
              />
            )
          })}
        </div>
      )}

      {/* Safe-Frame & Rule-of-Thirds Overlay (UI only, excluded from screenshots) */}
      {safeFrame && !webglUnavailable && (
        <div className="stage-safeframe-overlay" aria-hidden="true">
          {studioState.camera.aspectPreset !== 'free' && (
            <>
              <div
                className="safeframe-mask"
                style={{ left: 0, top: 0, width: '100%', height: `${safeFrame.y}px` }}
              />
              <div
                className="safeframe-mask"
                style={{
                  left: 0,
                  top: `${safeFrame.y + safeFrame.height}px`,
                  width: '100%',
                  bottom: 0,
                }}
              />
              <div
                className="safeframe-mask"
                style={{
                  left: 0,
                  top: `${safeFrame.y}px`,
                  width: `${safeFrame.x}px`,
                  height: `${safeFrame.height}px`,
                }}
              />
              <div
                className="safeframe-mask"
                style={{
                  left: `${safeFrame.x + safeFrame.width}px`,
                  top: `${safeFrame.y}px`,
                  right: 0,
                  height: `${safeFrame.height}px`,
                }}
              />
            </>
          )}
          <div
            className="safeframe-box"
            style={{
              left: `${safeFrame.x}px`,
              top: `${safeFrame.y}px`,
              width: `${safeFrame.width}px`,
              height: `${safeFrame.height}px`,
            }}
          >
            {studioState.camera.showGrid && (
              <>
                <span className="grid-line-v" style={{ left: '33.333%' }} />
                <span className="grid-line-v" style={{ left: '66.666%' }} />
                <span className="grid-line-h" style={{ top: '33.333%' }} />
                <span className="grid-line-h" style={{ top: '66.666%' }} />
                <span className="grid-center-cross" />
              </>
            )}
          </div>
        </div>
      )}

      {!shown && !webglUnavailable && !loadError && (
        <div className="stage-center-status">
          <span>正在装配 3D 角色与试衣间动作…</span>
        </div>
      )}

      {characterTitle && (
        <div className="stage-top-left" id="stage-caption-card">
          <p className="stage-caption-title">{characterTitle}</p>
          {costumeSubtitle && <p className="stage-caption-sub">{costumeSubtitle}</p>}
          {overrideTags.length > 0 && (
            <div className="stage-override-tags">
              {overrideTags.map((tag) => (
                <span key={tag} className="stage-override-pill">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {canSaveCurrentLook && (
        <div className="stage-top-right">
          <button
            type="button"
            id="cache-current-look-btn"
            className="stage-cache-btn"
            data-cached={currentLookCached ? 'true' : undefined}
            disabled={currentLookCached || currentLookProgress != null}
            onClick={onSaveCurrentLook}
            title={
              currentLookCached
                ? '当前整套穿搭（含手动发型/头饰与借用动作）已完整保存到本地离线包'
                : '将当前角色基础包 + 当前服装 + 覆盖发型/头饰及借用动作一键下载到本地离线包'
            }
          >
            {currentLookProgress != null ? (
              <>
                <Loader2 size={15} className="spin-icon" />
                缓存中 {Math.round(currentLookProgress * 100)}%
              </>
            ) : currentLookCached ? (
              <>
                <Check size={15} />
                当前穿搭已缓存
              </>
            ) : (
              <>
                <Download size={15} />
                缓存当前穿搭
              </>
            )}
          </button>
        </div>
      )}

      <div className="stage-banner-stack">
        {notice && (
          <div className="stage-notice-banner" role="status">
            <span>{notice}</span>
          </div>
        )}
        {contextLost && (
          <div className="stage-notice-banner" data-tone="error" role="alert">
            <span>WebGL 渲染上下文已丢失</span>
            <button
              type="button"
              className="override-reset-btn"
              onClick={() => {
                setContextLost(false)
                setShown(false)
                setGeneration((g) => g + 1)
              }}
            >
              重新初始化舞台
            </button>
          </div>
        )}
        {loadError && !contextLost && (
          <div className="stage-notice-banner" data-tone="error" role="alert">
            <span>模型加载失败：{loadError}</span>
            <button
              type="button"
              className="override-reset-btn"
              onClick={() => setRetryCount((c) => c + 1)}
            >
              重试
            </button>
          </div>
        )}
      </div>

      {!webglUnavailable && (
        <div className="stage-bottom-dock">
          {studioMode && shown && (
            <StageTimelineBar
              timeline={timeline}
              playbackRate={studioState.pose.playbackRate}
              loopCurrentPhase={studioState.pose.loopCurrentPhase}
              showJoints={showJoints}
              showGizmo={showGizmo}
              selectedBoneName={selectedBoneName}
              gizmoMode={gizmoMode}
              onTogglePlay={togglePlay}
              onSelectPhase={handleSelectPhase}
              onScrub={handleScrub}
              onStepFrames={handleStepFrames}
              onPlaybackRateChange={onPlaybackRateChange}
              onToggleLoopPhase={onToggleLoopPhase}
              onToggleJoints={() => setShowJoints((v) => !v)}
              onToggleGizmo={() => setShowGizmo((v) => !v)}
              onGizmoModeChange={onGizmoModeChange}
            />
          )}

          <div
            className="stage-toolbar"
            id="stage-floating-toolbar"
            role="toolbar"
            aria-label="舞台控制栏"
          >
            <button
              type="button"
              id="tool-view-body"
              className="tool-icon-btn"
              title="全身视角 (双击画布)"
              aria-label="全身视角"
              onClick={() => stageRef.current?.viewBody()}
            >
              <UserCheck size={17} />
            </button>
            <button
              type="button"
              id="tool-view-head"
              className="tool-icon-btn"
              title="头部特写"
              aria-label="头部特写"
              onClick={() => stageRef.current?.viewHead()}
            >
              <ScanFace size={17} />
            </button>

            <span className="tool-divider" />

            <button
              type="button"
              id="tool-play-pause"
              className="tool-icon-btn"
              data-primary="true"
              title={timeline.playing ? '暂停动作 (Space)' : '播放动作 (Space)'}
              aria-label={timeline.playing ? '暂停动作' : '播放动作'}
              onClick={togglePlay}
            >
              {timeline.playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              type="button"
              id="tool-replay"
              className="tool-icon-btn"
              title="重播入场动作"
              aria-label="重播入场动作"
              onClick={handleReplay}
            >
              <RotateCcw size={17} />
            </button>
            <button
              type="button"
              id="tool-tpose"
              className="tool-icon-btn"
              data-active={inRestPose ? 'true' : undefined}
              title="切换 T-Pose 静止姿态"
              aria-label="T-Pose 静止姿态"
              onClick={handleRestPose}
            >
              <PersonStanding size={17} />
            </button>

            <span className="tool-divider" />

            <button
              type="button"
              id="tool-autorotate"
              className="tool-icon-btn"
              data-active={autoRotate ? 'true' : undefined}
              title="自动旋转转台"
              aria-label="自动旋转转台"
              onClick={handleToggleRotate}
            >
              <RotateCw size={17} />
            </button>
            <button
              type="button"
              id="tool-outlines"
              className="tool-icon-btn"
              data-active={studioState.lighting.outlinesVisible ? 'true' : undefined}
              title={studioState.lighting.outlinesVisible ? '关闭卡通背面描边' : '开启卡通背面描边'}
              aria-label="描边开关"
              onClick={onToggleOutlines}
            >
              <PencilLine size={17} />
            </button>

            <span className="tool-divider" />

            <button
              type="button"
              id="tool-screenshot-btn"
              className="tool-icon-btn"
              disabled={!shown || capturing}
              title={`导出 ${studioState.camera.screenshotScale}x 高清 PNG 截图`}
              aria-label="高清截图"
              onClick={onCaptureScreenshot}
            >
              {capturing ? <Loader2 size={16} className="spin-icon" /> : <Camera size={17} />}
            </button>
            <button
              type="button"
              id="tool-transparent-toggle"
              className="tool-pill-toggle"
              data-active={studioState.camera.transparentPng ? 'true' : undefined}
              title="开启后截图自动隐藏舞台底座与背景，输出纯透明底 PNG"
              onClick={onToggleTransparentPng}
            >
              透明底
            </button>

            <span className="tool-divider" />

            <button
              type="button"
              id="tool-fullscreen-btn"
              className="tool-icon-btn"
              title={isFullscreen ? '退出全屏' : '舞台全屏'}
              aria-label={isFullscreen ? '退出全屏' : '舞台全屏'}
              onClick={handleToggleFullscreen}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
