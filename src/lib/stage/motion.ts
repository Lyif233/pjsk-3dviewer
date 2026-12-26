import * as THREE from 'three'
import type { Costume3dClip, Costume3dClipCurve } from '@/types/costume3d'

type EvaluateFn = (t: number) => number

/** Unsigned CRC-32 used by Unity AnimationClip for bone paths and BlendShape channel names. */
export function crc32(text: string): number {
  let crc = 0xffffffff
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i)
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function curveEvaluator(curve: Costume3dClipCurve): EvaluateFn {
  if (curve.kind === 'constant') {
    const value = curve.value
    return () => value
  }
  if (curve.kind === 'dense') {
    const { samples, begin_time: begin, sample_rate: rate } = curve
    const last = samples.length - 1
    return (t) => {
      const x = Math.max(0, (t - begin) * rate)
      const i = Math.min(Math.floor(x), last)
      const j = Math.min(i + 1, last)
      return samples[i] + (samples[j] - samples[i]) * Math.min(Math.max(x - i, 0), 1)
    }
  }
  const n = curve.segments.length
  const starts = new Float64Array(n)
  const coeff = new Float64Array(n * 4)
  curve.segments.forEach(([t0, a, b, c, d], i) => {
    starts[i] = t0
    coeff.set([a, b, c, d], i * 4)
  })
  return (t) => {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= t) lo = mid
      else hi = mid - 1
    }
    const dt = lo === 0 && starts[0] < -1e30 ? 0 : t - starts[lo]
    const k = lo * 4
    return ((coeff[k] * dt + coeff[k + 1]) * dt + coeff[k + 2]) * dt + coeff[k + 3]
  }
}

export const TRANSFORM_PROPERTIES = {
  position: 1,
  rotation: 2,
  scale: 3,
  euler: 4,
} as const

type TransformProperty = (typeof TRANSFORM_PROPERTIES)[keyof typeof TRANSFORM_PROPERTIES]

export interface ParsedClip {
  name: string
  start: number
  stop: number
  transforms: Array<{ path: number; attribute: TransformProperty; evaluate: EvaluateFn[] }>
  shapes: Array<{ attribute: number; evaluate: EvaluateFn }>
  unbound: number
}

const isTransformProperty = (attr: number): attr is TransformProperty =>
  attr >= TRANSFORM_PROPERTIES.position && attr <= TRANSFORM_PROPERTIES.euler

const TRANSFORM_CLASS = 4
const SKINNED_MESH_RENDERER = 137
const SHAPE_CHANNEL = 20

export function clipOf(document: Costume3dClip): ParsedClip {
  const transforms = new Map<string, ParsedClip['transforms'][number]>()
  const shapes: ParsedClip['shapes'] = []
  let unbound = 0

  for (const curve of document.curves) {
    const evaluate = curveEvaluator(curve)
    if (curve.class_id === SKINNED_MESH_RENDERER && curve.custom_type === SHAPE_CHANNEL) {
      shapes.push({ attribute: curve.attribute, evaluate })
    } else if (curve.class_id === TRANSFORM_CLASS && isTransformProperty(curve.attribute)) {
      const key = `${curve.path}:${curve.attribute}`
      let transform = transforms.get(key)
      if (!transform) {
        transform = { path: curve.path, attribute: curve.attribute, evaluate: [] }
        transforms.set(key, transform)
      }
      transform.evaluate[curve.component] = evaluate
    } else {
      unbound++
    }
  }

  return {
    name: document.name,
    start: document.start_time,
    stop: document.stop_time,
    transforms: [...transforms.values()],
    shapes,
    unbound,
  }
}

export interface UnityRestTransform {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  euler: [number, number, number]
  scale: [number, number, number]
}

function captureUnityRest(node: THREE.Object3D): UnityRestTransform {
  const q = new THREE.Quaternion(
    node.quaternion.x,
    -node.quaternion.y,
    -node.quaternion.z,
    node.quaternion.w,
  )
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
  return {
    position: [-node.position.x, node.position.y, node.position.z],
    quaternion: [q.x, q.y, q.z, q.w],
    euler: [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg) as [number, number, number],
    scale: node.scale.toArray() as [number, number, number],
  }
}

export interface Rig {
  nodes: Map<number, THREE.Object3D>
  byName: Map<string, THREE.Object3D>
  rest: Map<THREE.Object3D, UnityRestTransform>
}

export function rigOf(bodyRoot: THREE.Object3D): Rig {
  const nodes = new Map<number, THREE.Object3D>()
  const byName = new Map<string, THREE.Object3D>()
  const rest = new Map<THREE.Object3D, UnityRestTransform>()

  const walk = (node: THREE.Object3D, relPath: string) => {
    for (const child of node.children) {
      if ((child as THREE.Mesh).isMesh) continue
      const childPath = relPath ? `${relPath}/${child.name}` : child.name
      const hash = crc32(childPath)
      if (!nodes.has(hash)) nodes.set(hash, child)
      if (!byName.has(child.name)) byName.set(child.name, child)
      rest.set(child, captureUnityRest(child))
      walk(child, childPath)
    }
  }
  walk(bodyRoot, '')
  return { nodes, byName, rest }
}

