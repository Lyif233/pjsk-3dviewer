import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoleRef } from '@/lib/resolver/AssetResolver'
import type { MotionPhase } from '@/lib/stage/motion'
import type { StageController } from '@/lib/stage/StageController'
import {
  type BlendShapeDescriptor,
  EXPRESSION_PRESETS,
} from '@/lib/studio/blendshapes'
import {
  BODY_POSE_PRESETS,
  buildBodyPoseOverrides,
} from '@/lib/studio/bodyPosePresets'
import {
  ANATOMICAL_AXIS_GUIDE,
  applyHandGesture,
  bindRelativeEulerToQuat,
  copySidePose,
  flipPose,
  HAND_GESTURE_PRESETS,
  HUMANOID_BONE_WHITELIST,
  IDENTITY_QUAT,
  isEditableHumanoidBone,
  type QuatTuple,
  quatToBindRelativeEuler,
  type Vec3Tuple,
} from '@/lib/studio/skeleton'
import {
  type BodyMotionSource,
  type BoneOverride,
  createDefaultExpressionState,
  createDefaultPoseState,
  type FaceMotionSource,
  type GazeMode,
  type StudioState,
} from '@/lib/studio/types'
import { PoseTransitionController } from './poseTransition'

export type McpBridgeConnectionStatus = 'disabled' | 'connecting' | 'ready' | 'busy' | 'disconnected'

export interface McpToolContentItem {
  type: 'text' | 'image'
  text?: string
  data?: string
  mimeType?: string
}

export interface McpToolResultPayload {
  content: McpToolContentItem[]
  isError?: boolean
}

