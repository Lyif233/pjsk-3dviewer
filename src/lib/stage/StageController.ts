import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'
import {
  collectExpressionDescriptors,
  type BlendShapeDescriptor,
} from '@/lib/studio/blendshapes'
import {
  collectPhysicsBoneGroups,
  isPhysicsBoneName,
  type BoneTreeGroup,
} from '@/lib/studio/skeleton'
import { StudioPoseController } from '@/lib/studio/StudioPoseController'
import {
  aspectRatioValue,
  createDefaultStudioState,
  DEFAULT_CAMERA_FOV,
  sphericalToLightDirection,
  type AspectPreset,
  type BoneOverride,
  type StudioBackgroundState,
  type StudioState,
} from '@/lib/studio/types'
import type {
  Costume3dFile,
  Costume3dOptionalTransformDocument,
  Costume3dPartModel,
} from '@/types/costume3d'
import {
  applyOptionalTransform,
  attachFace,
  disposeObjectGroup,
  faceIdFromAsset,
  loadPart,
  type LoadedPart,
} from './assembly'
import { CharacterActor } from './CharacterActor'
import {
  addOutlines,
  dressPart,
  recolorDressedPart,
  updateToonLightingUniforms,
  type ColorTextures,
  type SkinColors,
} from './materials'
import { bindClip, clipOf, rigOf, type ClipPair, type MotionPhase, type ParsedClip } from './motion'
import { Costume3dPhysics, pinned, resolverFor, type PhysicsSource } from './physics'

const STAGE_RADIUS = 0.5
const STAGE_HEIGHT = 0.04
const BODY_VIEW = {
  target: new THREE.Vector3(0, 0.5, 0),
  from: new THREE.Vector3(0.32, 0.36, 1).normalize(),
  distance: 3.1,
}
const TEXTURE_CACHE_LIMIT = 160
const CLIP_NAMES = ['motion', 'face', 'motion_loop', 'face_loop'] as const

export interface SafeFrameRect {
  x: number
  y: number
  width: number
  height: number
}

export function computeSafeFrameRect(
  viewportWidth: number,
  viewportHeight: number,
  preset: AspectPreset,
): SafeFrameRect {
  const ratio = aspectRatioValue(preset)
  if (!ratio || viewportWidth <= 0 || viewportHeight <= 0) {
    return { x: 0, y: 0, width: viewportWidth, height: viewportHeight }
  }
  const viewRatio = viewportWidth / viewportHeight
  if (viewRatio > ratio) {
    const height = viewportHeight
    const width = Math.round(height * ratio)
    return { x: Math.round((viewportWidth - width) / 2), y: 0, width, height }
  }
  const width = viewportWidth
  const height = Math.round(width / ratio)
  return { x: 0, y: Math.round((viewportHeight - height) / 2), width, height }
}

export interface ProjectedJoint {
  name: string
  x: number
  y: number
  visible: boolean
}

export interface TimelineSnapshot {
  phase: MotionPhase
  time: number
  duration: number
  hasIntro: boolean
  hasLoop: boolean
  playing: boolean
}

export interface ActorMetadataSnapshot {
  expressions: BlendShapeDescriptor[]
  physicsBoneGroups: BoneTreeGroup[]
  availableBones: Set<string>
}

function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void,
  width: number,
  height = width,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) draw(ctx, canvas)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeRadialShadowTexture(stops: Array<[number, string]>, size = 256): THREE.CanvasTexture {
  return makeCanvasTexture((g) => {
    const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    for (const [at, color] of stops) gradient.addColorStop(at, color)
    g.fillStyle = gradient
    g.fillRect(0, 0, size, size)
  }, size)
}

function makePlatformTopTexture(size = 1024): THREE.CanvasTexture {
  const tex = makeCanvasTexture((g) => {
    const c = size / 2
    const fill = g.createRadialGradient(c, c * 0.92, 0, c, c, c)
    fill.addColorStop(0, '#ffffff')
    fill.addColorStop(0.7, '#f3f4f7')
    fill.addColorStop(1, '#e4e6eb')
    g.fillStyle = fill
    g.fillRect(0, 0, size, size)
    const ring = (r: number, width: number, color: string) => {
      g.beginPath()
      g.arc(c, c, r * c, 0, Math.PI * 2)
      g.lineWidth = width
      g.strokeStyle = color
      g.stroke()
    }
    for (const r of [0.28, 0.46, 0.64]) ring(r, 2, 'rgba(120, 128, 145, 0.10)')
    ring(0.82, 3, 'rgba(120, 128, 145, 0.16)')
    ring(0.955, 6, 'rgba(255, 255, 255, 0.95)')
    ring(0.985, 4, 'rgba(150, 156, 170, 0.35)')
  }, size)
  tex.anisotropy = 8
  return tex
}

function makePlatformSideTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(
    (g) => {
      const fill = g.createLinearGradient(0, 0, 0, 64)
      fill.addColorStop(0, '#f7f8fa')
      fill.addColorStop(0.15, '#d9dce3')
      fill.addColorStop(1, '#a9aeb9')
      g.fillStyle = fill
      g.fillRect(0, 0, 4, 64)
    },
    4,
    64,
  )
}

function paintExportBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: StudioBackgroundState,
  unitColorHex: string,
): void {
  if (bg.kind === 'solid') {
    ctx.fillStyle = bg.colorA
    ctx.fillRect(0, 0, width, height)
    return
  }

  if (bg.kind === 'linear-gradient') {
    const rad = ((bg.angleDeg - 90) * Math.PI) / 180
    const dx = Math.cos(rad)
    const dy = Math.sin(rad)
    const halfDiag = Math.hypot(width, height) * 0.5
    const cx = width * 0.5
    const cy = height * 0.5
    const grad = ctx.createLinearGradient(
      cx - dx * halfDiag,
      cy - dy * halfDiag,
      cx + dx * halfDiag,
      cy + dy * halfDiag,
    )
    grad.addColorStop(0, bg.colorA)
    grad.addColorStop(1, bg.colorB)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    return
  }

  if (bg.kind === 'radial-gradient') {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      0,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    )
    grad.addColorStop(0, bg.colorA)
    grad.addColorStop(1, bg.colorB)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    return
  }

  // Default: 'unit-gradient' (Phase 1 style)
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.38,
    0,
    width * 0.5,
    height * 0.48,
    Math.max(width, height) * 0.72,
  )
  const baseColor = new THREE.Color(unitColorHex)
  const centerMix = new THREE.Color('#ffffff').lerp(baseColor, 0.24)
  const midMix = new THREE.Color('#eef3f6').lerp(baseColor, 0.1)
  grad.addColorStop(0, `#${centerMix.getHexString()}`)
  grad.addColorStop(0.68, `#${midMix.getHexString()}`)
  grad.addColorStop(1, '#e4ecee')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)
}

export interface StageShowRequest {
  resolver: AssetResolver
  body: Costume3dPartModel
  face: string | null
  accessory: { model: Costume3dPartModel; attach: string | null } | null
  motions: Record<string, string>
  skin: SkinColors
}

export interface StageShowOptions {
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

export class StageAbortedError extends Error {
  constructor() {
    super('stage_load_aborted')
  }
}

export interface StageControllerOptions {
  still?: boolean
  onContextLost?: () => void
  onContextRestored?: () => void
  onBoneTransformStart?: (boneName: string) => void
  onBoneTransformChange?: (boneName: string, override: BoneOverride) => void
  onBoneTransformEnd?: (boneName: string) => void
  onActorReady?: (meta: ActorMetadataSnapshot) => void
  onTimelineUpdate?: (snapshot: TimelineSnapshot) => void
  onJointsProjected?: (joints: ProjectedJoint[]) => void
  onCameraFovReset?: (fov: number) => void
}

const scratchLightVec = new THREE.Vector3()
const scratchNormalMat = new THREE.Matrix3()
const scratchProj = new THREE.Vector3()

export class StageController {
  readonly canvas: HTMLCanvasElement
  private readonly host: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.01, 50)
  private readonly controls: OrbitControls
  private readonly transformControls: TransformControls
  private readonly poseController = new StudioPoseController()
  private readonly platformTop: THREE.MeshBasicMaterial
  private readonly platformSide: THREE.MeshBasicMaterial
  private readonly platformMesh: THREE.Mesh
  private readonly groundShadowMesh: THREE.Mesh
  private readonly feetShadowMesh: THREE.Mesh
  private readonly stageObjects: THREE.Object3D[] = []
  private readonly clock = new THREE.Clock()
  private readonly textures = new Map<string, Promise<THREE.Texture | null>>()
  private readonly clips = new Map<string, Promise<ParsedClip | null>>()
  private readonly resizeObserver: ResizeObserver
  private readonly intersectionObserver: IntersectionObserver
  private actor: CharacterActor | null = null
  private actorMotionsKey = ''
  private unitColorHex = '#33CCBB'
  private onScreen = true
  private disposed = false
  private drawsFrames = false
  private size = { width: 0, height: 0 }
  private contextTimer: ReturnType<typeof setTimeout> | undefined
  private readonly options: StageControllerOptions
  private studioState: StudioState = createDefaultStudioState()
  private selectedBoneName: string | null = null
  private gizmoVisible = true
  private gizmoMode: 'rotate' | 'translate' = 'rotate'
  private jointOverlayNames: string[] = []
  private elapsedWindTime = 0
  private lastTimelineEmitMs = 0
  private lastJointEmitMs = 0
  playing: boolean
  outlines = true

