import {
  METADATA_DOMAINS,
  TRANSLATION_COSTUMES_URL,
  type AssetLine,
  type Costume3dServer,
} from '@/lib/config'
import { fetchUnlessStalled } from '@/lib/resolver/request'
import type {
  CacheManifestSnapshot,
  CostumeTranslations,
  ICostumeInfo,
  IMoeCostumeData,
} from '@/types/costume3d'

const onlineMasterCache = new Map<string, Promise<Map<number, ICostumeInfo>>>()
let onlineTranslationCache: Promise<CostumeTranslations> | null = null

export async function loadCostumeMasterdata(options: {
  server: Costume3dServer
  line?: AssetLine
  manifest?: CacheManifestSnapshot | null
  offlineOnly?: boolean
}): Promise<Map<number, ICostumeInfo>> {
  const { server, line = 'main', manifest, offlineOnly = false } = options
  const merged = new Map<number, ICostumeInfo>()

  // 1. Load local incremental cached masterdata subset first if available
  if (manifest?.masterdataServers?.includes(server)) {
    try {
      const res = await fetchUnlessStalled(`/api/cache/file/masterdata/${server}-costumes.json`)
      if (res.ok) {
        const localData = (await res.json()) as Record<string, ICostumeInfo>
        for (const info of Object.values(localData)) {
          if (info && typeof info.costumeNumber === 'number') {
            merged.set(info.costumeNumber, info)
          }
        }
      }
    } catch {
      // Ignore transient local read error and continue
    }
  }

  if (offlineOnly) {
    return merged
  }

  // 2. Load online moe_costume.json and overlay (keeping local entries as fallback)
  const key = `${line}:${server}`
  let pending = onlineMasterCache.get(key)
  if (!pending) {
    const url = `${METADATA_DOMAINS[line]}/${server}/master/moe_costume.json`
    pending = fetchUnlessStalled(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status} ${url}`)
        const data = (await res.json()) as IMoeCostumeData
        return new Map((data.costumes ?? []).map((c) => [c.costumeNumber, c]))
      })
      .catch((err) => {
        onlineMasterCache.delete(key)
        throw err
      })
    onlineMasterCache.set(key, pending)
  }

  try {
    const onlineMap = await pending
    for (const [num, info] of onlineMap) {
      merged.set(num, info)
    }
  } catch {
    // Offline fallback: return whatever local cached subset was loaded
  }

  return merged
}

export async function loadCostumeTranslations(options: {
  manifest?: CacheManifestSnapshot | null
  offlineOnly?: boolean
}): Promise<CostumeTranslations> {
  const { manifest, offlineOnly = false } = options
  const merged: CostumeTranslations = { name: {}, colorName: {}, designer: {} }

  if (manifest?.hasTranslations) {
    try {
      const res = await fetchUnlessStalled('/api/cache/file/masterdata/zh-CN-translations.json')
      if (res.ok) {
        const local = (await res.json()) as CostumeTranslations
        Object.assign(merged.name!, local.name)
        Object.assign(merged.colorName!, local.colorName)
        Object.assign(merged.designer!, local.designer)
      }
    } catch {
      // Ignore and fall back
    }
  }

  if (offlineOnly) {
    return merged
  }

  if (!onlineTranslationCache) {
    onlineTranslationCache = fetchUnlessStalled(TRANSLATION_COSTUMES_URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status} ${TRANSLATION_COSTUMES_URL}`)
        return (await res.json()) as CostumeTranslations
      })
      .catch((err) => {
        onlineTranslationCache = null
        throw err
      })
  }

  try {
    const online = await onlineTranslationCache
    Object.assign(merged.name!, online.name)
    Object.assign(merged.colorName!, online.colorName)
    Object.assign(merged.designer!, online.designer)
  } catch {
    // Return local cached subset when offline
  }

  return merged
}

/**
 * Finds a part's 2D thumbnail `assetbundleName` from `moe_costume.json`:
 * character-specific `extraParts` first, then shared `parts`.
 */
export function getCostumeThumbnailName(
  info: ICostumeInfo | undefined,
  partType: string,
  colorId: number,
  characterId: number,
): string | null {
  if (!info) return null
  const shared = info.parts?.[partType]
  const extra = info.extraParts?.find(
    (part) => part.characterId === characterId && part.partType === partType,
  )?.variants
  const pick = (list: ICostumeInfo['parts'][string] | undefined) =>
    list?.find((p) => p.colorId === colorId) ?? list?.[0]
  return (pick(extra) ?? pick(shared))?.assetbundleName ?? null
}

export function translateCostumeName(
  rawName: string | undefined,
  translations: CostumeTranslations | null,
): string {
  if (!rawName) return ''
  const zh = translations?.name?.[rawName]
  return zh && zh.trim() ? zh : rawName
}

export function translateColorName(
  rawColorName: string | undefined,
  colorId: number,
  translations: CostumeTranslations | null,
): string {
  if (!rawColorName) return `配色 ${colorId}`
  const zh = translations?.colorName?.[rawColorName]
  return zh && zh.trim() ? zh : rawColorName
}
