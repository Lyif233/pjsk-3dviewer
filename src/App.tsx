import { Database, Filter, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CacheManagerModal } from '@/components/CacheManagerModal'
import { CharacterPicker } from '@/components/CharacterPicker'
import { StageViewport } from '@/components/StageViewport'
import { WardrobePanel, type WardrobeTab } from '@/components/WardrobePanel'
import {
  getCharacterName,
  getHomeUnit,
  getUnitColor,
  getUnitDisplayName,
  UNITS,
} from '@/lib/characters'
import {
  COSTUME3D_SERVERS,
  DEFAULT_SERVER,
  SERVER_LABELS,
  type AssetLine,
  type Costume3dServer,
} from '@/lib/config'
import {
  loadCostumeMasterdata,
  loadCostumeTranslations,
  translateColorName,
  translateCostumeName,
} from '@/lib/data/masterdata'
import { formatBytes } from '@/lib/format'
import {
  cascadeSelectCharacter,
  cascadeSelectCostume,
  cascadeSelectUnit,
  costumeVariant,
  hairById,
  hairOptions,
  headGroups,
  parseSelectionFromSearch,
  readLastRole,
  released,
  resolveLook,
  roleCostumes,
  saveLastRole,
  selectionToSearchParams,
  showable,
} from '@/lib/look/look'
import type { Costume3dSelection } from '@/lib/look/types'
import { AssetResolver, type RoleRef } from '@/lib/resolver/AssetResolver'
import type { StageShowRequest } from '@/lib/stage/StageController'
import type {
  CachedItemMeta,
  CacheManifestSnapshot,
  Costume3dCatalog,
  Costume3dCostume,
  CostumeTranslations,
  ICostumeInfo,
} from '@/types/costume3d'

type ExtendedManifest = CacheManifestSnapshot & { cacheDir?: string }

interface ActiveCacheJob {
  jobId: string
  completedFiles: number
  totalFiles: number
  targetKeys: string[]
}

type SaveTargetInput =
  | { kind: 'costume'; costumeNumber: number }
  | { kind: 'hair'; costume3dId: number }
  | { kind: 'head'; headGroupKey: string }

