import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { AssetResolver } from '@/lib/resolver/AssetResolver'
import { fetchUnlessStalled } from '@/lib/resolver/request'
import type {
  Costume3dAssetDocument,
  Costume3dComponent,
  Costume3dFile,
  Costume3dOptionalTransformDocument,
} from '@/types/costume3d'

/** 1x1 transparent PNG intercepting embedded GLB image URIs so textures load independently by sha256. */
const BLANK_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export interface ModelJson {
  images?: Array<{ uri?: string }>
}

export interface LoadedPart {
  asset: Costume3dAssetDocument
  model: GLTF
  json: ModelJson
  components: Costume3dComponent[]
  images: Array<Costume3dFile | null>
}

export function imageMembers(
  images: Array<{ uri?: string }>,
  memberLookup: (role: string) => Costume3dFile | null,
): Array<Costume3dFile | null> {
  return images.map((image) => {
    const idx = /^texture\/(\d+)\.\w+$/.exec(image.uri ?? '')?.[1]
    return idx == null ? null : memberLookup(`texture/${idx}`)
  })
}

/**
 * Master-slave skeleton stitching:
 * - `body` acts as master skeleton
 * - `face` SkinnedMeshes rebind shared bones to `body`'s bone instances
 * - `face`-unique non-mesh child nodes (`EX_*` hair bones, `a01`~`a10` mounts) graft under matching `body` parent bones
 */
export function attachFace(body: THREE.Object3D, face: THREE.Object3D): number {
  const bodyNodes = new Map<string, THREE.Object3D>()
  body.traverse((obj) => {
    if (obj !== body && !bodyNodes.has(obj.name)) {
      bodyNodes.set(obj.name, obj)
    }
  })

  face.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    const bones = mesh.skeleton.bones.map(
      (bone) => (bodyNodes.get(bone.name) as THREE.Bone | undefined) ?? bone,
    )
    mesh.bind(new THREE.Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix)
  })

  const moves: Array<[THREE.Object3D, THREE.Object3D]> = []
  face.traverse((obj) => {
    if (
      obj === face ||
      bodyNodes.has(obj.name) ||
      !obj.parent ||
      obj.parent === face ||
      (obj as THREE.Mesh).isMesh
    ) {
      return
    }
    const target = bodyNodes.get(obj.parent.name)
    if (target) moves.push([obj, target])
  })

  for (const [node, target] of moves) {
    target.add(node)
  }
  return moves.length
}

export function applyNodeVisibilityState(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const extras = obj.userData as { active?: boolean; enabled?: boolean }
    if (extras.active === false || extras.enabled === false) {
      obj.visible = false
    }
  })
}

export function disposeObjectGroup(group: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    if (!mesh.userData.isOutline) {
      geometries.add(mesh.geometry)
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      mat?.dispose()
    }
  })
  for (const geom of geometries) {
    geom.dispose()
  }
}

/** Extracts Unity `faceId` (e.g. `"01/0001"`) from a canonical face asset name. */
export function faceIdFromAsset(assetName: string | null | undefined): string | null {
  if (!assetName) return null
  const match = /\/face\/([^/]+\/[^/]+)\//.exec(assetName)
  if (!match) return null
  return match[1].replace(/_head_(?:all|front|back)$/i, '')
}

function resolveNodePath(root: THREE.Object3D, relPath: string): THREE.Object3D | null {
  if (!relPath) return root
  let current: THREE.Object3D | null = root
  for (const segment of relPath.split('/')) {
    if (!current) return null
    current = current.children.find((child) => child.name === segment) ?? null
  }
  return current
}

/** Applies per-face local transform offsets (`costume-optional-transform`) in glTF RH space. */
export function applyOptionalTransform(
  accessoryScene: THREE.Object3D,
  doc: Costume3dOptionalTransformDocument | null,
  faceId: string | null,
): void {
  if (!doc || !faceId) return
  const prefabRoot =
    accessoryScene.getObjectByName('optional') ?? accessoryScene.children[0] ?? accessoryScene
  const deg2rad = Math.PI / 180

  for (const ctrl of doc.controllers) {
    if (!ctrl.enabled) continue
    const entry = ctrl.transforms[faceId]
    if (!entry) continue
    const target = resolveNodePath(prefabRoot, ctrl.node)
    if (!target) continue
    target.position.set(-entry.pos[0], entry.pos[1], entry.pos[2])
    const eulerUnity = new THREE.Euler(
      entry.rot[0] * deg2rad,
      entry.rot[1] * deg2rad,
      entry.rot[2] * deg2rad,
      'YXZ',
    )
    const qUnity = new THREE.Quaternion().setFromEuler(eulerUnity)
    target.quaternion.set(qUnity.x, -qUnity.y, -qUnity.z, qUnity.w)
    target.scale.set(Math.abs(entry.scale[0]), Math.abs(entry.scale[1]), Math.abs(entry.scale[2]))
  }
}

const MODEL_BYTES_CACHE_LIMIT = 16
const modelBytesCache = new Map<string, Promise<ArrayBuffer>>()

function fetchModelBytes(url: string, cacheKey?: string): Promise<ArrayBuffer> {
  const key = cacheKey || url
  let pending = modelBytesCache.get(key)
  if (pending) {
    modelBytesCache.delete(key)
    modelBytesCache.set(key, pending)
    return pending
  }
  pending = fetchUnlessStalled(url).then((res) => {
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res.arrayBuffer()
  })
  pending.catch(() => {
    if (modelBytesCache.get(key) === pending) {
      modelBytesCache.delete(key)
    }
  })
  modelBytesCache.set(key, pending)
  while (modelBytesCache.size > MODEL_BYTES_CACHE_LIMIT) {
    const oldest = modelBytesCache.keys().next().value
    if (!oldest || oldest === key) break
    modelBytesCache.delete(oldest)
  }
  return pending
}

export async function loadModelGlb(url: string, sha256?: string): Promise<GLTF> {
  const bytes = await fetchModelBytes(url, sha256)
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((requested) => (requested === url ? url : BLANK_IMAGE))
  return new GLTFLoader(manager).parseAsync(bytes, THREE.LoaderUtils.extractUrlBase(url))
}

export async function loadPart(resolver: AssetResolver, assetName: string): Promise<LoadedPart> {
  const asset = await resolver.loadAsset(assetName)
  const modelFile = resolver.member(asset, 'model')
  const [model, componentsDoc] = await Promise.all([
    loadModelGlb(modelFile.url, modelFile.sha256),
    resolver.loadComponents(asset),
  ])
  applyNodeVisibilityState(model.scene)
  const json = model.parser.json as ModelJson
  return {
    asset,
    model,
    json,
    components: componentsDoc.components,
    images: imageMembers(json.images ?? [], (role) => resolver.file(asset, role)),
  }
}
