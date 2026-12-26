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
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  StageAbortedError,
  StageController,
  type StageShowRequest,
} from '@/lib/stage/StageController'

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
}

export function StageViewport({
  request,
  requestKey,
  unitColor,
  characterTitle,
  costumeSubtitle,
  overrideTags,
  notice,
  screenshotBaseName,
  currentLookCached,
  currentLookProgress,
  canSaveCurrentLook,
  onSaveCurrentLook,
}: StageViewportProps) {
  const paneRef = useRef<HTMLElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<StageController | null>(null)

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

  const [playing, setPlaying] = useState(true)
  const [inRestPose, setInRestPose] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [outlines, setOutlines] = useState(true)
  const [transparentPng, setTransparentPng] = useState(true)
  const [capturing, setCapturing] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host || webglUnavailable) return
    let controller: StageController
    try {
      controller = new StageController(host, {
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      })
    } catch {
      queueMicrotask(() => setWebglUnavailable(true))
      return
    }
    stageRef.current = controller
    queueMicrotask(() => {
      setPlaying(controller.playing)
      setOutlines(controller.outlines)
      setReady(true)
    })
    return () => {
      stageRef.current = null
      controller.dispose()
    }
  }, [generation, webglUnavailable])

  useEffect(() => {
    stageRef.current?.setUnitColor(unitColor)
  }, [unitColor, ready, generation])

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
          setPlaying(stage.playing)
          setInRestPose(stage.motionPhase === 'rest')
        },
        (err: unknown) => {
          if (abort.signal.aborted || err instanceof StageAbortedError) return
          setProgress(null)
          setLoadError(err instanceof Error ? err.message : String(err))
        },
      )

    return () => abort.abort()
    // requestKey uniquely identifies all inputs of `request`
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
      setInRestPose(false)
    }
    setPlaying(stage.playing)
  }, [])

  const handleReplay = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.replay()
    setPlaying(true)
    setInRestPose(false)
  }, [])

  const handleRestPose = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (inRestPose) {
      stage.play()
      setPlaying(true)
      setInRestPose(false)
    } else {
      stage.restPose()
      setPlaying(false)
      setInRestPose(true)
    }
  }, [inRestPose])

  const handleToggleRotate = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.autoRotate = !stage.autoRotate
    setAutoRotate(stage.autoRotate)
  }, [])

  const handleToggleOutlines = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    const next = !outlines
    stage.setOutlines(next)
    setOutlines(next)
  }, [outlines])

  const handleScreenshot = useCallback(async () => {
    const stage = stageRef.current
    if (!stage || capturing) return
    setCapturing(true)
    try {
      const blob = await stage.captureScreenshot({ scale: 2, transparent: transparentPng })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const suffix = transparentPng ? '2x-透明' : '2x-舞台'
      a.download = `${screenshotBaseName || 'pjsk-3d'}-${suffix}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (err) {
      console.error('Screenshot failed:', err)
    } finally {
      setCapturing(false)
    }
  }, [capturing, transparentPng, screenshotBaseName])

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

  return (
    <section
      ref={paneRef}
      className="stage-pane"
      id="stage-viewport-section"
      aria-label="3D 角色试衣间舞台"
      style={{ '--unit-color': unitColor } as React.CSSProperties}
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
          onDoubleClick={() => stageRef.current?.viewBody()}
        />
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
                ? '当前整套穿搭（含手动发型/头饰覆盖）已完整保存到本地离线包'
                : '将当前角色基础包 + 当前服装 + 覆盖发型/头饰一键下载到本地离线包'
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
        <div className="stage-toolbar" id="stage-floating-toolbar" role="toolbar" aria-label="舞台控制栏">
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
            title={playing ? '暂停动作' : '播放动作'}
            aria-label={playing ? '暂停动作' : '播放动作'}
            onClick={togglePlay}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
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
            data-active={outlines ? 'true' : undefined}
            title={outlines ? '关闭卡通背面描边' : '开启卡通背面描边'}
            aria-label="描边开关"
            onClick={handleToggleOutlines}
          >
            <PencilLine size={17} />
          </button>

          <span className="tool-divider" />

          <button
            type="button"
            id="tool-screenshot-btn"
            className="tool-icon-btn"
            disabled={!shown || capturing}
            title="导出 2x 高清 PNG 截图"
            aria-label="2x 高清截图"
            onClick={handleScreenshot}
          >
            {capturing ? <Loader2 size={16} className="spin-icon" /> : <Camera size={17} />}
          </button>
          <button
            type="button"
            id="tool-transparent-toggle"
            className="tool-pill-toggle"
            data-active={transparentPng ? 'true' : undefined}
            title="开启后截图自动隐藏舞台底座与背景，输出纯透明底 PNG"
            onClick={() => setTransparentPng((v) => !v)}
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
      )}
    </section>
  )
}