export default function App() {
  const [initialParams] = useState(() =>
    parseSelectionFromSearch(new URLSearchParams(window.location.search)),
  )
  const [server, setServer] = useState<Costume3dServer>(initialParams.server ?? DEFAULT_SERVER)
  const [line, setLine] = useState<AssetLine>('main')
  const [want, setWant] = useState<Partial<Costume3dSelection>>(initialParams)
  const [tab, setTab] = useState<WardrobeTab>('costume')

  const [manifest, setManifest] = useState<ExtendedManifest | null>(null)
  const [localApiAvailable, setLocalApiAvailable] = useState(true)
  const [cachedOnly, setCachedOnly] = useState(false)
  const [offlineDetected, setOfflineDetected] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [activeJobs, setActiveJobs] = useState<Record<string, ActiveCacheJob>>({})

  const serverKey = `${server}:${line}`
  const [bootEntry, setBootEntry] = useState<{
    key: string
    roles: RoleRef[]
    error: string | null
    master: Map<number, ICostumeInfo>
    translations: CostumeTranslations | null
  } | null>(null)

  const [catalogEntry, setCatalogEntry] = useState<{
    key: string
    catalog: Costume3dCatalog
  } | null>(null)

  const [costumeEntry, setCostumeEntry] = useState<{
    key: string
    doc: Costume3dCostume
  } | null>(null)

  const [nowMs] = useState(() => Date.now())

  // Resolver instance per (server, line)
  const resolver = useMemo(() => new AssetResolver({ server, line }), [server, line])
  const manifestRef = useRef<ExtendedManifest | null>(null)

  useEffect(() => {
    manifestRef.current = manifest
    resolver.updateManifest(manifest)
  }, [manifest, resolver])

  useEffect(() => {
    resolver.setOfflineOnly(offlineDetected)
  }, [offlineDetected, resolver])

  // 1. Local cache manifest refresh helper
  const refreshManifest = useCallback(async (): Promise<ExtendedManifest | null> => {
    try {
      const res = await fetch('/api/cache/manifest')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as ExtendedManifest
      manifestRef.current = data
      setManifest(data)
      setLocalApiAvailable(true)
      return data
    } catch {
      setLocalApiAvailable(false)
      return null
    }
  }, [])

  // 2. Boot roles + masterdata + translations whenever (server, line) changes
  useEffect(() => {
    let cancelled = false

    ;(async () => {
      const latestManifest = manifestRef.current ?? (await refreshManifest())
      if (cancelled) return
      resolver.updateManifest(latestManifest)
      resolver.setOfflineOnly(false)

      try {
        const { roles, offlineFallback } = await resolver.openRoles()
        if (cancelled) return
        setOfflineDetected(offlineFallback)
        if (offlineFallback) {
          resolver.setOfflineOnly(true)
          setCachedOnly(true)
        }

        const [master, trans] = await Promise.all([
          loadCostumeMasterdata({
            server,
            line,
            manifest: latestManifest,
            offlineOnly: offlineFallback,
          }),
          loadCostumeTranslations({
            manifest: latestManifest,
            offlineOnly: offlineFallback,
          }),
        ])
        if (cancelled) return
        setBootEntry({
          key: serverKey,
          roles,
          error: null,
          master,
          translations: trans,
        })
      } catch (err) {
        if (cancelled) return
        setBootEntry({
          key: serverKey,
          roles: [],
          error: err instanceof Error ? err.message : String(err),
          master: new Map(),
          translations: null,
        })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [resolver, server, line, serverKey, refreshManifest])

  const rolesLoading = bootEntry?.key !== serverKey
  const allRoles = useMemo(
    () => (bootEntry?.key === serverKey ? bootEntry.roles : []),
    [bootEntry, serverKey],
  )
  const rolesError = bootEntry?.key === serverKey ? bootEntry.error : null
  const costumeMaster = useMemo(
    () => (bootEntry?.key === serverKey ? bootEntry.master : new Map<number, ICostumeInfo>()),
    [bootEntry, serverKey],
  )
  const translations = bootEntry?.key === serverKey ? bootEntry.translations : null

  // Cached character IDs & role stems for current server
  const cachedRoleStems = useMemo(() => {
    const set = new Set<string>()
    if (!manifest) return set
    for (const item of Object.values(manifest.items)) {
      if (item.server === server && item.kind !== 'role-base') {
        set.add(`${item.characterId}-${item.unit}`)
      }
    }
    return set
  }, [manifest, server])

  const cachedCharIds = useMemo(() => {
    const set = new Set<number>()
    if (!manifest) return set
    for (const item of Object.values(manifest.items)) {
      if (item.server === server && item.kind !== 'role-base') {
        set.add(item.characterId)
      }
    }
    return set
  }, [manifest, server])

  const effectiveRoles = useMemo(() => {
    if (!cachedOnly) return allRoles
    return allRoles.filter((r) => cachedRoleStems.has(`${r.characterId}-${r.unit}`))
  }, [allRoles, cachedOnly, cachedRoleStems])

  // Active role resolution
  const activeRole = useMemo<RoleRef | null>(() => {
    if (!effectiveRoles.length) return null
    const saved = initialParams.characterId == null ? readLastRole() : null
    const targetCharId = want.characterId ?? saved?.characterId ?? 21
    const targetUnit = want.unit ?? (want.characterId == null ? saved?.unit : undefined)

    const charMatches = effectiveRoles.filter((r) => r.characterId === targetCharId)
    const pool = charMatches.length > 0 ? charMatches : effectiveRoles
    return (
      pool.find((r) => r.unit === targetUnit) ??
      pool.find((r) => r.unit === getHomeUnit(r.characterId)) ??
      pool[0]
    )
  }, [effectiveRoles, want.characterId, want.unit, initialParams.characterId])

  const activeRoleKey = activeRole ? `${serverKey}:${activeRole.characterId}-${activeRole.unit}` : null

  // Load role catalog whenever activeRoleKey changes
  useEffect(() => {
    if (!activeRole || !activeRoleKey) return
    let cancelled = false
    resolver
      .loadRoleCatalog(activeRole)
      .then((cat) => {
        if (!cancelled) setCatalogEntry({ key: activeRoleKey, catalog: cat })
      })
      .catch((err) => {
        console.warn('Failed to load role catalog:', err)
      })
    return () => {
      cancelled = true
    }
  }, [resolver, activeRole, activeRoleKey])

  const catalog = catalogEntry?.key === activeRoleKey ? catalogEntry.catalog : null

  const rolePrefix = activeRole ? `${server}:${activeRole.characterId}-${activeRole.unit}` : ''

  // Wardrobe lists (filtered by released date + `cachedOnly` when enabled)
  const costumes = useMemo(() => {
    if (!catalog) return []
    const base = roleCostumes(catalog)
      .filter((c) => released(c.publishedAt, nowMs) || c.publishedAt == null)
      .map((costume) => {
        const info = costumeMaster.get(costume.costumeNumber)
        if (!info || costume.colors.every((col) => col.colorName)) return costume
        const named = Object.values(info.parts ?? {}).flat()
        return {
          ...costume,
          colors: costume.colors.map((col) => ({
            ...col,
            colorName:
              col.colorName || named.find((p) => p.colorId === col.colorId)?.colorName || '',
          })),
        }
      })

    if (!cachedOnly) return base
    return base.filter((c) => Boolean(manifest?.items[`costume:${rolePrefix}:${c.costumeNumber}`]))
  }, [catalog, costumeMaster, nowMs, cachedOnly, manifest, rolePrefix])

  const hairs = useMemo(() => {
    if (!catalog) return []
    const all = hairOptions(catalog)
    if (!cachedOnly) return all
    return all.filter((h) => {
      const cNum = h.costumeNumber ?? 0
      if (cNum === 0) return Boolean(manifest?.items[`role-base:${rolePrefix}`])
      return (
        Boolean(manifest?.items[`hair:${rolePrefix}:${h.costume3dId}`]) ||
        Boolean(manifest?.items[`costume:${rolePrefix}:${cNum}`])
      )
    })
  }, [catalog, cachedOnly, manifest, rolePrefix])

  const heads = useMemo(() => {
    if (!catalog) return []
    const all = headGroups(catalog)
    if (!cachedOnly) return all
    return all.filter(
      (g) =>
        Boolean(manifest?.items[`head:${rolePrefix}:${g.key}`]) ||
        (g.costumeNumber > 0 && Boolean(manifest?.items[`costume:${rolePrefix}:${g.costumeNumber}`])),
    )
  }, [catalog, cachedOnly, manifest, rolePrefix])

  const activeCostume = useMemo(
    () => costumes.find((c) => c.costumeNumber === want.costumeNumber) ?? costumes[0] ?? null,
    [costumes, want.costumeNumber],
  )

  const activeColorId = useMemo(() => {
    if (!activeCostume) return 1
    return activeCostume.colors.some((c) => c.colorId === want.colorId)
      ? (want.colorId as number)
      : (activeCostume.colors[0]?.colorId ?? 1)
  }, [activeCostume, want.colorId])

  const manualHairId = useMemo(() => {
    if (!catalog || want.hair == null) return null
    const found = hairById(catalog, want.hair)
    if (!found) return null
    if (cachedOnly && !hairs.some((h) => h.costume3dId === found.costume3dId)) return null
    return found.costume3dId
  }, [catalog, want.hair, cachedOnly, hairs])

  const manualHeadId = useMemo(() => {
    if (want.head === 0) return 0
    if (!catalog || want.head == null) return null
    const exists = catalog.parts.some((p) => p.slot === 'head' && p.costume3dId === want.head)
    if (!exists) return null
    if (cachedOnly && !heads.some((g) => g.parts.some((p) => p.costume3dId === want.head))) {
      return null
    }
    return want.head
  }, [catalog, want.head, cachedOnly, heads])

  const activeCostumeKey = activeCostume ? `${serverKey}:${activeCostume.costumeNumber}` : null

  // Load costume document whenever activeCostumeKey changes
  useEffect(() => {
    if (!activeCostume || !activeCostumeKey) return
    let cancelled = false
    resolver
      .loadCostume(activeCostume.costumeNumber)
      .then((doc) => {
        if (!cancelled) setCostumeEntry({ key: activeCostumeKey, doc })
      })
      .catch((err) => {
        console.warn('Failed to load costume doc:', err)
      })
    return () => {
      cancelled = true
    }
  }, [resolver, activeCostume, activeCostumeKey])

  const costumeDoc = costumeEntry?.key === activeCostumeKey ? costumeEntry.doc : null

  const activeVariant = useMemo(() => {
    if (!costumeDoc || !catalog || costumeDoc.costumeNumber !== activeCostume?.costumeNumber) {
      return null
    }
    const v = costumeVariant(costumeDoc, catalog, activeColorId)
    return v && showable(v) ? v : null
  }, [costumeDoc, catalog, activeCostume, activeColorId])

  const look = useMemo(() => {
    if (!activeVariant || !catalog) return null
    return resolveLook(activeVariant, catalog, { hair: manualHairId, head: manualHeadId })
  }, [activeVariant, catalog, manualHairId, manualHeadId])

  // URL query sync + localStorage lastRole persistence
  useEffect(() => {
    if (!activeRole || !activeCostume) return
    const selection: Costume3dSelection = {
      server,
      characterId: activeRole.characterId,
      unit: activeRole.unit,
      costumeNumber: activeCostume.costumeNumber,
      colorId: activeColorId,
      hair: manualHairId,
      head: manualHeadId,
    }
    const search = selectionToSearchParams(selection).toString()
    const nextUrl = search ? `${window.location.pathname}?${search}` : window.location.pathname
    window.history.replaceState(null, '', nextUrl)
    saveLastRole(activeRole)
  }, [server, activeRole, activeCostume, activeColorId, manualHairId, manualHeadId])

  // Stage request & deterministic key
  const stageRequestKey = useMemo(() => {
    if (!look || !catalog) return null
    return [
      server,
      line,
      look.body.asset,
      look.body.colors?.color ?? '',
      look.body.colors?.shadow ?? '',
      look.body.colors?.value ?? '',
      look.face ?? '',
      look.accessory?.model.asset ?? '',
      look.accessory?.model.colors?.color ?? '',
      look.accessory?.attach ?? '',
      ...Object.values(catalog.role.motions ?? {}),
    ].join('|')
  }, [server, line, look, catalog])

  const stageRequest = useMemo<StageShowRequest | null>(() => {
    if (!look || !catalog || !stageRequestKey) return null
    return {
      resolver,
      body: look.body,
      face: look.face,
      accessory: look.accessory,
      motions: catalog.role.motions ?? {},
      skin: {
        default: catalog.role.skin.default,
        shadow1: catalog.role.skin.shadow1,
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageRequestKey, resolver])

  // Cache job polling loop
  useEffect(() => {
    const jobIds = Object.keys(activeJobs)
    if (jobIds.length === 0) return

    const timer = setInterval(async () => {
      for (const jobId of jobIds) {
        try {
          const res = await fetch(`/api/cache/job/${jobId}`)
          if (!res.ok) {
            setActiveJobs((prev) => {
              const copy = { ...prev }
              delete copy[jobId]
              return copy
            })
            continue
          }
          const data = (await res.json()) as {
            jobId: string
            status: 'running' | 'done' | 'error'
            completedFiles: number
            totalFiles: number
            targetKeys: string[]
            manifest?: ExtendedManifest
          }
          if (data.status === 'running') {
            setActiveJobs((prev) => ({
              ...prev,
              [jobId]: {
                jobId,
                completedFiles: data.completedFiles,
                totalFiles: data.totalFiles,
                targetKeys: data.targetKeys,
              },
            }))
          } else {
            if (data.manifest) {
              setManifest((prev) => ({ ...data.manifest!, cacheDir: prev?.cacheDir }))
            } else {
              void refreshManifest()
            }
            setActiveJobs((prev) => {
              const copy = { ...prev }
              delete copy[jobId]
              return copy
            })
          }
        } catch {
          // Ignore transient poll error
        }
      }
    }, 280)

    return () => clearInterval(timer)
  }, [activeJobs, refreshManifest])

  const startCacheSave = useCallback(
    async (targets: SaveTargetInput[]) => {
      if (!activeRole || !targets.length || !localApiAvailable) return
      try {
        const res = await fetch('/api/cache/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            server,
            line,
            characterId: activeRole.characterId,
            unit: activeRole.unit,
            targets,
          }),
        })
        if (!res.ok) return
        const job = (await res.json()) as ActiveCacheJob
        setActiveJobs((prev) => ({ ...prev, [job.jobId]: job }))
      } catch (err) {
        console.error('Failed to start cache job:', err)
      }
    },
    [activeRole, localApiAvailable, server, line],
  )

  const isCachedKey = useCallback(
    (key: string) => Boolean(manifest?.items[key]),
    [manifest],
  )

  const progressOfKey = useCallback(
    (key: string): number | null => {
      for (const job of Object.values(activeJobs)) {
        if (job.targetKeys.includes(key)) {
          return job.totalFiles > 0 ? job.completedFiles / job.totalFiles : 0.1
        }
      }
      return null
    },
    [activeJobs],
  )

  // Current look cache targets & status
  const manualHeadGroupKey = useMemo(() => {
    if (!catalog || manualHeadId == null || manualHeadId <= 0) return null
    const headPart = catalog.parts.find(
      (p) => p.slot === 'head' && p.costume3dId === manualHeadId,
    )
    return headPart ? `${headPart.costumeNumber ?? 0}:${headPart.headType ?? ''}` : null
  }, [catalog, manualHeadId])

  const currentLookTargets = useMemo<SaveTargetInput[]>(() => {
    if (!activeCostume) return []
    const list: SaveTargetInput[] = [
      { kind: 'costume', costumeNumber: activeCostume.costumeNumber },
    ]
    if (manualHairId != null) {
      const hairPart = catalog?.parts.find((p) => p.costume3dId === manualHairId)
      if ((hairPart?.costumeNumber ?? 0) > 0) {
        list.push({ kind: 'hair', costume3dId: manualHairId })
      }
    }
    if (manualHeadGroupKey) {
      list.push({ kind: 'head', headGroupKey: manualHeadGroupKey })
    }
    return list
  }, [activeCostume, manualHairId, manualHeadGroupKey, catalog])

  const currentLookTargetKeys = useMemo(() => {
    if (!rolePrefix) return []
    return currentLookTargets.map((t) => {
      if (t.kind === 'costume') return `costume:${rolePrefix}:${t.costumeNumber}`
      if (t.kind === 'hair') return `hair:${rolePrefix}:${t.costume3dId}`
      return `head:${rolePrefix}:${t.headGroupKey}`
    })
  }, [rolePrefix, currentLookTargets])

  const currentLookCached =
    currentLookTargetKeys.length > 0 && currentLookTargetKeys.every((k) => isCachedKey(k))

  const currentLookProgress = useMemo(() => {
    for (const k of currentLookTargetKeys) {
      const p = progressOfKey(k)
      if (p != null) return p
    }
    return null
  }, [currentLookTargetKeys, progressOfKey])

  // Cache item deletion handlers
  const handleRemoveCacheItem = useCallback(async (itemId: string) => {
    const res = await fetch('/api/cache/item', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId }),
    })
    if (res.ok) {
      setManifest((await res.json()) as ExtendedManifest)
    }
  }, [])

  const handleRemoveCharacterCache = useCallback(
    async (characterId: number, targetServer: string, unit: string) => {
      const res = await fetch('/api/cache/item', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ characterId, server: targetServer, unit }),
      })
      if (res.ok) {
        setManifest((await res.json()) as ExtendedManifest)
      }
    },
    [],
  )

  const handleTryCachedItem = useCallback((item: CachedItemMeta) => {
    if (COSTUME3D_SERVERS.includes(item.server as Costume3dServer)) {
      setServer(item.server as Costume3dServer)
    }
    if (item.kind === 'costume') {
      setWant({
        characterId: item.characterId,
        unit: item.unit,
        costumeNumber: item.targetId,
        colorId: 1,
        hair: null,
        head: null,
      })
      setTab('costume')
    } else if (item.kind === 'hair') {
      setWant((prev) => ({
        ...prev,
        characterId: item.characterId,
        unit: item.unit,
        hair: item.targetId,
      }))
      setTab('hair')
    } else if (item.kind === 'head') {
      setWant((prev) => ({
        ...prev,
        characterId: item.characterId,
        unit: item.unit,
        head: item.targetId,
      }))
      setTab('head')
    }
  }, [])

  // Display strings & metadata
  const availableCharIds = useMemo(
    () => new Set(effectiveRoles.map((r) => r.characterId)),
    [effectiveRoles],
  )

  const availableUnitsForChar = useMemo(() => {
    if (!activeRole) return []
    const home = getHomeUnit(activeRole.characterId)
    const unitOrder = (u: string) =>
      u === home ? -1 : UNITS.findIndex((entry) => entry.field === u)
    return effectiveRoles
      .filter((r) => r.characterId === activeRole.characterId)
      .map((r) => r.unit)
      .sort((a, b) => unitOrder(a) - unitOrder(b))
  }, [effectiveRoles, activeRole])

  const unitColor = activeRole ? getUnitColor(activeRole.unit) : '#33CCBB'
  const charName = activeRole ? getCharacterName(activeRole.characterId) : ''
  const unitName = activeRole ? getUnitDisplayName(activeRole.unit) : ''
  const characterTitle = activeRole
    ? availableUnitsForChar.length > 1
      ? `${charName} · ${unitName}`
      : charName
    : ''

  const rawCostumeName = activeCostume
    ? costumeMaster.get(activeCostume.costumeNumber)?.name || activeCostume.name
    : ''
  const costumeDisplayName = translateCostumeName(rawCostumeName, translations)
  const rawColorName =
    activeCostume?.colors.find((c) => c.colorId === activeColorId)?.colorName ?? ''
  const colorDisplayName = translateColorName(rawColorName, activeColorId, translations)
  const costumeSubtitle = activeCostume
    ? `${costumeDisplayName} · ${colorDisplayName}`
    : rolesLoading
      ? '正在连接数据源…'
      : ''

  const overrideTags = useMemo(() => {
    const tags: string[] = []
    if (look?.fullHead && look.head) {
      tags.push(`整头：${translateCostumeName(look.head.name, translations)}`)
    } else {
      if (manualHairId != null && look?.hair) {
        tags.push(`发型：${translateCostumeName(look.hair.name || '默认', translations)}`)
      }
      if (manualHeadId === 0) {
        tags.push('头饰：无')
      } else if (manualHeadId != null && look?.head) {
        tags.push(`头饰：${translateCostumeName(look.head.name, translations)}`)
      }
    }
    return tags
  }, [look, manualHairId, manualHeadId, translations])

  const cachedUserItemsCount = useMemo(() => {
    if (!manifest) return 0
    return Object.values(manifest.items).filter((i) => i.kind !== 'role-base').length
  }, [manifest])

  return (
    <div className="studio-shell">
      <header className="topbar" id="studio-topbar">
        <div className="topbar-brand">
          <h1>PJSK 本地 3D 角色查看器</h1>
          {offlineDetected && (
            <span className="offline-pill" id="offline-detected-badge">
              <WifiOff size={13} />
              离线模式
            </span>
          )}
        </div>

        <div className="topbar-controls">
          <select
            id="server-region-select"
            className="select-pill"
            aria-label="选择游戏区服"
            value={server}
            onChange={(e) => setServer(e.target.value as Costume3dServer)}
          >
            {COSTUME3D_SERVERS.map((s) => (
              <option key={s} value={s}>
                {SERVER_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            id="cdn-line-select"
            className="select-pill"
            aria-label="选择 CDN 线路"
            value={line}
            onChange={(e) => setLine(e.target.value as AssetLine)}
          >
            <option value="main">主线路 (pjsk.moe)</option>
            <option value="backup">备用线路 (EdgeOne)</option>
          </select>

          {localApiAvailable && (
            <>
              <button
                type="button"
                id="toggle-cached-only"
                className="top-btn"
                data-active={cachedOnly ? 'true' : undefined}
                aria-pressed={cachedOnly}
                onClick={() => setCachedOnly((v) => !v)}
                title="开启后角色与衣柜仅显示已保存到本地硬盘的离线内容"
              >
                <Filter size={14} />
                仅看已缓存
              </button>

              <button
                type="button"
                id="open-cache-manager-btn"
                className="top-btn"
                onClick={() => setDrawerOpen(true)}
              >
                <Database size={14} />
                缓存管理
                <span className="badge-count">
                  {cachedUserItemsCount > 0
                    ? `${cachedUserItemsCount} · ${formatBytes(manifest?.totalBytes ?? 0)}`
                    : '0 B'}
                </span>
              </button>
            </>
          )}
        </div>
      </header>

      <main className="workspace-grid" id="studio-workspace">
        <StageViewport
          request={stageRequest}
          requestKey={stageRequestKey}
          unitColor={unitColor}
          characterTitle={characterTitle}
          costumeSubtitle={costumeSubtitle}
          overrideTags={overrideTags}
          notice={look?.notice ?? rolesError}
          screenshotBaseName={`${charName}-${costumeDisplayName}-${colorDisplayName}`}
          currentLookCached={currentLookCached}
          currentLookProgress={currentLookProgress}
          canSaveCurrentLook={localApiAvailable && Boolean(activeRole && activeCostume)}
          onSaveCurrentLook={() => void startCacheSave(currentLookTargets)}
        />

        <aside className="wardrobe-pane" id="wardrobe-panel" aria-label="角色与衣柜选择">
          {cachedOnly && effectiveRoles.length === 0 && !rolesLoading ? (
            <div className="wardrobe-empty">
              <p>
                <strong>当前区服尚未缓存任何角色或服装</strong>
              </p>
              <p>请先关闭顶栏「仅看已缓存」开关浏览线上衣柜，点击任意卡片右上角下载图标即可保存至本地。</p>
              {!offlineDetected && (
                <button
                  type="button"
                  className="top-btn"
                  onClick={() => setCachedOnly(false)}
                >
                  退出仅看已缓存模式
                </button>
              )}
            </div>
          ) : (
            <>
              <CharacterPicker
                resolver={resolver}
                availableCharIds={availableCharIds}
                cachedCharIds={cachedCharIds}
                selectedCharId={activeRole?.characterId ?? 21}
                onSelectCharacter={(cid) => setWant((prev) => cascadeSelectCharacter(prev, cid))}
                availableUnitsForChar={availableUnitsForChar}
                selectedUnit={activeRole?.unit ?? 'piapro'}
                onSelectUnit={(u) =>
                  setWant((prev) =>
                    cascadeSelectUnit(prev, activeRole?.characterId ?? 21, u),
                  )
                }
              />

              <WardrobePanel
                resolver={resolver}
                catalog={catalog}
                costumeMaster={costumeMaster}
                translations={translations}
                unitColor={unitColor}
                tab={tab}
                onTabChange={setTab}
                costumes={costumes}
                hairs={hairs}
                heads={heads}
                selectedCostumeNumber={activeCostume?.costumeNumber ?? null}
                selectedColorId={activeColorId}
                manualHairId={manualHairId}
                manualHeadId={manualHeadId}
                look={look}
                onSelectCostume={(cNum, colId) =>
                  setWant((prev) => cascadeSelectCostume(prev, cNum, colId))
                }
                onSelectHair={(hairId) => setWant((prev) => ({ ...prev, hair: hairId }))}
                onSelectHead={(headId) => setWant((prev) => ({ ...prev, head: headId }))}
                isCachedKey={isCachedKey}
                progressOfKey={progressOfKey}
                onCacheCostume={(costumeNumber) =>
                  void startCacheSave([{ kind: 'costume', costumeNumber }])
                }
                onCacheHair={(costume3dId) =>
                  void startCacheSave([{ kind: 'hair', costume3dId }])
                }
                onCacheHead={(headGroupKey) =>
                  void startCacheSave([{ kind: 'head', headGroupKey }])
                }
              />
            </>
          )}
        </aside>
      </main>

      <footer className="credits-footer" id="studio-credits-footer">
        <span>
          3D 资源分发与引擎参考：
          <a href="https://pjsk.moe" target="_blank" rel="noreferrer">
            Moesekai (pjsk.moe)
          </a>{' '}
          · 游戏主数据与解包工具支持：Team-Haruki · 开源协议：GNU AGPL-3.0
        </span>
        <span>
          游戏原始美术与角色版权归 SEGA / Colorful Palette / Crypton Future Media 所有，本工具仅限本地学习与同人预览交流使用。
        </span>
      </footer>

      <CacheManagerModal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        manifest={manifest}
        resolver={resolver}
        onRemoveItem={(itemId) => void handleRemoveCacheItem(itemId)}
        onRemoveCharacter={(cid, srv, u) => void handleRemoveCharacterCache(cid, srv, u)}
        onTryItem={handleTryCachedItem}
      />
    </div>
  )
}