interface Track {
  node: THREE.Object3D
  rest: UnityRestTransform
  position: EvaluateFn[]
  quaternion: EvaluateFn[]
  euler: EvaluateFn[]
  scale: EvaluateFn[]
}

interface BlendShapeChannel {
  influence: number[]
  index: number
  full: number
}

export interface BoundClip {
  clip: ParsedClip
  tracks: Track[]
  shapes: Array<{ channel: BlendShapeChannel; evaluate: EvaluateFn }>
  unbound: number
}

function collectBlendChannels(faceMeshes: THREE.Mesh[]): Map<number, BlendShapeChannel[]> {
  const byHash = new Map<number, BlendShapeChannel[]>()
  for (const mesh of faceMeshes) {
    const influence = mesh.morphTargetInfluences
    if (!influence) continue
    const names = Object.entries(mesh.morphTargetDictionary ?? {})
      .sort(([, a], [, b]) => a - b)
      .map(([name]) => name)
    const fullWeights = (mesh.userData.fullWeights as number[] | undefined) ?? []
    names.forEach((name, index) => {
      if (index >= influence.length) return
      const hash = crc32(name)
      const list = byHash.get(hash) ?? []
      list.push({ influence, index, full: fullWeights[index] || 100 })
      byHash.set(hash, list)
    })
  }
  return byHash
}

export function bindClip(clip: ParsedClip, rig: Rig, faceMeshes: THREE.Mesh[]): BoundClip {
  const tracks = new Map<THREE.Object3D, Track>()
  const byHash = collectBlendChannels(faceMeshes)
  const shapes: BoundClip['shapes'] = []
  let unbound = clip.unbound

  for (const { path, attribute, evaluate } of clip.transforms) {
    const node = rig.nodes.get(path)
    const rest = node && rig.rest.get(node)
    if (!node || !rest) {
      unbound++
      continue
    }
    let track = tracks.get(node)
    if (!track) {
      track = { node, rest, position: [], quaternion: [], euler: [], scale: [] }
      tracks.set(node, track)
    }
    if (attribute === TRANSFORM_PROPERTIES.position) track.position = evaluate
    else if (attribute === TRANSFORM_PROPERTIES.rotation) track.quaternion = evaluate
    else if (attribute === TRANSFORM_PROPERTIES.scale) track.scale = evaluate
    else track.euler = evaluate
  }

  for (const { attribute, evaluate } of clip.shapes) {
    const found = byHash.get(attribute)
    if (!found?.length) {
      unbound++
      continue
    }
    for (const channel of found) {
      shapes.push({ channel, evaluate: (t) => evaluate(t) / channel.full })
    }
  }

  return { clip, tracks: [...tracks.values()], shapes, unbound }
}

const scratchQ = new THREE.Quaternion()
const scratchE = new THREE.Euler(0, 0, 0, 'YXZ')

function applyBoundClip(bound: BoundClip, t: number): void {
  const val = (fns: EvaluateFn[], rest: readonly number[], i: number) =>
    fns[i] ? fns[i](t) : rest[i]

  for (const { node, rest, position, quaternion, euler, scale } of bound.tracks) {
    if (position.length) {
      node.position.set(
        -val(position, rest.position, 0),
        val(position, rest.position, 1),
        val(position, rest.position, 2),
      )
    }
    if (quaternion.length) {
      scratchQ
        .set(
          val(quaternion, rest.quaternion, 0),
          val(quaternion, rest.quaternion, 1),
          val(quaternion, rest.quaternion, 2),
          val(quaternion, rest.quaternion, 3),
        )
        .normalize()
      node.quaternion.set(scratchQ.x, -scratchQ.y, -scratchQ.z, scratchQ.w)
    } else if (euler.length) {
      const d = THREE.MathUtils.degToRad
      scratchE.set(
        d(val(euler, rest.euler, 0)),
        d(val(euler, rest.euler, 1)),
        d(val(euler, rest.euler, 2)),
        'YXZ',
      )
      scratchQ.setFromEuler(scratchE)
      node.quaternion.set(scratchQ.x, -scratchQ.y, -scratchQ.z, scratchQ.w)
    }
    if (scale.length) {
      node.scale.set(
        val(scale, rest.scale, 0),
        val(scale, rest.scale, 1),
        val(scale, rest.scale, 2),
      )
    }
  }

  for (const { channel, evaluate } of bound.shapes) {
    channel.influence[channel.index] = evaluate(t)
  }
}

