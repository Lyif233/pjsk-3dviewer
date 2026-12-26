import { COSTUME3D_SERVERS, DEFAULT_SERVER, type Costume3dServer } from '@/lib/config'
import type {
  Costume3dCatalog,
  Costume3dCostume,
  Costume3dPart,
  Costume3dPartModel,
  Costume3dVariant,
} from '@/types/costume3d'
import type {
  Costume3dSelection,
  HeadGroup,
  LookOverrides,
  ResolvedLook,
  RoleCostume,
} from './types'

const LAST_ROLE_STORAGE_KEY = 'pjsk3d:lastRole'

export const costumeNumberOf = (part: Costume3dPart): number => part.costumeNumber ?? 0
const colorNameOf = (part: Costume3dPart): string => part.colorName ?? ''
const nameOf = (part: Costume3dPart): string => part.name ?? ''

export function released(publishedAt: number | null | undefined, now: number): boolean {
  return publishedAt != null && publishedAt <= now
}

export function showable(variant: Costume3dVariant): boolean {
  return !variant.missing?.length && Boolean(variant.models.body && variant.models.face)
}

/**
 * Costumes wearable by a role (`costumeNumber > 0`), newest first.
 */
export function roleCostumes(catalog: Costume3dCatalog): RoleCostume[] {
  const byNumber = new Map<number, RoleCostume>()
  for (const part of catalog.parts) {
    const costumeNumber = costumeNumberOf(part)
    if (part.slot !== 'body' || costumeNumber === 0 || !part.model) continue
    let costume = byNumber.get(costumeNumber)
    if (!costume) {
      costume = { costumeNumber, name: nameOf(part), publishedAt: null, colors: [] }
      byNumber.set(costumeNumber, costume)
    }
    if (
      part.publishedAt != null &&
      (costume.publishedAt == null || part.publishedAt < costume.publishedAt)
    ) {
      costume.publishedAt = part.publishedAt
    }
    if (!costume.colors.some((c) => c.colorId === part.colorId)) {
      costume.colors.push({ colorId: part.colorId, colorName: colorNameOf(part) })
    }
  }
  const list = [...byNumber.values()]
  for (const costume of list) {
    costume.colors.sort((a, b) => a.colorId - b.colorId)
  }
  return list.sort(
    (a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || b.costumeNumber - a.costumeNumber,
  )
}

const newestFirst = (a: Costume3dPart, b: Costume3dPart) =>
  (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || costumeNumberOf(b) - costumeNumberOf(a)

/**
 * Hairs a role can pick: default hair (`costumeNumber === 0`) first, then newest first.
 */
export function hairOptions(catalog: Costume3dCatalog): Costume3dPart[] {
  return catalog.parts
    .filter((part) => part.slot === 'hair' && Boolean(part.model))
    .sort((a, b) =>
      costumeNumberOf(a) === 0 ? -1 : costumeNumberOf(b) === 0 ? 1 : newestFirst(a, b),
    )
}

/**
 * Head accessories / full-head items grouped by `${costumeNumber}:${headType}`, newest first.
 */
export function headGroups(catalog: Pick<Costume3dCatalog, 'parts'>): HeadGroup[] {
  const groups = new Map<string, HeadGroup>()
  for (const part of catalog.parts) {
    if (part.slot !== 'head' || !part.model) continue
    const costumeNumber = costumeNumberOf(part)
    const key = `${costumeNumber}:${part.headType ?? ''}`
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        costumeNumber,
        name: nameOf(part),
        headType: part.headType,
        publishedAt: null,
        parts: [],
      }
      groups.set(key, group)
    }
    if (
      part.publishedAt != null &&
      (group.publishedAt == null || part.publishedAt < group.publishedAt)
    ) {
      group.publishedAt = part.publishedAt
    }
    if (!group.parts.some((other) => other.colorId === part.colorId)) {
      group.parts.push(part)
    }
  }
  const list = [...groups.values()]
  for (const group of list) {
    group.parts.sort((a, b) => a.colorId - b.colorId)
  }
  return list.sort(
    (a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || b.costumeNumber - a.costumeNumber,
  )
}

export function blocked(
  catalog: Costume3dCatalog,
  head: Costume3dPart | null | undefined,
  hair: Costume3dPart | null | undefined,
): boolean {
  if (!head || !hair) return false
  return catalog.notAvailable.some(
    ([headId, hairId]) => headId === head.costume3dId && hairId === hair.costume3dId,
  )
}

export function partById(
  catalog: Costume3dCatalog,
  id: number | null | undefined,
): Costume3dPart | null {
  if (!id) return null
  return catalog.parts.find((part) => part.costume3dId === id) ?? null
}

export function hairById(
  catalog: Costume3dCatalog,
  id: number | null | undefined,
): Costume3dPart | null {
  if (!id) return null
  return catalog.parts.find((part) => part.slot === 'hair' && part.costume3dId === id) ?? null
}

function wornPart(
  catalog: Costume3dCatalog,
  variant: Costume3dVariant,
  slot: Costume3dPart['slot'],
): Costume3dPart | null {
  const id = slot === 'body' ? variant.body : slot === 'head' ? variant.head : variant.hair
  return partById(catalog, id)
}

function accessoryOf(variant: Costume3dVariant): ResolvedLook['accessory'] {
  const model = variant.models.accessory
  return model && variant.head !== 0 ? { model, attach: model.attach ?? null } : null
}

export function costumeVariant(
  costume: Costume3dCostume,
  catalog: Costume3dCatalog,
  colorId: number,
): Costume3dVariant | null {
  const { characterId, unit } = catalog.role
  const roleAssetName = `costume/role/${characterId}-${unit}`
  const owns = costume.variants.filter(
    (entry) =>
      entry.role === roleAssetName || (entry.characterId === characterId && entry.unit === unit),
  )
  return owns.find((entry) => entry.colorId === colorId) ?? owns[0] ?? null
}

export function defaultLook(
  variant: Costume3dVariant,
  catalog?: Costume3dCatalog | null,
): ResolvedLook {
  const head = catalog ? wornPart(catalog, variant, 'head') : null
  const fullHead = head?.headType === 'head_and_hair'
  return {
    body: variant.models.body as Costume3dPartModel,
    face: variant.models.face ?? null,
    fullHead,
    accessory: fullHead ? null : accessoryOf(variant),
    head: head?.model ? head : null,
    hair: fullHead || !catalog ? null : wornPart(catalog, variant, 'hair'),
    hairReplaced: null,
    hairIgnored: false,
    notice: null,
  }
}

/**
 * Pure look resolution implementing Section 4.1 game-authentic rules:
 * - `head_and_hair` full-head modeling replaces both face & hair
 * - `defaultHairs` auto-pairs default hair when a head accessory is picked without manual hair
 * - `notAvailable` falls back to the head's default hair (or first compatible hair) with a notice
 */
export function resolveLook(
  variant: Costume3dVariant,
  catalog: Costume3dCatalog | null | undefined,
  overrides: LookOverrides,
): ResolvedLook {
  const asGiven = defaultLook(variant, catalog)
  if (!catalog || (overrides.head == null && overrides.hair == null)) {
    return asGiven
  }

  const pickedHead = overrides.head ? partById(catalog, overrides.head) : null
  const validHead = pickedHead && catalog.parts.includes(pickedHead) ? pickedHead : null
  const pickedHair = hairById(catalog, overrides.hair)
  const validHair = pickedHair && catalog.parts.includes(pickedHair) ? pickedHair : null

  if (!validHead && !validHair && overrides.head !== 0) {
    return asGiven
  }

  if (validHead?.headType === 'head_and_hair' && validHead.model) {
    const hairIgnored = validHair != null
    return {
      ...asGiven,
      face: validHead.model.asset,
      accessory: null,
      head: validHead,
      hair: null,
      fullHead: true,
      hairReplaced: null,
      hairIgnored,
      notice: hairIgnored
        ? `当前头饰「${validHead.name || '整头造型'}」为整头造型，已自动隐藏独立发型选择`
        : null,
    }
  }

  const defaultHairOf = (headPart: Costume3dPart | null): Costume3dPart | null => {
    if (!headPart) return null
    const pairedId = catalog.defaultHairs[String(headPart.costume3dId)]
    return pairedId ? partById(catalog, pairedId) : null
  }

  const wornHead =
    overrides.head === 0
      ? null
      : overrides.head != null
        ? validHead
        : variant.head
          ? asGiven.head
          : null

  const fallbackHair = hairOptions(catalog)[0] ?? null
  let wornHair =
    overrides.hair != null
      ? validHair
      : overrides.head === 0
        ? (asGiven.hair ?? fallbackHair)
        : (overrides.head != null ? defaultHairOf(wornHead) : null) ?? asGiven.hair ?? fallbackHair

  let effectiveHead = wornHead
  let hairReplaced: Costume3dPart | null = null
  let notice: string | null = null

  if (effectiveHead && overrides.hair == null && blocked(catalog, effectiveHead, wornHair)) {
    wornHair = asGiven.hair ?? fallbackHair
  }

  if (blocked(catalog, effectiveHead, wornHair)) {
    hairReplaced = wornHair
    wornHair =
      defaultHairOf(effectiveHead) ??
      hairOptions(catalog).find((other) => !blocked(catalog, effectiveHead, other)) ??
      fallbackHair

    if (blocked(catalog, effectiveHead, wornHair)) {
      effectiveHead = null
      hairReplaced = null
    } else if (hairReplaced) {
      notice = `头饰「${effectiveHead?.name || '所选头饰'}」与发型「${hairReplaced.name || '所选发型'}」存在穿模冲突，已自动切换为配套发型「${wornHair?.name || '默认'}」`
    }
  }

  const accessory = !effectiveHead?.model
    ? null
    : effectiveHead === asGiven.head
      ? asGiven.accessory
      : { model: effectiveHead.model, attach: effectiveHead.model.attach ?? null }

  return {
    ...asGiven,
    face: wornHair?.model?.asset ?? asGiven.face,
    accessory,
    head: effectiveHead?.model ? effectiveHead : null,
    hair: wornHair,
    fullHead: false,
    hairReplaced,
    hairIgnored: false,
    notice,
  }
}

export function parseSelectionFromSearch(
  params: URLSearchParams,
): Partial<Costume3dSelection> {
  const intParam = (name: string, min: number): number | undefined => {
    const raw = params.get(name)
    if (raw == null || !/^\d+$/.test(raw)) return undefined
    const value = Number(raw)
    return Number.isSafeInteger(value) && value >= min ? value : undefined
  }
  const rawServer = params.get('server')?.trim().toLowerCase()
  const server = COSTUME3D_SERVERS.find((s) => s === rawServer)
  const unit = params.get('u')?.trim()

  return {
    ...(server ? { server } : {}),
    ...(intParam('ch', 1) != null ? { characterId: intParam('ch', 1) } : {}),
    ...(unit && /^[a-z_]+$/.test(unit) ? { unit } : {}),
    ...(intParam('c', 1) != null ? { costumeNumber: intParam('c', 1) } : {}),
    ...(intParam('col', 1) != null ? { colorId: intParam('col', 1) } : {}),
    ...(intParam('hair', 1) != null ? { hair: intParam('hair', 1)! } : {}),
    ...(intParam('head', 0) != null ? { head: intParam('head', 0)! } : {}),
  }
}

export function selectionToSearchParams(
  selection: Costume3dSelection,
  defaultServer: Costume3dServer = DEFAULT_SERVER,
): URLSearchParams {
  const params = new URLSearchParams()
  if (selection.server !== defaultServer) params.set('server', selection.server)
  params.set('ch', String(selection.characterId))
  params.set('u', selection.unit)
  params.set('c', String(selection.costumeNumber))
  if (selection.colorId !== 1) params.set('col', String(selection.colorId))
  if (selection.hair != null) params.set('hair', String(selection.hair))
  if (selection.head != null) params.set('head', String(selection.head))
  return params
}

export function cascadeSelectCharacter(
  prev: Partial<Costume3dSelection>,
  characterId: number,
): Partial<Costume3dSelection> {
  return {
    ...prev,
    characterId,
    unit: undefined,
    hair: null,
    head: null,
  }
}

export function cascadeSelectUnit(
  prev: Partial<Costume3dSelection>,
  characterId: number,
  unit: string,
): Partial<Costume3dSelection> {
  return {
    ...prev,
    characterId,
    unit,
    hair: null,
    head: null,
  }
}

export function cascadeSelectCostume(
  prev: Partial<Costume3dSelection>,
  costumeNumber: number,
  colorId?: number,
): Partial<Costume3dSelection> {
  return {
    ...prev,
    costumeNumber,
    ...(colorId != null ? { colorId } : {}),
  }
}

export function readLastRole(): { characterId: number; unit: string } | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_ROLE_STORAGE_KEY) ?? 'null') as {
      characterId?: unknown
      unit?: unknown
    } | null
    if (
      parsed &&
      typeof parsed.characterId === 'number' &&
      parsed.characterId >= 1 &&
      parsed.characterId <= 26 &&
      typeof parsed.unit === 'string'
    ) {
      return { characterId: parsed.characterId, unit: parsed.unit }
    }
    return null
  } catch {
    return null
  }
}

export function saveLastRole(role: { characterId: number; unit: string }): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LAST_ROLE_STORAGE_KEY, JSON.stringify(role))
  } catch {
    // Ignore storage quota / private mode errors
  }
}
