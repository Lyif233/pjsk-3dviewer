import type { Costume3dServer } from '@/lib/config'
import type { Costume3dPart, Costume3dPartModel } from '@/types/costume3d'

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

export interface LookOverrides {
  hair: number | null
  head: number | null
}

export interface RoleCostume {
  costumeNumber: number
  name: string
  publishedAt: number | null
  colors: Array<{ colorId: number; colorName: string }>
}

export interface HeadGroup {
  key: string
  costumeNumber: number
  name: string
  headType: Costume3dPart['headType']
  publishedAt: number | null
  parts: Costume3dPart[]
}

export interface ResolvedLook {
  body: Costume3dPartModel
  /** Asset name of the face+hair `costume-model` (or `head_and_hair` full-head model) */
  face: string | null
  /** True when `headType === 'head_and_hair'` replaces both face and hair */
  fullHead: boolean
  accessory: { model: Costume3dPartModel; attach: string | null } | null
  head: Costume3dPart | null
  hair: Costume3dPart | null
  /** Non-null when selected hair conflicted with head (`notAvailable`) and fell back */
  hairReplaced: Costume3dPart | null
  /** True when manual hair override is hidden because a `head_and_hair` item is worn */
  hairIgnored: boolean
  notice: string | null
}