  constructor(host: HTMLElement, options: StageControllerOptions = {}) {
    this.host = host
    this.options = options
    this.playing = !options.still
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.canvas = this.renderer.domElement
    this.canvas.style.display = 'block'
    this.canvas.style.width = '100%'
    this.canvas.style.height = '100%'
    this.canvas.style.touchAction = 'none'
    host.prepend(this.canvas)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.enablePan = true
    this.controls.screenSpacePanning = true
    this.controls.minDistance = 0.25
    this.controls.maxDistance = 6.5
    this.controls.autoRotateSpeed = 1.6
    this.controls.minPolarAngle = 0.1
    this.controls.maxPolarAngle = Math.PI - 0.1

    this.transformControls = new TransformControls(this.camera, this.canvas)
    this.transformControls.setSpace('local')
    this.transformControls.setMode('rotate')
    this.transformControls.setSize(0.65)
    this.transformControls.visible = false
    this.transformControls.enabled = false
    this.scene.add(this.transformControls)

    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as { value?: unknown }).value)
      this.controls.enabled = !dragging
      if (this.selectedBoneName) {
        if (dragging) {
          this.options.onBoneTransformStart?.(this.selectedBoneName)
        } else {
          this.emitSelectedBoneOverride()
          this.options.onBoneTransformEnd?.(this.selectedBoneName)
        }
      }
    })

    this.transformControls.addEventListener('objectChange', () => {
      if (this.transformControls.dragging && this.selectedBoneName) {
        this.emitSelectedBoneOverride()
      }
    })

    this.platformTop = new THREE.MeshBasicMaterial({ map: makePlatformTopTexture() })
    this.platformSide = new THREE.MeshBasicMaterial({ map: makePlatformSideTexture() })
    this.platformMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(STAGE_RADIUS, STAGE_RADIUS * 1.015, STAGE_HEIGHT, 128, 1),
      [this.platformSide, this.platformTop, this.platformSide],
    )
    this.platformMesh.position.y = STAGE_HEIGHT / 2

    const shadowMat = (strength: number) =>
      new THREE.MeshBasicMaterial({
        map: makeRadialShadowTexture([
          [0, `rgba(20, 24, 32, ${strength})`],
          [0.55, `rgba(20, 24, 32, ${strength * 0.45})`],
          [1, 'rgba(20, 24, 32, 0)'],
        ]),
        transparent: true,
        depthWrite: false,
      })

    this.groundShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(STAGE_RADIUS * 3, STAGE_RADIUS * 3),
      shadowMat(0.28),
    )
    this.groundShadowMesh.rotation.x = -Math.PI / 2
    this.groundShadowMesh.position.y = 0.0005

    this.feetShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), shadowMat(0.32))
    this.feetShadowMesh.rotation.x = -Math.PI / 2
    this.feetShadowMesh.position.y = STAGE_HEIGHT + 0.0005
    this.feetShadowMesh.renderOrder = 1

    this.stageObjects.push(this.platformMesh, this.groundShadowMesh, this.feetShadowMesh)
    this.scene.add(this.platformMesh, this.groundShadowMesh, this.feetShadowMesh)
    this.setUnitColor(this.unitColorHex)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(host)

    this.intersectionObserver = new IntersectionObserver((entries) => {
      this.onScreen = entries.some((entry) => entry.isIntersecting)
      this.updateLoop()
    })
    this.intersectionObserver.observe(host)

    document.addEventListener('visibilitychange', this.updateLoop)
    this.canvas.addEventListener('webglcontextlost', this.onContextLost)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored)

    this.resize()
    this.viewBody()
    this.applyLightingUniforms()
    this.updateLoop()
  }

  private emitSelectedBoneOverride(): void {
    const boneName = this.selectedBoneName
    const obj = this.transformControls.object
    if (!boneName || !obj) return
    const override: BoneOverride = {
      quaternion: [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
    }
    if (boneName === 'Hip') {
      override.position = [obj.position.x, obj.position.y, obj.position.z]
    }
    this.options.onBoneTransformChange?.(boneName, override)
  }

  private applyLightingUniforms(): void {
    const { lighting } = this.studioState
    const [dx, dy, dz] = sphericalToLightDirection(lighting.azimuthDeg, lighting.elevationDeg)
    scratchLightVec.set(dx, dy, dz).normalize()
    if (lighting.space === 'world') {
      this.camera.updateMatrixWorld()
      scratchNormalMat.getNormalMatrix(this.camera.matrixWorldInverse)
      scratchLightVec.applyMatrix3(scratchNormalMat).normalize()
    }
    updateToonLightingUniforms({
      lightDir: scratchLightVec,
      lightColor: lighting.lightColor,
      lightIntensity: lighting.lightIntensity,
      shadowStrength: lighting.shadowStrength,
      ambientTint: lighting.ambientTint,
      rimIntensity: lighting.rimIntensity,
      outlineWidth: lighting.outlineWidth,
    })
  }

  private updateActorWind(dt: number): void {
    if (!this.actor) return
    const { wind } = this.studioState.pose
    if (wind.strength <= 0.001) {
      this.actor.windVector.set(0, 0, 0)
      return
    }
    this.elapsedWindTime += dt
    const gustFactor = wind.gust
      ? 0.75 + 0.25 * Math.sin(this.elapsedWindTime * 2.7 + Math.sin(this.elapsedWindTime * 1.1))
      : 1
    const rad = (wind.angleDeg * Math.PI) / 180
    // Tuned acceleration magnitude (m/s^2) suitable for UTJ/Sekai SpringBone Verlet
    const mag = wind.strength * 14 * gustFactor
    this.actor.windVector.set(Math.sin(rad) * mag, 0, Math.cos(rad) * mag)
  }

  private readonly frame = () => {
    if (this.renderer.getContext().isContextLost()) return
    const dt = Math.min(this.clock.getDelta(), 0.1)
    this.controls.update()
    this.applyLightingUniforms()

    if (this.actor) {
      this.updateActorWind(dt)
      // Do not overwrite user's live gizmo drag on the currently dragged bone
      if (!this.transformControls.dragging) {
        this.actor.tick(dt, this.playing)
      } else {
        this.actor.physics?.applyConstraints(this.actor.rootGroup)
        if (!this.actor.physicsFrozen) {
          this.actor.physics?.stepSprings(this.actor.rootGroup, dt, this.actor.windVector)
        }
      }
    }

    try {
      this.renderer.render(this.scene, this.camera)
    } catch (error) {
      if (!this.renderer.getContext().isContextLost()) throw error
    }

    const now = performance.now()
    if (this.actor && this.options.onTimelineUpdate && now - this.lastTimelineEmitMs >= 50) {
      this.lastTimelineEmitMs = now
      this.emitTimelineSnapshot()
    }
    if (
      this.actor &&
      this.jointOverlayNames.length > 0 &&
      this.options.onJointsProjected &&
      now - this.lastJointEmitMs >= 32
    ) {
      this.lastJointEmitMs = now
      this.emitProjectedJoints()
    }
  }

  private emitTimelineSnapshot(): void {
    if (!this.actor || !this.options.onTimelineUpdate) return
    const mp = this.actor.motionPlayer
    this.options.onTimelineUpdate({
      phase: mp.phase,
      time: mp.time,
      duration: mp.duration,
      hasIntro: mp.hasIntro,
      hasLoop: mp.hasLoop,
      playing: this.playing,
    })
  }

  private emitProjectedJoints(): void {
    if (!this.actor || !this.options.onJointsProjected) return
    const { width, height } = this.size
    if (width <= 0 || height <= 0) return
    this.actor.rootGroup.updateMatrixWorld(true)
    const joints: ProjectedJoint[] = []
    for (const name of this.jointOverlayNames) {
      const node = this.actor.rig.byName.get(name) ?? this.actor.rootGroup.getObjectByName(name)
      if (!node) continue
      node.getWorldPosition(scratchProj)
      scratchProj.project(this.camera)
      const visible = scratchProj.z >= -1 && scratchProj.z <= 1
      joints.push({
        name,
        x: (scratchProj.x * 0.5 + 0.5) * width,
        y: (-scratchProj.y * 0.5 + 0.5) * height,
        visible,
      })
    }
    this.options.onJointsProjected(joints)
  }

  private readonly onContextLost = () => {
    clearTimeout(this.contextTimer)
    this.contextTimer = setTimeout(() => this.options.onContextLost?.(), 3000)
  }

  private readonly onContextRestored = () => {
    clearTimeout(this.contextTimer)
    this.renderer.setAnimationLoop(null)
    this.updateLoop()
    this.options.onContextRestored?.()
  }

  private readonly updateLoop = () => {
    const run = !this.disposed && this.onScreen && document.visibilityState !== 'hidden'
    this.clock.getDelta()
    this.drawsFrames = run
    this.renderer.setAnimationLoop(run ? this.frame : null)
  }

  private resize(): void {
    const width = Math.max(1, this.host.clientWidth)
    const height = Math.max(1, this.host.clientHeight)
    if (width === this.size.width && height === this.size.height) return
    this.size = { width, height }
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    if (this.drawsFrames) this.frame()
  }

  // ---------------------------------------------------------------- Studio Sync API

  setStudioState(next: StudioState): void {
    this.studioState = next
    this.poseController.setState(next)

    this.outlines = next.lighting.outlinesVisible
    this.actor?.setOutlines(next.lighting.outlinesVisible)
    this.applyLightingUniforms()

    this.platformMesh.visible = next.background.showPlatform
    this.groundShadowMesh.visible = next.background.showPlatform
    this.feetShadowMesh.visible = next.background.showFeetShadow

    if (this.actor) {
      this.actor.motionPlayer.playbackRate = next.pose.playbackRate
      this.actor.motionPlayer.loopCurrentPhase = next.pose.loopCurrentPhase
      this.actor.physicsFrozen = next.pose.physicsFrozen
    }

    // If physics unfrozen while an EX_* bone was selected, detach gizmo
    if (!next.pose.physicsFrozen && this.selectedBoneName && isPhysicsBoneName(this.selectedBoneName)) {
      this.selectBone(null)
    }
  }

  captureFrozenSpringBaseline(): Record<string, [number, number, number, number]> {
    if (!this.actor) return {}
    return StudioPoseController.captureSpringBaseline(this.actor)
  }

  setJointOverlayNames(names: string[]): void {
    this.jointOverlayNames = names
    if (names.length === 0) {
      this.options.onJointsProjected?.([])
    } else {
      this.emitProjectedJoints()
    }
  }

  setGizmoVisible(visible: boolean): void {
    this.gizmoVisible = visible
    this.refreshGizmoAttachment()
  }

  setGizmoMode(mode: 'rotate' | 'translate'): void {
    const effective = this.selectedBoneName === 'Hip' ? mode : 'rotate'
    this.gizmoMode = effective
    this.transformControls.setMode(effective)
  }

  selectBone(boneName: string | null): void {
    this.selectedBoneName = boneName
    if (boneName !== 'Hip' && this.gizmoMode === 'translate') {
      this.gizmoMode = 'rotate'
      this.transformControls.setMode('rotate')
    }
    this.refreshGizmoAttachment()
  }

  private refreshGizmoAttachment(): void {
    if (!this.gizmoVisible || !this.selectedBoneName || !this.actor) {
      this.transformControls.detach()
      this.transformControls.visible = false
      this.transformControls.enabled = false
      return
    }
    if (!this.studioState.pose.physicsFrozen && isPhysicsBoneName(this.selectedBoneName)) {
      this.transformControls.detach()
      this.transformControls.visible = false
      this.transformControls.enabled = false
      return
    }
    const target =
      this.actor.rig.byName.get(this.selectedBoneName) ??
      this.actor.rootGroup.getObjectByName(this.selectedBoneName)
    if (!target) {
      this.transformControls.detach()
      this.transformControls.visible = false
      this.transformControls.enabled = false
      return
    }
    this.transformControls.attach(target)
    this.transformControls.setMode(this.selectedBoneName === 'Hip' ? this.gizmoMode : 'rotate')
    this.transformControls.visible = true
    this.transformControls.enabled = true
  }

  // ---------------------------------------------------------------- Camera API

  setCameraFov(fov: number, dollyZoom = false): void {
    const clamped = THREE.MathUtils.clamp(fov, 12, 55)
    if (Math.abs(this.camera.fov - clamped) < 1e-4) return
    if (dollyZoom) {
      const oldHalf = THREE.MathUtils.degToRad(this.camera.fov * 0.5)
      const newHalf = THREE.MathUtils.degToRad(clamped * 0.5)
      const ratio = Math.tan(oldHalf) / Math.tan(newHalf)
      const offset = this.camera.position.clone().sub(this.controls.target)
      const nextDist = THREE.MathUtils.clamp(
        offset.length() * ratio,
        this.controls.minDistance,
        this.controls.maxDistance,
      )
      this.camera.position.copy(this.controls.target).add(offset.setLength(nextDist))
    }
    this.camera.fov = clamped
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  getCameraPose(): { position: [number, number, number]; target: [number, number, number]; fov: number } {
    return {
      position: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      target: [this.controls.target.x, this.controls.target.y, this.controls.target.z],
      fov: this.camera.fov,
    }
  }

  setCameraPose(
    position: [number, number, number],
    target: [number, number, number],
    fov?: number,
  ): void {
    this.camera.position.set(position[0], position[1], position[2])
    this.controls.target.set(target[0], target[1], target[2])
    if (typeof fov === 'number') {
      this.camera.fov = THREE.MathUtils.clamp(fov, 12, 55)
      this.camera.updateProjectionMatrix()
    }
    this.controls.update()
  }

  setUnitColor(hex: string | null): void {
    this.unitColorHex = hex ?? '#33CCBB'
    const unit = new THREE.Color(this.unitColorHex)
    this.platformTop.color.set('#ffffff').lerp(unit, 0.1)
    this.platformSide.color.set('#ffffff').lerp(unit, 0.28)
  }

  private frameOn(target: THREE.Vector3, distance: number): void {
    this.controls.target.copy(target)
    const direction = this.camera.position.clone().sub(target).normalize()
    if (!Number.isFinite(direction.x) || direction.lengthSq() === 0) direction.set(0, 0, 1)
    this.camera.position.copy(target).add(direction.multiplyScalar(distance))
    this.controls.update()
  }

  viewBody(): void {
    this.camera.fov = DEFAULT_CAMERA_FOV
    this.camera.updateProjectionMatrix()
    this.camera.position
      .copy(BODY_VIEW.target)
      .add(BODY_VIEW.from.clone().multiplyScalar(BODY_VIEW.distance))
    this.frameOn(BODY_VIEW.target, BODY_VIEW.distance)
    this.options.onCameraFovReset?.(DEFAULT_CAMERA_FOV)
  }

  viewHead(): void {
    this.camera.fov = DEFAULT_CAMERA_FOV
    this.camera.updateProjectionMatrix()
    const head = this.actor?.rootGroup.getObjectByName('Head')
    const target = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0.85, 0)
    this.frameOn(target.add(new THREE.Vector3(0, 0.06, 0)), 0.72)
    this.options.onCameraFovReset?.(DEFAULT_CAMERA_FOV)
  }

  nudge(radians: number, factor = 1): void {
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), radians)
    const length = THREE.MathUtils.clamp(
      offset.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance,
    )
    this.camera.position.copy(this.controls.target).add(offset.setLength(length))
    this.controls.update()
  }

  get autoRotate(): boolean {
    return this.controls.autoRotate
  }

  set autoRotate(on: boolean) {
    this.controls.autoRotate = on
  }

  setOutlines(on: boolean): void {
    this.outlines = on
    this.actor?.setOutlines(on)
  }

  get motionPhase(): MotionPhase {
    return this.actor?.motionPlayer.phase ?? 'intro'
  }

  hasActiveActor(): boolean {
    return this.actor !== null
  }

  getBoneRestQuaternion(boneName: string): [number, number, number, number] | null {
    if (!this.actor) return null
    const node = this.actor.rig.byName.get(boneName) ?? this.actor.rootGroup.getObjectByName(boneName)
    if (!node) return null
    const rest = this.actor.rig.rest.get(node)
    if (!rest) return null
    const q = rest.quaternion
    // Convert Unity left-handed rest quaternion to Three.js right-handed glTF space (matches MotionPlayer.applyRestTransforms)
    return [q[0], q[1] === 0 ? 0 : -q[1], q[2] === 0 ? 0 : -q[2], q[3]]
  }

  getBoneCurrentQuaternion(boneName: string): [number, number, number, number] | null {
    if (!this.actor) return null
    const node = this.actor.rig.byName.get(boneName) ?? this.actor.rootGroup.getObjectByName(boneName)
    if (!node) return null
    const q = node.quaternion
    return [q.x, q.y, q.z, q.w]
  }

  getHipRestPosition(): [number, number, number] | null {
    if (!this.actor) return null
    const node = this.actor.rig.byName.get('Hip') ?? this.actor.rootGroup.getObjectByName('Hip')
    if (!node) return null
    const rest = this.actor.rig.rest.get(node)
    if (!rest) return null
    const p = rest.position
    return [p[0] === 0 ? 0 : -p[0], p[1], p[2]]
  }

  getTimelineInfo(): { phase: MotionPhase; time: number; duration: number; playing: boolean } | null {
    if (!this.actor) return null
    const phase = this.actor.motionPlayer.phase
    return {
      phase,
      time: this.actor.motionPlayer.time,
      duration: this.actor.motionPlayer.durationOf(phase),
      playing: this.playing,
    }
  }

  // ---------------------------------------------------------------- Timeline API

  scrubTo(phase: MotionPhase, targetTime: number): void {
    if (!this.actor) return
    this.playing = false
    this.actor.scrubTo(phase, targetTime)
    this.emitTimelineSnapshot()
  }

  stepFrames(deltaFrames: number): void {
    if (!this.actor) return
    this.playing = false
    this.actor.stepFrames(deltaFrames)
    this.emitTimelineSnapshot()
  }

  replay(): void {
    if (!this.actor) return
    this.actor.motionPlayer.reset()
    this.actor.motionPlayer.applyCurrentSample()
    this.actor.poseOverrideHook?.(this.actor)
    this.actor.settlePhysics(24)
    this.playing = true
    this.emitTimelineSnapshot()
  }

  restPose(): void {
    if (!this.actor) return
    this.playing = false
    this.actor.motionPlayer.restPose()
    this.actor.poseOverrideHook?.(this.actor)
    this.actor.settlePhysics(24)
    this.emitTimelineSnapshot()
  }

  play(): void {
    if (this.actor?.motionPlayer.phase === 'rest') {
      this.actor.motionPlayer.reset()
    }
    this.playing = true
    this.emitTimelineSnapshot()
  }

  pause(): void {
    this.playing = false
    this.emitTimelineSnapshot()
  }

  // ---------------------------------------------------------------- Screenshot Export

  /**
   * Renders a crisp 1x / 2x / 4x PNG screenshot matching the active safe-frame aspect preset,
   * excluding gizmo / joint overlay / safe-frame UI.
   */
  async captureScreenshot(
    options: {
      scale?: number
      transparent?: boolean
      aspectPreset?: AspectPreset
      background?: StudioBackgroundState
    } = {},
  ): Promise<Blob> {
    const scale = options.scale ?? 2
    const transparent = options.transparent ?? false
    const aspectPreset = options.aspectPreset ?? this.studioState.camera.aspectPreset
    const background = options.background ?? this.studioState.background

    const baseWidth = Math.max(1, this.size.width)
    const baseHeight = Math.max(1, this.size.height)
    const frameRect = computeSafeFrameRect(baseWidth, baseHeight, aspectPreset)

    const maxTexSize = Math.min(this.renderer.capabilities.maxTextureSize || 4096, 8192)
    let targetWidth = Math.max(1, Math.round(frameRect.width * scale))
    let targetHeight = Math.max(1, Math.round(frameRect.height * scale))
    const maxDim = Math.max(targetWidth, targetHeight)
    if (maxDim > maxTexSize) {
      const clampScale = maxTexSize / maxDim
      targetWidth = Math.max(1, Math.round(targetWidth * clampScale))
      targetHeight = Math.max(1, Math.round(targetHeight * clampScale))
    }

    const prevPixelRatio = this.renderer.getPixelRatio()
    const prevStageVis = this.stageObjects.map((o) => o.visible)
    const prevGizmoVis = this.transformControls.visible

    try {
      this.transformControls.visible = false
      if (transparent) {
        this.stageObjects.forEach((o) => {
          o.visible = false
        })
      }
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(targetWidth, targetHeight, false)
      this.camera.aspect = baseWidth / baseHeight
      if (aspectPreset !== 'free') {
        this.camera.setViewOffset(
          baseWidth,
          baseHeight,
          frameRect.x,
          frameRect.y,
          frameRect.width,
          frameRect.height,
        )
      } else {
        this.camera.clearViewOffset()
      }
      this.camera.updateProjectionMatrix()
      this.applyLightingUniforms()
      this.renderer.render(this.scene, this.camera)

      const outCanvas = document.createElement('canvas')
      outCanvas.width = targetWidth
      outCanvas.height = targetHeight
      const ctx = outCanvas.getContext('2d')
      if (!ctx) throw new Error('2d_canvas_unavailable')

      if (!transparent) {
        paintExportBackground(ctx, targetWidth, targetHeight, background, this.unitColorHex)
      }

      ctx.drawImage(this.canvas, 0, 0, targetWidth, targetHeight)

      return await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('screenshot_encode_failed'))),
          'image/png',
        )
      })
    } finally {
      this.transformControls.visible = prevGizmoVis
      this.stageObjects.forEach((o, i) => {
        o.visible = prevStageVis[i]
      })
      this.camera.clearViewOffset()
      this.renderer.setPixelRatio(prevPixelRatio)
      this.renderer.setSize(baseWidth, baseHeight, false)
      this.camera.aspect = baseWidth / baseHeight
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)
    }
  }

  // ---------------------------------------------------------------- Asset Loading

  private loadTexture(file: Costume3dFile, srgb: boolean): Promise<THREE.Texture | null> {
    const key = `${file.sha256}${srgb ? '' : '#linear'}`
    let pending = this.textures.get(key)
    if (!pending) {
      pending = new THREE.TextureLoader().loadAsync(file.url).then(
        (tex) => {
          tex.flipY = false
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
          tex.anisotropy = 4
          return tex
        },
        () => null,
      )
      this.textures.set(key, pending)
    } else {
      this.textures.delete(key)
      this.textures.set(key, pending)
    }
    return pending
  }

  private async trimTextures(activeGroup: THREE.Object3D): Promise<void> {
    if (this.textures.size <= TEXTURE_CACHE_LIMIT) return
    const used = new Set<THREE.Texture>()
    activeGroup.traverse((obj) => {
      const mat = (obj as THREE.Mesh).material as
        | THREE.ShaderMaterial
        | THREE.MeshBasicMaterial
        | undefined
      if (!mat) return
      const uniforms = (mat as THREE.ShaderMaterial).uniforms
      for (const tex of [
        uniforms?.mainTex?.value,
        uniforms?.shadowTex?.value,
        uniforms?.valueTex?.value,
        (mat as THREE.MeshBasicMaterial).map,
      ]) {
        if (tex) used.add(tex as THREE.Texture)
      }
    })

    for (const [key, pending] of this.textures) {
      if (this.textures.size <= TEXTURE_CACHE_LIMIT) break
      const tex = await pending
      if (tex && used.has(tex)) continue
      this.textures.delete(key)
      tex?.dispose()
    }
  }

  private buildColorTextures(
    resolver: AssetResolver,
    colors: Costume3dPartModel['colors'],
  ): ColorTextures | null {
    if (!colors) return null
    const slotLoader = (assetName: string | undefined, srgb: boolean) => {
      let pending: Promise<THREE.Texture | null> | null = null
      return (): Promise<THREE.Texture | null> =>
        (pending ??= assetName
          ? resolver
              .loadAsset(assetName)
              .then((asset) => this.loadTexture(resolver.member(asset, 'image'), srgb))
          : Promise.resolve(null))
    }
    return {
      main: slotLoader(colors.color, true),
      shadow: slotLoader(colors.shadow, true),
      value: slotLoader(colors.value, false),
    }
  }

  private loadParsedClip(resolver: AssetResolver, assetName: string): Promise<ParsedClip | null> {
    const cacheKey = `${resolver.server}:${assetName}`
    let pending = this.clips.get(cacheKey)
    if (!pending) {
      pending = resolver
        .loadAsset(assetName)
        .then((asset) => resolver.loadClip(asset))
        .then(clipOf)
      pending.catch(() => this.clips.delete(cacheKey))
      this.clips.set(cacheKey, pending)
    }
    return pending
  }

  private bindActorHooks(actor: CharacterActor): void {
    actor.poseOverrideHook = (a) => this.poseController.apply(a, this.camera)
    actor.frozenPhysicsHook = (a) => this.poseController.applyFrozenPhysics(a)
    actor.motionPlayer.playbackRate = this.studioState.pose.playbackRate
    actor.motionPlayer.loopCurrentPhase = this.studioState.pose.loopCurrentPhase
    actor.physicsFrozen = this.studioState.pose.physicsFrozen
  }

  private emitActorMetadata(actor: CharacterActor): void {
    if (!this.options.onActorReady) return
    const expressions = collectExpressionDescriptors(actor.faceMeshes)
    const physicsBoneGroups = collectPhysicsBoneGroups(actor.rootGroup)
    const availableBones = new Set<string>(actor.rig.byName.keys())
    actor.rootGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh && obj.name) {
        availableBones.add(obj.name)
      }
    })
    this.options.onActorReady({ expressions, physicsBoneGroups, availableBones })
  }

  async show(
    request: StageShowRequest,
    { signal, onProgress }: StageShowOptions = {},
  ): Promise<void> {
    const { resolver, body, face, accessory, motions, skin } = request
    const meshKey = [
      resolver.server,
      body.asset,
      face ?? '',
      accessory?.model.asset ?? '',
      accessory?.attach ?? '',
    ].join('|')
    const motionsKey = CLIP_NAMES.map((name) => motions[name] ?? '').join('|')

    const textureLoader = (file: Costume3dFile, srgb: boolean) => this.loadTexture(file, srgb)

    // Fast path 1: same geometry (recolor and/or motion swap only!)
    if (this.actor && this.actor.geometryKey === meshKey) {
      const motionsChanged = this.actorMotionsKey !== motionsKey
      const totalSteps = 2 + (motionsChanged ? 4 : 0)
      let done = 0
      onProgress?.(0, totalSteps)

      const colorTasks = Promise.all([
        recolorDressedPart(this.actor.bodyScene, {
          colors: this.buildColorTextures(resolver, body.colors),
          texture: textureLoader,
        }),
        this.actor.accessoryScene
          ? recolorDressedPart(this.actor.accessoryScene, {
              colors: this.buildColorTextures(resolver, accessory?.model.colors),
              texture: textureLoader,
            })
          : Promise.resolve(),
      ]).then(() => {
        done += 2
        onProgress?.(done, totalSteps)
      })

      const clipTasks = motionsChanged
        ? Promise.all(
            CLIP_NAMES.map((name) =>
              (motions[name]
                ? this.loadParsedClip(resolver, motions[name])
                : Promise.resolve(null)
              ).then((c) => {
                onProgress?.(++done, totalSteps)
                return c
              }),
            ),
          )
        : Promise.resolve(null)

      const [, loadedClips] = await Promise.all([colorTasks, clipTasks])
      if (signal?.aborted || this.disposed) {
        throw new StageAbortedError()
      }

      if (motionsChanged && loadedClips) {
        const [motion, motionFace, motionLoop, motionLoopFace] = loadedClips
        const { rig, faceMeshes } = this.actor
        const makePair = (
          bodyClip: ParsedClip | null,
          faceClip: ParsedClip | null,
        ): ClipPair | null =>
          bodyClip || faceClip
            ? {
                body: bodyClip && bindClip(bodyClip, rig, faceMeshes),
                face: faceClip && bindClip(faceClip, rig, faceMeshes),
              }
            : null
        this.actor.motionPlayer.attach(
          rig,
          faceMeshes,
          makePair(motion, motionFace),
          makePair(motionLoop, motionLoopFace),
        )
        this.actorMotionsKey = motionsKey
        if (this.playing) {
          this.actor.motionPlayer.reset()
          this.actor.motionPlayer.applyCurrentSample()
        } else {
          this.actor.motionPlayer.loopStart()
        }
        this.actor.poseOverrideHook?.(this.actor)
        this.actor.settlePhysics(24)
        this.emitTimelineSnapshot()
      }

      void this.trimTextures(this.actor.rootGroup)
      return
    }

    const fetchPart = (name: string | null | undefined) =>
      name ? loadPart(resolver, name) : Promise.resolve(null)

    const tasks: Array<Promise<unknown>> = [
      fetchPart(body.asset),
      fetchPart(face),
      fetchPart(accessory?.model.asset),
      accessory?.model.asset
        ? resolver.loadOptionalTransform(accessory.model.asset).catch(() => null)
        : Promise.resolve(null),
      ...CLIP_NAMES.map((name) =>
        motions[name] ? this.loadParsedClip(resolver, motions[name]) : Promise.resolve(null),
      ),
    ]

    let done = 0
    onProgress?.(0, tasks.length)
    for (const task of tasks) {
      task.then(
        () => onProgress?.(++done, tasks.length),
        () => undefined,
      )
    }

    const [
      bodyPart,
      facePart,
      accessoryPart,
      optionalTransformDoc,
      motion,
      motionFace,
      motionLoop,
      motionLoopFace,
    ] = (await Promise.all(tasks)) as [
      LoadedPart,
      LoadedPart | null,
      LoadedPart | null,
      Costume3dOptionalTransformDocument | null,
      ParsedClip | null,
      ParsedClip | null,
      ParsedClip | null,
      ParsedClip | null,
    ]

    const loadedParts = [bodyPart, facePart, accessoryPart]
    if (signal?.aborted || this.disposed) {
      for (const p of loadedParts) {
        if (p) disposeObjectGroup(p.model.scene)
      }
      throw new StageAbortedError()
    }

    await Promise.all([
      dressPart(bodyPart.model.scene, {
        kind: 'body',
        skin,
        colors: this.buildColorTextures(resolver, body.colors),
        texture: textureLoader,
        images: bodyPart.images,
      }),
      facePart
        ? dressPart(facePart.model.scene, {
            kind: 'face',
            skin,
            colors: null,
            texture: textureLoader,
            images: facePart.images,
          })
        : Promise.resolve(),
      accessoryPart
        ? dressPart(accessoryPart.model.scene, {
            kind: 'accessory',
            skin,
            colors: this.buildColorTextures(resolver, accessory?.model.colors),
            texture: textureLoader,
            images: accessoryPart.images,
          })
        : Promise.resolve(),
    ])

    if (signal?.aborted || this.disposed) {
      for (const p of loadedParts) {
        if (p) disposeObjectGroup(p.model.scene)
      }
      throw new StageAbortedError()
    }

    const rootGroup = new THREE.Group()
    rootGroup.position.y = STAGE_HEIGHT
    const faceMeshes: THREE.Mesh[] = []

    const bodyRoot = bodyPart.model.scene.getObjectByName('body') ?? bodyPart.model.scene
    const physicsSources: PhysicsSource[] = []
    if (bodyPart.components.length) {
      physicsSources.push({
        components: bodyPart.components,
        resolve: pinned(bodyPart.components, resolverFor(bodyRoot)),
      })
    }

    const bodyNodes = new Map<string, THREE.Object3D>()
    bodyRoot.traverse((obj) => {
      if (obj !== bodyRoot && !bodyNodes.has(obj.name)) {
        bodyNodes.set(obj.name, obj)
      }
    })

    if (facePart && facePart.components.length) {
      const faceRoot = facePart.model.scene.getObjectByName('face') ?? facePart.model.scene
      physicsSources.push({
        components: facePart.components,
        resolve: pinned(facePart.components, resolverFor(faceRoot, bodyNodes)),
      })
    }

    rootGroup.add(bodyPart.model.scene)

    if (facePart) {
      facePart.model.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.isMesh && mesh.morphTargetDictionary) {
          faceMeshes.push(mesh)
        }
      })
      rootGroup.add(facePart.model.scene)
      attachFace(bodyPart.model.scene, facePart.model.scene)
    }

    if (accessoryPart) {
      const rawAttach = accessory?.attach ?? null
      const attachLeaf = rawAttach ? (rawAttach.split('/').pop() ?? rawAttach) : null
      let anchor: THREE.Object3D | null = null
      if (attachLeaf) {
        bodyPart.model.scene.traverse((obj) => {
          if (!anchor && obj.name === attachLeaf) anchor = obj
        })
      }
      const effectiveFaceId = faceIdFromAsset(face)
      applyOptionalTransform(accessoryPart.model.scene, optionalTransformDoc, effectiveFaceId)
      ;(anchor ?? bodyNodes.get('Head') ?? rootGroup).add(accessoryPart.model.scene)
    }

    const offsetValue = bodyPart.model.scene.getObjectByName('OffsetValue')
    const positionOffset = bodyPart.model.scene.getObjectByName('PositionOffset')
    if (offsetValue && positionOffset) {
      positionOffset.position.copy(offsetValue.position)
    }

    addOutlines(rootGroup)
    const physics = physicsSources.length ? Costume3dPhysics.build(rootGroup, physicsSources) : null
    const rig = rigOf(bodyRoot)
    const makePair = (bodyClip: ParsedClip | null, faceClip: ParsedClip | null): ClipPair | null =>
      bodyClip || faceClip
        ? {
            body: bodyClip && bindClip(bodyClip, rig, faceMeshes),
            face: faceClip && bindClip(faceClip, rig, faceMeshes),
          }
        : null

    const nextActor = new CharacterActor({
      geometryKey: meshKey,
      rootGroup,
      bodyRoot,
      bodyScene: bodyPart.model.scene,
      accessoryScene: accessoryPart?.model.scene ?? null,
      rig,
      faceMeshes,
      physics,
      introClips: makePair(motion, motionFace),
      loopClips: makePair(motionLoop, motionLoopFace),
    })
    nextActor.setOutlines(this.outlines)
    this.bindActorHooks(nextActor)

    // Atomic single-frame swap: detach gizmo, dispose old actor, mount new actor
    this.transformControls.detach()
    if (this.actor) {
      this.scene.remove(this.actor.rootGroup)
      this.actor.dispose()
    }
    this.scene.add(nextActor.rootGroup)
    this.actor = nextActor
    this.actorMotionsKey = motionsKey

    if (this.playing) {
      nextActor.motionPlayer.reset()
      nextActor.motionPlayer.applyCurrentSample()
    } else {
      nextActor.motionPlayer.loopStart()
    }
    nextActor.poseOverrideHook?.(nextActor)
    nextActor.settlePhysics(24)

    this.refreshGizmoAttachment()
    this.emitActorMetadata(nextActor)
    this.emitTimelineSnapshot()
    void this.trimTextures(nextActor.rootGroup)
  }

  dispose(): void {
    this.disposed = true
    this.updateLoop()
    document.removeEventListener('visibilitychange', this.updateLoop)
    clearTimeout(this.contextTimer)
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.resizeObserver.disconnect()
    this.intersectionObserver.disconnect()
    this.transformControls.detach()
    this.transformControls.dispose()
    this.controls.dispose()
    if (this.actor) {
      this.actor.dispose()
      this.actor = null
    }
    for (const obj of this.stageObjects) disposeObjectGroup(obj)
    this.platformTop.map?.dispose()
    this.platformSide.map?.dispose()
    for (const obj of this.stageObjects.slice(1)) {
      ;((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose()
    }
    for (const pending of this.textures.values()) {
      void pending.then((tex) => tex?.dispose())
    }
    this.textures.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