export interface ClipPair {
  body: BoundClip | null
  face: BoundClip | null
}

export type MotionPhase = 'intro' | 'loop' | 'rest'

export class MotionPlayer {
  intro: ClipPair | null = null
  loop: ClipPair | null = null
  rig: Rig | null = null
  faceMeshes: THREE.Mesh[] = []
  time = 0
  phase: MotionPhase = 'intro'
  playbackRate = 1
  loopCurrentPhase = false

  attach(
    rig: Rig | null,
    faceMeshes: THREE.Mesh[],
    intro: ClipPair | null,
    loop: ClipPair | null,
  ): void {
    this.rig = rig
    this.faceMeshes = faceMeshes
    this.intro = intro
    this.loop = loop
  }

  get hasMotion(): boolean {
    return Boolean(this.rig && (this.intro || this.loop))
  }

  get hasIntro(): boolean {
    return Boolean(this.intro && (this.intro.body || this.intro.face))
  }

  get hasLoop(): boolean {
    return Boolean(this.loop && (this.loop.body || this.loop.face))
  }

  durationOf(phase: MotionPhase): number {
    if (phase === 'rest') return 0
    const clips = phase === 'intro' ? this.intro : this.loop
    if (!clips) return 0
    return Math.max(clips.body?.clip.stop ?? 0, clips.face?.clip.stop ?? 0)
  }

  get duration(): number {
    return this.durationOf(this.phase)
  }

  reset(): void {
    this.time = 0
    this.phase = this.intro ? 'intro' : 'loop'
  }

  loopStart(): void {
    this.time = 0
    this.phase = this.loop ? 'loop' : 'intro'
    this.applyCurrentSample()
  }

  applyRestTransforms(): void {
    if (!this.rig) return
    for (const [node, rest] of this.rig.rest) {
      node.position.set(-rest.position[0], rest.position[1], rest.position[2])
      node.quaternion.set(
        rest.quaternion[0],
        -rest.quaternion[1],
        -rest.quaternion[2],
        rest.quaternion[3],
      )
      node.scale.fromArray(rest.scale)
    }
    for (const mesh of this.faceMeshes) {
      mesh.morphTargetInfluences?.forEach((_, i) => {
        mesh.morphTargetInfluences![i] = (mesh.userData.weights as number[] | undefined)?.[i] ?? 0
      })
    }
  }

  restPose(): void {
    this.applyRestTransforms()
    this.phase = 'rest'
    this.time = 0
  }

  applyCurrentSample(): void {
    if (!this.rig) return
    if (this.phase === 'rest') {
      this.applyRestTransforms()
      return
    }
    const clips = this.phase === 'intro' ? this.intro : this.loop
    if (!clips) return
    if (clips.body) {
      const bodyT = Math.min(this.time, clips.body.clip.stop)
      applyBoundClip(clips.body, bodyT + clips.body.clip.start)
    }
    if (clips.face) {
      const faceT = Math.min(this.time, clips.face.clip.stop)
      applyBoundClip(clips.face, faceT + clips.face.clip.start)
    }
  }

  scrubTo(phase: MotionPhase, targetTime: number): void {
    if (phase === 'rest') {
      this.restPose()
      return
    }
    const resolvedPhase: MotionPhase =
      phase === 'intro' && !this.hasIntro && this.hasLoop
        ? 'loop'
        : phase === 'loop' && !this.hasLoop && this.hasIntro
          ? 'intro'
          : phase
    this.phase = resolvedPhase
    const maxT = this.durationOf(resolvedPhase)
    this.time = maxT > 0 ? THREE.MathUtils.clamp(targetTime, 0, maxT) : 0
    this.applyCurrentSample()
  }

  stepFrames(deltaFrames: number, fps = 60): void {
    const targetPhase: MotionPhase =
      this.phase === 'rest' ? (this.hasLoop ? 'loop' : 'intro') : this.phase
    const maxT = this.durationOf(targetPhase)
    const nextTime = maxT > 0 ? THREE.MathUtils.clamp(this.time + deltaFrames / fps, 0, maxT) : 0
    this.scrubTo(targetPhase, nextTime)
  }

  tick(dt: number): void {
    if (!this.rig) return
    if (this.phase === 'rest') {
      this.applyRestTransforms()
      return
    }
    const clips = this.phase === 'intro' ? this.intro : this.loop
    if (!clips) return

    this.time += dt * this.playbackRate
    const stop = this.durationOf(this.phase) || 1
    if (this.time >= stop) {
      if (this.phase === 'intro' && this.loop && !this.loopCurrentPhase) {
        this.phase = 'loop'
        this.time -= stop
        this.tick(0)
        return
      }
      this.time %= stop
    }

    this.applyCurrentSample()
  }
}
