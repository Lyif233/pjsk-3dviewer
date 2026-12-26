export interface Costume3dDirectoryListing {
  format: 'directory-listing'
  version: number
  published_version: string
  path: string
  directories: string[]
  files: Array<{
    name: string
    sha256: string
    extension: string
    size: number
    media_type: string
  }>
}

export interface Costume3dFile {
  sha256: string
  url: string
  source?: 'local' | 'cdn'
}

export interface Costume3dAssetMember {
  role: string
  sha256: string
  size: number
  extension: string
  media_type: string
}

export interface Costume3dAssetDocument {
  format: 'asset'
  version: number
  name: string
  form: string
  form_version: number
  fingerprint: string
  sources?: Array<{ bundle: string; path_id: string; class: string }>
  members: Costume3dAssetMember[]
  references?: string[]
  error?: { code: string; message: string }
}

export type Costume3dSlot = 'body' | 'hair' | 'head'
export type Costume3dHeadType =
  | 'head_only'
  | 'head_and_hair'
  | 'head_all'
  | 'head_front'
  | 'head_back'

export interface Costume3dPartModel {
  asset: string
  colors?: { color?: string; shadow?: string; value?: string }
  attach?: string
}

export interface Costume3dPart {
  costume3dId: number
  slot: Costume3dSlot
  costumeNumber?: number
  colorId: number
  colorName?: string
  name?: string
  headType?: Costume3dHeadType
  publishedAt?: number
  thumbnail?: string
  model?: Costume3dPartModel
  missing?: string[]
}

export interface Costume3dRole {
  characterId: number
  unit: string
  figure: string
  breastSize: string
  skin: { default: string; shadow1: string; shadow2?: string }
  defaultBody: number
  defaultHead: number
  defaultHair: number
  motions?: Record<string, string>
}

export interface Costume3dCatalog {
  format: 'costume-role'
  version: number
  role: Costume3dRole
  parts: Costume3dPart[]
  notAvailable: Array<[number, number]>
  defaultHairs: Record<string, number>
}

export interface Costume3dModels {
  body?: Costume3dPartModel
  face?: string
  accessory?: Costume3dPartModel
}

export interface Costume3dVariant {
  role: string
  characterId: number
  unit: string
  colorId: number
  body: number
  head: number
  hair: number
  alternativeHeads: number[]
  models: Costume3dModels
  missing?: string[]
}

export interface Costume3dCostume {
  format: 'costume'
  version: number
  costumeNumber: number
  name?: string
  variants: Costume3dVariant[]
}

export type Costume3dCurve =
  | { kind: 'streamed'; segments: Array<[number, number, number, number, number]> }
  | { kind: 'dense'; begin_time: number; sample_rate: number; samples: number[] }
  | { kind: 'constant'; value: number }

export type Costume3dClipCurve = Costume3dCurve & {
  path: number
  attribute: number
  class_id: number
  script: string | null
  custom_type: number
  component: number
}

export interface Costume3dClip {
  format: 'clip'
  version: number
  name: string
  sample_rate: number
  start_time: number
  stop_time: number
  loop: boolean
  curves: Costume3dClipCurve[]
  events: Array<{ time: number; function: string; data: string; float: number; int: number }>
}

export type Costume3dRef = { $ref: { node?: string; component?: number; class?: string } } | null

export interface Costume3dComponent {
  class: string
  script: string | null
  node: string
  enabled: boolean
  fields: Record<string, unknown>
}

export interface Costume3dComponents {
  format: 'components'
  version: number
  components: Costume3dComponent[]
}

export interface Costume3dAccessoryTransform {
  pos: [number, number, number]
  rot: [number, number, number]
  scale: [number, number, number]
}

export interface Costume3dOptionalTransformController {
  node: string
  enabled: boolean
  transforms: Record<string, Costume3dAccessoryTransform>
}

export interface Costume3dOptionalTransformDocument {
  format: 'costume-optional-transform'
  version: number
  controllers: Costume3dOptionalTransformController[]
}

export interface ICostumePart {
  colorId: number
  colorName: string
  assetbundleName: string
}

export interface ICostumeExtraPart {
  characterId: number
  partType: string
  variants: ICostumePart[]
}

export interface ICostumeInfo {
  costumeNumber: number
  name: string
  costume3dType: string
  costume3dRarity: string
  designer: string
  partTypes: string[]
  characterIds: number[]
  gender: string
  parts: Record<string, ICostumePart[]>
  extraParts?: ICostumeExtraPart[]
  source: string
  publishedAt?: number
  archivePublishedAt?: number
}

export interface IMoeCostumeData {
  costumes: ICostumeInfo[]
}

export interface CostumeTranslations {
  name?: Record<string, string>
  colorName?: Record<string, string>
  designer?: Record<string, string>
}

export interface CachedBlobMeta {
  sha256: string
  ext: string
  bytes: number
  refCount: number
}

export interface CachedItemMeta {
  id: string
  kind: 'role-base' | 'costume' | 'hair' | 'head' | 'motion'
  server: string
  characterId: number
  unit: string
  targetId: number
  targetKey?: string
  label: string
  blobs: string[]
  files: string[]
  bytes: number
  savedAt: string
}

export interface CacheManifestSnapshot {
  version: 1
  updatedAt: string | null
  totalBytes: number
  blobs: Record<string, CachedBlobMeta>
  /** `<server>:<assetName>` -> relative file path under `cache/` */
  assets: Record<string, string>
  /** `<server>:<cid>-<unit>` -> sha256 of the `costume-role` JSON blob */
  roleBlobs: Record<string, string>
  /** Thumbnail key (`chara:<cid>`, `unit:<field>`, `<server>:<assetbundleName>`) -> relative file path under `cache/` */
  thumbnails: Record<string, string>
  /** Servers that have a local incremental `masterdata/<server>-costumes.json` file */
  masterdataServers: string[]
  hasTranslations: boolean
  items: Record<string, CachedItemMeta>
}