export interface UseMcpStageBridgeOptions {
  enabled: boolean
  stageRef: React.RefObject<StageController | null>
  studioStateRef: React.RefObject<StudioState>
  setStudioState: React.Dispatch<React.SetStateAction<StudioState>>
  recordHistory: (before: StudioState, after: StudioState) => void
  characterTitle: string
  unitName: string
  costumeSubtitle: string
  activeRole: RoleRef | null
  availableMotionRoles: RoleRef[]
  expressionDescriptors: BlendShapeDescriptor[]
  availableBones: ReadonlySet<string>
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function isMotionSourceRole(v: unknown): v is { characterId: number; unit: string } {
  return (
    Boolean(v) &&
    typeof v === 'object' &&
    typeof (v as { characterId?: unknown }).characterId === 'number' &&
    typeof (v as { unit?: unknown }).unit === 'string'
  )
}

export function useMcpStageBridge(options: UseMcpStageBridgeOptions): {
  status: McpBridgeConnectionStatus
  cancelTransition: () => void
} {
  const { enabled } = options
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  })

  const [rawStatus, setRawStatus] = useState<McpBridgeConnectionStatus>('connecting')
  const [transition] = useState(() => new PoseTransitionController())
  const busyTimerRef = useRef<number | null>(null)

  const cancelTransition = useCallback(() => {
    transition.cancel()
  }, [transition])

  const pulseBusy = useCallback(() => {
    setRawStatus('busy')
    if (busyTimerRef.current !== null) {
      window.clearTimeout(busyTimerRef.current)
    }
    busyTimerRef.current = window.setTimeout(() => {
      busyTimerRef.current = null
      setRawStatus((cur) => (cur === 'busy' ? 'ready' : cur))
    }, 1500)
  }, [])

  const executeTool = useCallback(
    async (tool: string, args: Record<string, unknown>): Promise<McpToolResultPayload> => {
      const opt = optionsRef.current
      const stage = opt.stageRef.current
      const current = opt.studioStateRef.current

      const restLookup = (boneName: string): QuatTuple | undefined => {
        return stage?.getBoneRestQuaternion(boneName) ?? undefined
      }

      const startSmoothTransition = (next: StudioState, durationMs: number) => {
        const boneNames = new Set<string>([
          ...Object.keys(current.pose.boneOverrides),
          ...Object.keys(next.pose.boneOverrides),
        ])
        const startBoneQuats: Record<string, QuatTuple> = {}
        const endBoneQuats: Record<string, QuatTuple> = {}
        for (const name of boneNames) {
          const live = stage?.getBoneCurrentQuaternion(name)
          const rest = stage?.getBoneRestQuaternion(name)
          if (live) startBoneQuats[name] = live
          if (rest) endBoneQuats[name] = rest
        }
        const defaultHipPosition = stage?.getHipRestPosition() ?? ([0, 0, 0] as Vec3Tuple)

        transition.start({
          from: current,
          to: next,
          durationMs,
          startBoneQuats,
          endBoneQuats,
          defaultHipPosition,
          onFrame: (frameState) => {
            opt.setStudioState(frameState)
          },
          onComplete: (baseline, finalState) => {
            opt.recordHistory(baseline, finalState)
          },
        })
      }

      switch (tool) {
        case 'get_stage_state': {
          const timeline = stage?.getTimelineInfo() ?? null
          const boneOverridesEuler: Record<
            string,
            { eulerDeg: Vec3Tuple; position?: Vec3Tuple }
          > = {}
          for (const [name, ov] of Object.entries(current.pose.boneOverrides)) {
            const rest = restLookup(name) ?? IDENTITY_QUAT
            boneOverridesEuler[name] = {
              eulerDeg: quatToBindRelativeEuler(rest, ov.quaternion),
              ...(ov.position ? { position: ov.position } : {}),
            }
          }

          const editableBones =
            opt.availableBones.size > 0
              ? Array.from(HUMANOID_BONE_WHITELIST).filter((b) => opt.availableBones.has(b))
              : Array.from(HUMANOID_BONE_WHITELIST)

          const payload = {
            stageReady: Boolean(stage?.hasActiveActor()),
            character: {
              title: opt.characterTitle || null,
              unit: opt.unitName || null,
              costume: opt.costumeSubtitle || null,
              role: opt.activeRole,
            },
            motion: {
              phase: timeline?.phase ?? current.pose.motionPhase,
              timeSec: Number((timeline?.time ?? current.pose.motionTime).toFixed(3)),
              durationSec: Number((timeline?.duration ?? 0).toFixed(3)),
              playing: timeline?.playing ?? current.pose.playing,
              playbackRate: current.pose.playbackRate,
              loopCurrentPhase: current.pose.loopCurrentPhase,
              bodyMotionSource: current.pose.bodyMotionSource,
              faceMotionSource: current.pose.faceMotionSource,
            },
            currentPose: {
              overriddenBoneCount: Object.keys(current.pose.boneOverrides).length,
              boneOverridesEuler,
            },
            currentExpression: {
              overrides: current.expression.overrides,
              gazeMode: current.expression.gazeMode,
              gazeYaw: current.expression.gazeYaw,
              gazePitch: current.expression.gazePitch,
              headFollowWeight: current.expression.headFollowWeight,
            },
            catalogs: {
              bodyPosePresets: BODY_POSE_PRESETS.map((p) => ({
                id: p.id,
                name: p.name,
                description: p.description,
              })),
              handGesturePresets: HAND_GESTURE_PRESETS.map((g) => ({
                id: g.id,
                name: g.name,
              })),
              expressionPresets: EXPRESSION_PRESETS.map((e) => ({
                id: e.id,
                name: e.name,
              })),
              expressionChannels: opt.expressionDescriptors.map((d) => ({
                channel: d.channel,
                label: d.label,
                group: d.group,
              })),
              editableHumanoidBones: editableBones,
              anatomicalAxisGuide: ANATOMICAL_AXIS_GUIDE,
              availableMotionRoles: opt.availableMotionRoles,
            },
          }

          return {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          }
        }

        case 'control_builtin_motion': {
          pulseBusy()
          transition.cancel()
          const nextPose = { ...current.pose }

          if (args.phase === 'intro' || args.phase === 'loop' || args.phase === 'rest') {
            nextPose.motionPhase = args.phase as MotionPhase
            if (args.phase === 'rest') {
              nextPose.playing = false
            }
          }
          if (typeof args.playing === 'boolean') {
            nextPose.playing = args.playing
          }
          if (typeof args.scrubTimeSec === 'number' && Number.isFinite(args.scrubTimeSec)) {
            nextPose.motionTime = Math.max(0, args.scrubTimeSec)
            nextPose.playing = false
          }
          if (typeof args.playbackRate === 'number' && Number.isFinite(args.playbackRate)) {
            nextPose.playbackRate = clamp(args.playbackRate, 0.25, 2)
          }
          if (typeof args.loopCurrentPhase === 'boolean') {
            nextPose.loopCurrentPhase = args.loopCurrentPhase
          }
          if (args.bodyMotionSource === 'self' || isMotionSourceRole(args.bodyMotionSource)) {
            nextPose.bodyMotionSource = args.bodyMotionSource as BodyMotionSource
          }
          if (
            args.faceMotionSource === 'self' ||
            args.faceMotionSource === 'follow-body' ||
            isMotionSourceRole(args.faceMotionSource)
          ) {
            nextPose.faceMotionSource = args.faceMotionSource as FaceMotionSource
          }

          const nextState: StudioState = { ...current, pose: nextPose }
          opt.setStudioState(nextState)
          opt.recordHistory(current, nextState)

          if (stage) {
            if (typeof args.scrubTimeSec === 'number' && Number.isFinite(args.scrubTimeSec)) {
              stage.scrubTo(nextPose.motionPhase, nextPose.motionTime)
            } else if (nextPose.motionPhase === 'rest') {
              stage.restPose()
            } else if (nextPose.playing) {
              stage.play()
            } else {
              stage.pause()
            }
          }

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: true,
                    motion: {
                      phase: nextPose.motionPhase,
                      timeSec: nextPose.motionTime,
                      playing: nextPose.playing,
                      playbackRate: nextPose.playbackRate,
                      loopCurrentPhase: nextPose.loopCurrentPhase,
                      bodyMotionSource: nextPose.bodyMotionSource,
                      faceMotionSource: nextPose.faceMotionSource,
                    },
                  },
                  null,
                  2,
                ),
              },
            ],
          }
        }

        case 'apply_character_pose': {
          pulseBusy()
          const baseMode =
            args.baseMode === 'freeze-current' || args.baseMode === 'overlay-playing'
              ? args.baseMode
              : 'rest'

          const nextPose = { ...current.pose }
          let nextOverrides: Record<string, BoneOverride> = { ...current.pose.boneOverrides }

          if (baseMode === 'rest') {
            nextPose.motionPhase = 'rest'
            nextPose.playing = false
          } else if (baseMode === 'freeze-current') {
            nextPose.playing = false
          }

          const warnings: string[] = []

          if (typeof args.bodyPresetId === 'string' && args.bodyPresetId.length > 0) {
            const presetOverrides = buildBodyPoseOverrides(
              args.bodyPresetId,
              restLookup,
              opt.availableBones,
            )
            if (!presetOverrides) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `未知的全身姿态宏 ID: "${args.bodyPresetId}"。可用值: ${BODY_POSE_PRESETS.map((p) => p.id).join(', ')}`,
                  },
                ],
              }
            }
            nextOverrides = presetOverrides
          }

          if (typeof args.leftHandGesture === 'string') {
            nextOverrides = applyHandGesture(nextOverrides, 'left', args.leftHandGesture, restLookup)
          }
          if (typeof args.rightHandGesture === 'string') {
            nextOverrides = applyHandGesture(
              nextOverrides,
              'right',
              args.rightHandGesture,
              restLookup,
            )
          }

          if (args.bones && typeof args.bones === 'object' && !Array.isArray(args.bones)) {
            const boneEntries = Object.entries(args.bones as Record<string, unknown>)
            for (const [boneName, rawSpec] of boneEntries) {
              if (!isEditableHumanoidBone(boneName)) {
                warnings.push(`Skipped non-humanoid bone "${boneName}"`)
                continue
              }
              if (!rawSpec || typeof rawSpec !== 'object') continue
              const spec = rawSpec as {
                x?: number
                y?: number
                z?: number
                mode?: 'replace' | 'add'
              }
              const restQuat = restLookup(boneName) ?? IDENTITY_QUAT
              const dx = typeof spec.x === 'number' && Number.isFinite(spec.x) ? spec.x : 0
              const dy = typeof spec.y === 'number' && Number.isFinite(spec.y) ? spec.y : 0
              const dz = typeof spec.z === 'number' && Number.isFinite(spec.z) ? spec.z : 0

              let finalEuler: Vec3Tuple
              if (spec.mode === 'add') {
                const curQuat =
                  nextOverrides[boneName]?.quaternion ??
                  stage?.getBoneCurrentQuaternion(boneName) ??
                  restQuat
                const curEuler = quatToBindRelativeEuler(restQuat, curQuat)
                finalEuler = [curEuler[0] + dx, curEuler[1] + dy, curEuler[2] + dz]
              } else {
                finalEuler = [dx, dy, dz]
              }

              const existingPos = nextOverrides[boneName]?.position
              nextOverrides[boneName] = {
                quaternion: bindRelativeEulerToQuat(restQuat, finalEuler),
                ...(existingPos ? { position: existingPos } : {}),
              }
            }
          }

          if (Array.isArray(args.hipOffset) && args.hipOffset.length === 3) {
            const [ox, oy, oz] = args.hipOffset.map((n) => (typeof n === 'number' && Number.isFinite(n) ? n : 0))
            const basePos = stage?.getHipRestPosition() ?? ([0, 0, 0] as Vec3Tuple)
            const hipRest = restLookup('Hip') ?? IDENTITY_QUAT
            const existingHip = nextOverrides.Hip
            nextOverrides.Hip = {
              quaternion: existingHip?.quaternion ?? [...hipRest],
              position: [basePos[0] + ox, basePos[1] + oy, basePos[2] + oz],
            }
          }

          if (args.mirror === 'left-to-right' || args.mirror === 'right-to-left') {
            nextOverrides = copySidePose(nextOverrides, args.mirror)
          } else if (args.mirror === 'flip') {
            nextOverrides = flipPose(nextOverrides)
          }

          nextPose.boneOverrides = nextOverrides

          // Optional synchronized expression & gaze update
          const nextExpression = {
            ...current.expression,
            overrides: { ...current.expression.overrides },
          }

          if (typeof args.expressionPresetId === 'string') {
            const preset = EXPRESSION_PRESETS.find((e) => e.id === args.expressionPresetId)
            if (!preset) {
              warnings.push(`Unknown expressionPresetId "${args.expressionPresetId}"`)
            } else {
              nextExpression.overrides = { ...preset.weights }
            }
          }

          if (
            args.expressionOverrides &&
            typeof args.expressionOverrides === 'object' &&
            !Array.isArray(args.expressionOverrides)
          ) {
            for (const [channel, weight] of Object.entries(
              args.expressionOverrides as Record<string, unknown>,
            )) {
              if (typeof weight === 'number' && Number.isFinite(weight)) {
                nextExpression.overrides[channel] = clamp(weight, 0, 1)
              }
            }
          }

          if (args.gaze && typeof args.gaze === 'object' && !Array.isArray(args.gaze)) {
            const g = args.gaze as {
              mode?: GazeMode
              yaw?: number
              pitch?: number
              headFollowWeight?: number
            }
            if (g.mode === 'off' || g.mode === 'camera' || g.mode === 'manual') {
              nextExpression.gazeMode = g.mode
            }
            if (typeof g.yaw === 'number' && Number.isFinite(g.yaw)) {
              nextExpression.gazeYaw = clamp(g.yaw, -45, 45)
            }
            if (typeof g.pitch === 'number' && Number.isFinite(g.pitch)) {
              nextExpression.gazePitch = clamp(g.pitch, -30, 30)
            }
            if (typeof g.headFollowWeight === 'number' && Number.isFinite(g.headFollowWeight)) {
              nextExpression.headFollowWeight = clamp(g.headFollowWeight, 0, 1)
            }
          }

          const nextState: StudioState = {
            ...current,
            pose: nextPose,
            expression: nextExpression,
          }

          const transitionMs =
            typeof args.transitionMs === 'number' && Number.isFinite(args.transitionMs)
              ? clamp(args.transitionMs, 0, 3000)
              : 350

          startSmoothTransition(nextState, transitionMs)

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: true,
                    baseMode,
                    bodyPresetId: args.bodyPresetId ?? null,
                    overriddenBones: Object.keys(nextOverrides).length,
                    transitionMs,
                    warnings,
                  },
                  null,
                  2,
                ),
              },
            ],
          }
        }

        case 'set_expression_and_gaze': {
          pulseBusy()
          const nextExpression = {
            ...current.expression,
            overrides: args.clearExistingOverrides ? {} : { ...current.expression.overrides },
          }

          if (typeof args.presetId === 'string') {
            const preset = EXPRESSION_PRESETS.find((e) => e.id === args.presetId)
            if (!preset) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `未知的表情预设 ID: "${args.presetId}"。可用值: ${EXPRESSION_PRESETS.map((e) => e.id).join(', ')}`,
                  },
                ],
              }
            }
            nextExpression.overrides = { ...preset.weights }
          }

          if (args.overrides && typeof args.overrides === 'object' && !Array.isArray(args.overrides)) {
            for (const [channel, val] of Object.entries(
              args.overrides as Record<string, unknown>,
            )) {
              if (val === null) {
                delete nextExpression.overrides[channel]
              } else if (typeof val === 'number' && Number.isFinite(val)) {
                nextExpression.overrides[channel] = clamp(val, 0, 1)
              }
            }
          }

          if (args.gazeMode === 'off' || args.gazeMode === 'camera' || args.gazeMode === 'manual') {
            nextExpression.gazeMode = args.gazeMode
          }
          if (typeof args.gazeYaw === 'number' && Number.isFinite(args.gazeYaw)) {
            nextExpression.gazeYaw = clamp(args.gazeYaw, -45, 45)
          }
          if (typeof args.gazePitch === 'number' && Number.isFinite(args.gazePitch)) {
            nextExpression.gazePitch = clamp(args.gazePitch, -30, 30)
          }
          if (typeof args.headFollowWeight === 'number' && Number.isFinite(args.headFollowWeight)) {
            nextExpression.headFollowWeight = clamp(args.headFollowWeight, 0, 1)
          }

          const nextState: StudioState = {
            ...current,
            expression: nextExpression,
          }

          const transitionMs =
            typeof args.transitionMs === 'number' && Number.isFinite(args.transitionMs)
              ? clamp(args.transitionMs, 0, 3000)
              : 250

          startSmoothTransition(nextState, transitionMs)

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: true,
                    activeChannels: Object.keys(nextExpression.overrides).length,
                    gazeMode: nextExpression.gazeMode,
                    gazeYaw: nextExpression.gazeYaw,
                    gazePitch: nextExpression.gazePitch,
                    headFollowWeight: nextExpression.headFollowWeight,
                    transitionMs,
                  },
                  null,
                  2,
                ),
              },
            ],
          }
        }

        case 'reset_character_pose': {
          pulseBusy()
          const scope = args.scope
          if (scope !== 'bones' && scope !== 'expression' && scope !== 'motion' && scope !== 'all') {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: 'scope 必须为 "bones" | "expression" | "motion" | "all" 之一。',
                },
              ],
            }
          }

          const nextState: StudioState = {
            ...current,
            pose: { ...current.pose },
            expression: { ...current.expression },
          }

          if (scope === 'bones' || scope === 'all') {
            nextState.pose.boneOverrides = {}
            nextState.pose.physicsFrozen = false
            nextState.pose.frozenSpringBaseline = {}
          }
          if (scope === 'expression' || scope === 'all') {
            nextState.expression = createDefaultExpressionState()
          }
          if (scope === 'motion' || scope === 'all') {
            const defPose = createDefaultPoseState()
            nextState.pose.motionPhase = defPose.motionPhase
            nextState.pose.motionTime = defPose.motionTime
            nextState.pose.playing = defPose.playing
            nextState.pose.playbackRate = defPose.playbackRate
            nextState.pose.loopCurrentPhase = defPose.loopCurrentPhase
            nextState.pose.bodyMotionSource = defPose.bodyMotionSource
            nextState.pose.faceMotionSource = defPose.faceMotionSource
          }

          const transitionMs =
            typeof args.transitionMs === 'number' && Number.isFinite(args.transitionMs)
              ? clamp(args.transitionMs, 0, 3000)
              : 300

          startSmoothTransition(nextState, scope === 'motion' ? 0 : transitionMs)

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ ok: true, scope, transitionMs }, null, 2),
              },
            ],
          }
        }

        case 'get_stage_screenshot': {
          if (!stage || !stage.hasActiveActor()) {
            return {
              isError: true,
              content: [{ type: 'text', text: '舞台角色尚未加载完成，暂时无法截取画面。' }],
            }
          }
          const scale = args.scale === 0.5 ? 0.5 : 1
          const transparent = args.transparent === true
          const blob = await stage.captureScreenshot({ scale, transparent })
          const base64 = await blobToBase64(blob)
          return {
            content: [
              {
                type: 'image',
                data: base64,
                mimeType: 'image/png',
              },
              {
                type: 'text',
                text: `Captured stage screenshot (${opt.characterTitle || 'Character'}, scale=${scale}, transparent=${transparent}, bytes=${blob.size}).`,
              },
            ],
          }
        }

        default:
          return {
            isError: true,
            content: [{ type: 'text', text: `Unknown tool: ${tool}` }],
          }
      }
    },
    [pulseBusy, transition],
  )

  useEffect(() => {
    if (!enabled) return

    let disposed = false
    let ws: WebSocket | null = null
    let reconnectTimer: number | null = null
    let retryDelay = 800

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${protocol}//${window.location.host}/api/mcp-ws`

    const notifyFocus = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'focus' }))
        } catch {
          // ignore
        }
      }
    }

    const connect = () => {
      if (disposed) return

      try {
        ws = new WebSocket(wsUrl)
      } catch {
        scheduleReconnect()
        return
      }

      ws.addEventListener('open', () => {
        if (disposed) return
        retryDelay = 800
        setRawStatus('ready')
        notifyFocus()
      })

      ws.addEventListener('message', (event) => {
        if (disposed) return
        let msg: Record<string, unknown>
        try {
          const parsed: unknown = JSON.parse(String(event.data))
          if (!parsed || typeof parsed !== 'object') return
          msg = parsed as Record<string, unknown>
        } catch {
          return
        }

        if (msg.type === 'rpc_call' && typeof msg.id === 'string' && typeof msg.tool === 'string') {
          const callId = msg.id
          const toolName = msg.tool
          const toolArgs =
            msg.args && typeof msg.args === 'object' && !Array.isArray(msg.args)
              ? (msg.args as Record<string, unknown>)
              : {}

          void executeTool(toolName, toolArgs)
            .then((result) => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'rpc_result', id: callId, result }))
              }
            })
            .catch((err) => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'rpc_result',
                    id: callId,
                    error: err instanceof Error ? err.message : String(err),
                  }),
                )
              }
            })
        }
      })

      ws.addEventListener('close', () => {
        if (disposed) return
        ws = null
        setRawStatus('disconnected')
        scheduleReconnect()
      })

      ws.addEventListener('error', () => {
        // close listener handles reconnect cleanly without spamming console
      })
    }

    const scheduleReconnect = () => {
      if (disposed) return
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        retryDelay = Math.min(8000, Math.round(retryDelay * 1.6))
        connect()
      }, retryDelay)
    }

    window.addEventListener('focus', notifyFocus)
    document.addEventListener('visibilitychange', notifyFocus)
    connect()

    return () => {
      disposed = true
      window.removeEventListener('focus', notifyFocus)
      document.removeEventListener('visibilitychange', notifyFocus)
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (busyTimerRef.current !== null) window.clearTimeout(busyTimerRef.current)
      transition.cancel()
      if (ws) {
        try {
          ws.close()
        } catch {
          // ignore
        }
      }
    }
  }, [enabled, executeTool, transition])

  return { status: enabled ? rawStatus : 'disabled', cancelTransition }
}
