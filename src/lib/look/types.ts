import type { Costume3dServer } from '@/lib/config'

/**
 * Pure selection state decoupled from Three.js (Architecture Contract #2: LookState).
 */
export interface Costume3dSelection {
  server: Costume3dServer
  characterId: number
  unit: string
  costumeNumber: number
  colorId: number
  /** `null` = follow costume default hair */
  hair: number | null
  /** `0` = no head accessory; `null` = follow costume default head */
  head: number | null
}

export interface ResolvedPartRef {
  assetName: string
  colorTextures?: Readonly<Record<string, string>>
  attachNode?: string
  optionalTransformAsset?: string
}

export interface ResolvedLook {
  selection: Costume3dSelection
  figure: string
  skin: {
    default: string
    shadow1: string
  }
  body: ResolvedPartRef
  face: ResolvedPartRef
  accessory: ResolvedPartRef | null
  notice?: string
}
