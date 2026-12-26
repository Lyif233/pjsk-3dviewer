import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'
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
}

export class StageController {
  readonly canvas: HTMLCanvasElement
  private readonly host: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.01, 50)
  private readonly controls: OrbitControls
  private readonly platformTop: THREE.MeshBasicMaterial
  private readonly platformSide: THREE.MeshBasicMaterial
  private readonly stageObjects: THREE.Object3D[] = []
  private readonly clock = new THREE.Clock()
  private readonly textures = new Map<string, Promise<THREE.Texture | null>>()
  private readonly clips = new Map<string, Promise<ParsedClip | null>>()
  private readonly resizeObserver: ResizeObserver
  private readonly intersectionObserver: IntersectionObserver
  private actor: CharacterActor | null = null
  private unitColorHex = '#33CCBB'
  private onScreen = true
  private disposed = false
  private drawsFrames = false
  private size = { width: 0, height: 0 }
  private contextTimer: ReturnType<typeof setTimeout> | undefined
  private readonly options: StageControllerOptions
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
    this.controls.enablePan = false
    this.controls.minDistance = 0.3
    this.controls.maxDistance = 6
    this.controls.autoRotateSpeed = 1.6
    this.controls.minPolarAngle = 0.15
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02

    this.platformTop = new THREE.MeshBasicMaterial({ map: makePlatformTopTexture() })
    this.platformSide = new THREE.MeshBasicMaterial({ map: makePlatformSideTexture() })
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(STAGE_RADIUS, STAGE_RADIUS * 1.015, STAGE_HEIGHT, 128, 1),
      [this.platformSide, this.platformTop, this.platformSide],
    )
    platform.position.y = STAGE_HEIGHT / 2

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

    const groundShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(STAGE_RADIUS * 3, STAGE_RADIUS * 3),
      shadowMat(0.28),
    )
    groundShadow.rotation.x = -Math.PI / 2
    groundShadow.position.y = 0.0005

    const feetShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), shadowMat(0.32))
    feetShadow.rotation.x = -Math.PI / 2
    feetShadow.position.y = STAGE_HEIGHT + 0.0005
    feetShadow.renderOrder = 1

    this.stageObjects.push(platform, groundShadow, feetShadow)
    this.scene.add(platform, groundShadow, feetShadow)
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
    this.updateLoop()
  }

  private readonly frame = () => {
    if (this.renderer.getContext().isContextLost()) return
    const dt = Math.min(this.clock.getDelta(), 0.1)
    this.actor?.tick(dt, this.playing)
    this.controls.update()
    try {
      this.renderer.render(this.scene, this.camera)
    } catch (error) {
      if (!this.renderer.getContext().isContextLost()) throw error
    }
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
    this.camera.position
      .copy(BODY_VIEW.target)
      .add(BODY_VIEW.from.clone().multiplyScalar(BODY_VIEW.distance))
    this.frameOn(BODY_VIEW.target, BODY_VIEW.distance)
  }

  viewHead(): void {
    const head = this.actor?.rootGroup.getObjectByName('Head')
    const target = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0.85, 0)
    this.frameOn(target.add(new THREE.Vector3(0, 0.06, 0)), 0.72)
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

  replay(): void {
    if (!this.actor) return
    this.actor.motionPlayer.reset()
    this.actor.motionPlayer.tick(0)
    this.actor.resetPhysics()
    this.playing = true
  }

  restPose(): void {
    if (!this.actor) return
    this.playing = false
    this.actor.motionPlayer.restPose()
    this.actor.resetPhysics()
  }

  play(): void {
    if (this.actor?.motionPlayer.phase === 'rest') {
      this.actor.motionPlayer.reset()
    }
    this.playing = true
  }

  pause(): void {
    this.playing = false
  }

  /**
   * Renders a crisp 2x HD PNG screenshot of the current frame, optionally with a transparent background.
   */
  async captureScreenshot(options: { scale?: number; transparent?: boolean } = {}): Promise<Blob> {
    const scale = options.scale ?? 2
    const transparent = options.transparent ?? false
    const baseWidth = Math.max(1, this.size.width)
    const baseHeight = Math.max(1, this.size.height)
    const targetWidth = Math.round(baseWidth * scale)
    const targetHeight = Math.round(baseHeight * scale)

    const prevPixelRatio = this.renderer.getPixelRatio()
    const prevStageVis = this.stageObjects.map((o) => o.visible)

    try {
      if (transparent) {
        this.stageObjects.forEach((o) => {
          o.visible = false
        })
      }
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(targetWidth, targetHeight, false)
      this.camera.aspect = targetWidth / targetHeight
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)

      const outCanvas = document.createElement('canvas')
      outCanvas.width = targetWidth
      outCanvas.height = targetHeight
      const ctx = outCanvas.getContext('2d')
      if (!ctx) throw new Error('2d_canvas_unavailable')

      if (!transparent) {
        const grad = ctx.createRadialGradient(
          targetWidth * 0.5,
          targetHeight * 0.38,
          0,
          targetWidth * 0.5,
          targetHeight * 0.48,
          Math.max(targetWidth, targetHeight) * 0.72,
        )
        const baseColor = new THREE.Color(this.unitColorHex)
        const centerMix = new THREE.Color('#ffffff').lerp(baseColor, 0.24)
        const midMix = new THREE.Color('#eef3f6').lerp(baseColor, 0.1)
        grad.addColorStop(0, `#${centerMix.getHexString()}`)
        grad.addColorStop(0.68, `#${midMix.getHexString()}`)
        grad.addColorStop(1, '#e4ecee')
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, targetWidth, targetHeight)
      }

      ctx.drawImage(this.canvas, 0, 0, targetWidth, targetHeight)

      return await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('screenshot_encode_failed'))),
          'image/png',
        )
      })
    } finally {
      this.stageObjects.forEach((o, i) => {
        o.visible = prevStageVis[i]
      })
      this.renderer.setPixelRatio(prevPixelRatio)
      this.renderer.setSize(baseWidth, baseHeight, false)
      this.camera.aspect = baseWidth / baseHeight
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)
    }
  }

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

  async show(
    request: StageShowRequest,
    { signal, onProgress }: StageShowOptions = {},
  ): Promise<void> {
    const { resolver, body, face, accessory, motions, skin } = request
    const geometryKey = [
      resolver.server,
      body.asset,
      face ?? '',
      accessory?.model.asset ?? '',
      accessory?.attach ?? '',
      ...CLIP_NAMES.map((name) => motions[name] ?? ''),
    ].join('|')

    const textureLoader = (file: Costume3dFile, srgb: boolean) => this.loadTexture(file, srgb)

    // Fast path: color-only change! Hot-swap material textures in place without rebuilding geometry/physics/motion.
    if (this.actor && this.actor.geometryKey === geometryKey) {
      onProgress?.(0, 2)
      await Promise.all([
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
      ])
      if (signal?.aborted || this.disposed) {
        throw new StageAbortedError()
      }
      onProgress?.(2, 2)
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
      geometryKey,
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

    // Atomic single-frame swap: dispose old actor and mount new actor on the same synchronous tick
    if (this.actor) {
      this.scene.remove(this.actor.rootGroup)
      this.actor.dispose()
    }
    this.scene.add(nextActor.rootGroup)
    this.actor = nextActor

    if (this.playing) {
      nextActor.motionPlayer.reset()
      nextActor.motionPlayer.tick(0)
    } else {
      nextActor.motionPlayer.loopStart()
    }
    nextActor.resetPhysics()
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
