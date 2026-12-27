import { Check, Clapperboard, Copy, Database, Filter, Shirt, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CacheManagerModal } from '@/components/CacheManagerModal'
import { CharacterPicker } from '@/components/CharacterPicker'
import { StageViewport } from '@/components/StageViewport'
import { StudioPanel } from '@/components/StudioPanel'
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
import { useMcpStageBridge } from '@/lib/mcp/useMcpStageBridge'
import { AssetResolver, type RoleRef } from '@/lib/resolver/AssetResolver'
import type {
  ActorMetadataSnapshot,
  StageController,
  StageShowRequest,
} from '@/lib/stage/StageController'
import { StudioHistoryStack, type CreativeSnapshot } from '@/lib/studio/history'
import { isPhysicsBoneName, stripPhysicsBoneOverrides } from '@/lib/studio/skeleton'
import {
  applyStudioPresetToState,
  buildStudioPresetDocument,
  createDefaultBackgroundState,
  createDefaultCameraState,
  createDefaultExpressionState,
  createDefaultLightingState,
  createDefaultPoseState,
  createDefaultStudioState,
  hasActiveStudioOverrides,
  loadSavedStudioPresets,
  saveSavedStudioPresets,
  type BoneOverride,
  type MotionSourceRef,
  type StoredStudioPresetEntry,
  type StudioPresetApplyOptions,
  type StudioPresetDocument,
  type StudioState,
  type StudioTab,
} from '@/lib/studio/types'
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
  | { kind: 'motion'; sourceCharacterId: number; sourceUnit: string }

type RightPanelMode = 'wardrobe' | 'studio'

function creativeSnapshotOf(state: StudioState): CreativeSnapshot {
  return {
    expression: state.expression,
    boneOverrides: state.pose.boneOverrides,
    physicsFrozen: state.pose.physicsFrozen,
    frozenSpringBaseline: state.pose.frozenSpringBaseline,
  }
}

function applyCreativeSnapshot(state: StudioState, snap: CreativeSnapshot): StudioState {
  return {
    ...state,
    expression: snap.expression,
    pose: {
      ...state.pose,
      boneOverrides: snap.boneOverrides,
      physicsFrozen: snap.physicsFrozen,
      frozenSpringBaseline: snap.frozenSpringBaseline,
    },
  }
}

export default function App() {
  const [initialParams] = useState(() =>
    parseSelectionFromSearch(new URLSearchParams(window.location.search)),
  )
  const [server, setServer] = useState<Costume3dServer>(initialParams.server ?? DEFAULT_SERVER)
  const [line, setLine] = useState<AssetLine>('main')
  const [want, setWant] = useState<Partial<Costume3dSelection>>(initialParams)
  const [tab, setTab] = useState<WardrobeTab>('costume')

  // Phase 2 Studio Mode UI & State
  const [panelMode, setPanelMode] = useState<RightPanelMode>('wardrobe')
  const [studioTab, setStudioTab] = useState<StudioTab>('expression')
  const [studioState, setStudioState] = useState<StudioState>(() => createDefaultStudioState())
  const studioStateRef = useRef(studioState)
  useEffect(() => {
    studioStateRef.current = studioState
  }, [studioState])

  const historyRef = useRef(new StudioHistoryStack(50))
  const [historyFlags, setHistoryFlags] = useState({ canUndo: false, canRedo: false })
  const syncHistoryFlags = useCallback(() => {
    setHistoryFlags({
      canUndo: historyRef.current.canUndo,
      canRedo: historyRef.current.canRedo,
    })
  }, [])
  const stageRef = useRef<StageController | null>(null)
  const handleStageControllerChange = useCallback((ctrl: StageController | null) => {
    stageRef.current = ctrl
  }, [])

  const [actorMeta, setActorMeta] = useState<ActorMetadataSnapshot>({
    expressions: [],
    physicsBoneGroups: [],
    availableBones: new Set(),
  })
  const [selectedBoneName, setSelectedBoneName] = useState<string | null>(null)
  const [gizmoMode, setGizmoMode] = useState<'rotate' | 'translate'>('rotate')
  const [capturing, setCapturing] = useState(false)
  const [savedPresets, setSavedPresets] = useState<StoredStudioPresetEntry[]>(() =>
    loadSavedStudioPresets(),
  )

  // Borrowed cross-character role motions cache: key = `${serverKey}:${cid}-${unit}`
  const [borrowedMotionsMap, setBorrowedMotionsMap] = useState<
    Record<string, Record<string, string>>
  >({})

  const [manifest, setManifest] = useState<ExtendedManifest | null>(null)
  const [localApiAvailable, setLocalApiAvailable] = useState(true)
  const [cachedOnly, setCachedOnly] = useState(false)
  const [offlineDetected, setOfflineDetected] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [wardrobeHeaderCollapsed, setWardrobeHeaderCollapsed] = useState(false)
  const [studioHeaderCollapsed, setStudioHeaderCollapsed] = useState(false)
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

  // Cached character IDs & role stems for current server (wardrobe items only)
  const cachedRoleStems = useMemo(() => {
    const set = new Set<string>()
    if (!manifest) return set
    for (const item of Object.values(manifest.items)) {
      if (item.server === server && item.kind !== 'role-base' && item.kind !== 'motion') {
        set.add(`${item.characterId}-${item.unit}`)
      }
    }
    return set
  }, [manifest, server])

  const cachedCharIds = useMemo(() => {
    const set = new Set<number>()
    if (!manifest) return set
    for (const item of Object.values(manifest.items)) {
      if (item.server === server && item.kind !== 'role-base' && item.kind !== 'motion') {
        set.add(item.characterId)
      }
    }
    return set
  }, [manifest, server])

  // Roles whose motion clips are cached locally (either via role-base or lightweight motion pack)
  const cachedMotionRoleStems = useMemo(() => {
    const set = new Set<string>()
    if (!manifest) return set
    for (const item of Object.values(manifest.items)) {
      if (item.server === server && (item.kind === 'role-base' || item.kind === 'motion')) {
        set.add(`${item.characterId}-${item.unit}`)
      }
    }
    return set
  }, [manifest, server])

  const availableMotionRoles = useMemo(() => {
    if (!cachedOnly && !offlineDetected) return allRoles
    return allRoles.filter((r) => cachedMotionRoleStems.has(`${r.characterId}-${r.unit}`))
  }, [allRoles, cachedOnly, offlineDetected, cachedMotionRoleStems])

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

  // Cross-character state retention matrix (Section 2.3):
  // When switching character/VS unit, strip EX_* physics bone overrides & unfreeze physics,
  // while retaining humanoid pose, expression, gaze, wind, lighting, background, camera, and borrowed motions.
  const prevRoleIdentityRef = useRef<string | null>(null)
  useEffect(() => {
    if (!activeRole) return
    const nextIdentity = `${activeRole.characterId}-${activeRole.unit}`
    if (prevRoleIdentityRef.current && prevRoleIdentityRef.current !== nextIdentity) {
      queueMicrotask(() => {
        setStudioState((prev) => ({
          ...prev,
          pose: {
            ...prev.pose,
            boneOverrides: stripPhysicsBoneOverrides(prev.pose.boneOverrides),
            physicsFrozen: false,
            frozenSpringBaseline: {},
          },
        }))
        setSelectedBoneName((prev) => (prev && isPhysicsBoneName(prev) ? null : prev))
      })
    }
    prevRoleIdentityRef.current = nextIdentity
  }, [activeRole])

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

  // Load borrowed motion role catalogs on demand (zero silent disk writes!)
  const borrowedMotionRefs = useMemo<MotionSourceRef[]>(() => {
    const refs: MotionSourceRef[] = []
    const seen = new Set<string>()
    const add = (src: StudioState['pose']['bodyMotionSource'] | StudioState['pose']['faceMotionSource']) => {
      if (typeof src !== 'object') return
      if (activeRole && src.characterId === activeRole.characterId && src.unit === activeRole.unit) {
        return
      }
      const key = `${src.characterId}-${src.unit}`
      if (!seen.has(key)) {
        seen.add(key)
        refs.push(src)
      }
    }
    add(studioState.pose.bodyMotionSource)
    add(studioState.pose.faceMotionSource)
    return refs
  }, [studioState.pose.bodyMotionSource, studioState.pose.faceMotionSource, activeRole])

  useEffect(() => {
    if (borrowedMotionRefs.length === 0) return
    let cancelled = false
    for (const ref of borrowedMotionRefs) {
      const mapKey = `${serverKey}:${ref.characterId}-${ref.unit}`
      if (borrowedMotionsMap[mapKey]) continue
      const roleRef: RoleRef = {
        characterId: ref.characterId,
        unit: ref.unit,
      }
      resolver
        .loadRoleCatalog(roleRef)
        .then((cat) => {
          if (cancelled) return
          setBorrowedMotionsMap((prev) => ({
            ...prev,
            [mapKey]: cat.role.motions ?? {},
          }))
        })
        .catch((err) => {
          console.warn('Failed to load borrowed motion catalog:', err)
        })
    }
    return () => {
      cancelled = true
    }
  }, [borrowedMotionRefs, borrowedMotionsMap, serverKey, allRoles, resolver])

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

  // Combine independent body & face motion sources
  const effectiveMotions = useMemo<Record<string, string>>(() => {
    const own = catalog?.role.motions ?? {}
    const resolveSource = (src: MotionSourceRef): Record<string, string> => {
      if (activeRole && src.characterId === activeRole.characterId && src.unit === activeRole.unit) {
        return own
      }
      return borrowedMotionsMap[`${serverKey}:${src.characterId}-${src.unit}`] ?? own
    }

    const bodySrc =
      studioState.pose.bodyMotionSource === 'self'
        ? own
        : resolveSource(studioState.pose.bodyMotionSource)

    const faceSrc =
      studioState.pose.faceMotionSource === 'self'
        ? own
        : studioState.pose.faceMotionSource === 'follow-body'
          ? bodySrc
          : resolveSource(studioState.pose.faceMotionSource)

    const merged: Record<string, string> = {}
    if (bodySrc.motion) merged.motion = bodySrc.motion
    if (bodySrc.motion_loop) merged.motion_loop = bodySrc.motion_loop
    if (faceSrc.face) merged.face = faceSrc.face
    if (faceSrc.face_loop) merged.face_loop = faceSrc.face_loop
    return merged
  }, [
    catalog,
    activeRole,
    serverKey,
    borrowedMotionsMap,
    studioState.pose.bodyMotionSource,
    studioState.pose.faceMotionSource,
  ])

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
      effectiveMotions.motion ?? '',
      effectiveMotions.face ?? '',
      effectiveMotions.motion_loop ?? '',
      effectiveMotions.face_loop ?? '',
    ].join('|')
  }, [server, line, look, catalog, effectiveMotions])

  const stageRequest = useMemo<StageShowRequest | null>(() => {
    if (!look || !catalog || !stageRequestKey) return null
    return {
      resolver,
      body: look.body,
      face: look.face,
      accessory: look.accessory,
      motions: effectiveMotions,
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

  const isMotionRoleCached = useCallback(
    (ref: MotionSourceRef) => {
      const stem = `${ref.characterId}-${ref.unit}`
      return (
        Boolean(manifest?.items[`motion:${server}:${stem}`]) ||
        Boolean(manifest?.items[`role-base:${server}:${stem}`])
      )
    },
    [manifest, server],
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

  const motionCacheProgress = useCallback(
    (ref: MotionSourceRef) =>
      progressOfKey(`motion:${server}:${ref.characterId}-${ref.unit}`),
    [progressOfKey, server],
  )

  // Current look cache targets & status (linked with borrowed external motion packages!)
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
    for (const ref of borrowedMotionRefs) {
      list.push({ kind: 'motion', sourceCharacterId: ref.characterId, sourceUnit: ref.unit })
    }
    return list
  }, [activeCostume, manualHairId, manualHeadGroupKey, catalog, borrowedMotionRefs])

  const currentLookTargetKeys = useMemo(() => {
    if (!rolePrefix) return []
    return currentLookTargets.map((t) => {
      if (t.kind === 'costume') return `costume:${rolePrefix}:${t.costumeNumber}`
      if (t.kind === 'hair') return `hair:${rolePrefix}:${t.costume3dId}`
      if (t.kind === 'motion') return `motion:${server}:${t.sourceCharacterId}-${t.sourceUnit}`
      return `head:${rolePrefix}:${t.headGroupKey}`
    })
  }, [rolePrefix, server, currentLookTargets])

  const currentLookCached =
    currentLookTargetKeys.length > 0 &&
    currentLookTargetKeys.every((k) => {
      if (k.startsWith('motion:')) {
        const rest = k.slice('motion:'.length)
        return isCachedKey(k) || isCachedKey(`role-base:${rest}`)
      }
      return isCachedKey(k)
    })

  const currentLookProgress = useMemo(() => {
    for (const k of currentLookTargetKeys) {
      const p = progressOfKey(k)
      if (p != null) return p
    }
    return null
  }, [currentLookTargetKeys, progressOfKey])

  // ---------------------------------------------------------------- Studio Undo / Redo & Actions

  const cancelMcpTransitionRef = useRef<() => void>(() => {})

  const handleBeginDrag = useCallback(() => {
    cancelMcpTransitionRef.current()
    historyRef.current.beginTransaction(creativeSnapshotOf(studioStateRef.current))
  }, [])

  const handleEndDrag = useCallback(() => {
    if (historyRef.current.commitTransaction(creativeSnapshotOf(studioStateRef.current))) {
      syncHistoryFlags()
    }
  }, [syncHistoryFlags])

  const handleUndo = useCallback(() => {
    cancelMcpTransitionRef.current()
    const prev = historyRef.current.undo(creativeSnapshotOf(studioStateRef.current))
    if (!prev) return
    setStudioState((cur) => applyCreativeSnapshot(cur, prev))
    syncHistoryFlags()
  }, [syncHistoryFlags])

  const handleRedo = useCallback(() => {
    cancelMcpTransitionRef.current()
    const next = historyRef.current.redo(creativeSnapshotOf(studioStateRef.current))
    if (!next) return
    setStudioState((cur) => applyCreativeSnapshot(cur, next))
    syncHistoryFlags()
  }, [syncHistoryFlags])

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault()
        handleRedo()
        return
      }
      if (e.code === 'Space' && !mod && !e.altKey) {
        e.preventDefault()
        const stage = stageRef.current
        if (!stage) return
        if (stage.playing) stage.pause()
        else stage.play()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleUndo, handleRedo])

  const commitDiscreteStudioChange = useCallback(
    (updater: (prev: StudioState) => StudioState) => {
      cancelMcpTransitionRef.current()
      setStudioState((prev) => {
        const next = updater(prev)
        if (historyRef.current.recordBefore(creativeSnapshotOf(prev), creativeSnapshotOf(next))) {
          queueMicrotask(() => syncHistoryFlags())
        }
        return next
      })
    },
    [syncHistoryFlags],
  )

  const handleBoneTransformChange = useCallback((boneName: string, override: BoneOverride) => {
    setStudioState((prev) => ({
      ...prev,
      pose: {
        ...prev.pose,
        boneOverrides: {
          ...prev.pose.boneOverrides,
          [boneName]: override,
        },
      },
    }))
  }, [])

  const handleToggleFreezePhysics = useCallback(() => {
    commitDiscreteStudioChange((prev) => {
      if (prev.pose.physicsFrozen) {
        return {
          ...prev,
          pose: {
            ...prev.pose,
            physicsFrozen: false,
            frozenSpringBaseline: {},
            boneOverrides: stripPhysicsBoneOverrides(prev.pose.boneOverrides),
          },
        }
      }
      const baseline = stageRef.current?.captureFrozenSpringBaseline() ?? {}
      return {
        ...prev,
        pose: {
          ...prev.pose,
          physicsFrozen: true,
          frozenSpringBaseline: baseline,
        },
      }
    })
  }, [commitDiscreteStudioChange])

  const handleResetCurrentTab = useCallback(() => {
    if (studioTab === 'expression') {
      commitDiscreteStudioChange((prev) => ({
        ...prev,
        expression: createDefaultExpressionState(),
      }))
    } else if (studioTab === 'pose') {
      commitDiscreteStudioChange((prev) => ({
        ...prev,
        pose: createDefaultPoseState(),
      }))
      setSelectedBoneName(null)
    } else if (studioTab === 'environment') {
      setStudioState((prev) => ({
        ...prev,
        lighting: createDefaultLightingState(),
        background: createDefaultBackgroundState(),
      }))
    } else if (studioTab === 'camera') {
      setStudioState((prev) => ({
        ...prev,
        camera: createDefaultCameraState(),
      }))
      stageRef.current?.viewBody()
    }
  }, [studioTab, commitDiscreteStudioChange])

  const handleResetAllStudio = useCallback(() => {
    commitDiscreteStudioChange(() => createDefaultStudioState())
    setSelectedBoneName(null)
    stageRef.current?.viewBody()
  }, [commitDiscreteStudioChange])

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

  const [mcpPopoverOpen, setMcpPopoverOpen] = useState(false)
  const [mcpCopiedKey, setMcpCopiedKey] = useState<'http' | 'stdio' | null>(null)
  const [mcpAllowExternal, setMcpAllowExternal] = useState(false)
  const [mcpConfigSaving, setMcpConfigSaving] = useState(false)

  useEffect(() => {
    if (!localApiAvailable) return
    let cancelled = false
    void fetch('/api/mcp/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { allowExternalAccess?: boolean } | null) => {
        if (!cancelled && data && typeof data.allowExternalAccess === 'boolean') {
          setMcpAllowExternal(data.allowExternalAccess)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [localApiAvailable, mcpPopoverOpen])

  const handleToggleMcpExternal = useCallback(async (next: boolean) => {
    setMcpConfigSaving(true)
    try {
      const res = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowExternalAccess: next }),
      })
      if (res.ok) {
        const data = (await res.json()) as { allowExternalAccess?: boolean }
        if (typeof data.allowExternalAccess === 'boolean') {
          setMcpAllowExternal(data.allowExternalAccess)
        }
      }
    } catch {
      // ignore network failure
    } finally {
      setMcpConfigSaving(false)
    }
  }, [])

  const recordMcpHistory = useCallback(
    (before: StudioState, after: StudioState) => {
      if (historyRef.current.recordBefore(creativeSnapshotOf(before), creativeSnapshotOf(after))) {
        queueMicrotask(() => syncHistoryFlags())
      }
    },
    [syncHistoryFlags],
  )

  const { status: mcpStatus, cancelTransition: cancelMcpTransition } = useMcpStageBridge({
    enabled: localApiAvailable,
    stageRef,
    studioStateRef,
    setStudioState,
    recordHistory: recordMcpHistory,
    characterTitle,
    unitName,
    costumeSubtitle,
    activeRole,
    availableMotionRoles,
    expressionDescriptors: actorMeta.expressions,
    availableBones: actorMeta.availableBones,
  })

  useEffect(() => {
    cancelMcpTransitionRef.current = cancelMcpTransition
  }, [cancelMcpTransition])

  useEffect(() => {
    cancelMcpTransition()
  }, [activeRole?.characterId, activeRole?.unit, cancelMcpTransition])

  const mcpEndpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'http://127.0.0.1:5173/mcp'

  const handleCopyMcp = useCallback(
    async (kind: 'http' | 'stdio') => {
      const text =
        kind === 'http'
          ? mcpEndpointUrl
          : JSON.stringify(
              {
                mcpServers: {
                  'pjsk-3dviewer': {
                    command: 'pnpm',
                    args: ['--dir', '<项目绝对路径>', '--silent', 'mcp'],
                  },
                },
              },
              null,
              2,
            )
      try {
        await navigator.clipboard.writeText(text)
        setMcpCopiedKey(kind)
        window.setTimeout(() => setMcpCopiedKey((cur) => (cur === kind ? null : cur)), 1600)
      } catch {
        // clipboard may be unavailable in non-secure context
      }
    },
    [mcpEndpointUrl],
  )

  const screenshotBaseName = `${charName}-${costumeDisplayName}-${colorDisplayName}`

  const handleCaptureScreenshot = useCallback(async () => {
    const stage = stageRef.current
    if (!stage || capturing) return
    setCapturing(true)
    try {
      const { screenshotScale, transparentPng, aspectPreset } = studioStateRef.current.camera
      const blob = await stage.captureScreenshot({
        scale: screenshotScale,
        transparent: transparentPng,
        aspectPreset,
        background: studioStateRef.current.background,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const aspectTag = aspectPreset === 'free' ? '' : `-${aspectPreset.replace(':', 'x')}`
      const suffix = `${screenshotScale}x${aspectTag}-${transparentPng ? '透明' : '舞台'}`
      a.download = `${screenshotBaseName || 'pjsk-3d'}-${suffix}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (err) {
      console.error('Screenshot failed:', err)
    } finally {
      setCapturing(false)
    }
  }, [capturing, screenshotBaseName])

  // Preset Save / Overwrite / Rename / Delete / Export / Selective Apply
  const makeCurrentPresetDoc = useCallback(
    (name: string): StudioPresetDocument => {
      const cam = stageRef.current?.getCameraPose() ?? {
        position: [0.85, 1.45, 2.65] as [number, number, number],
        target: [0, 0.5, 0] as [number, number, number],
        fov: studioStateRef.current.camera.fov,
      }
      const lookHint =
        activeRole && activeCostume
          ? {
              server,
              characterId: activeRole.characterId,
              unit: activeRole.unit,
              costumeNumber: activeCostume.costumeNumber,
              colorId: activeColorId,
              hair: manualHairId,
              head: manualHeadId,
            }
          : undefined
      return buildStudioPresetDocument({
        name,
        state: studioStateRef.current,
        cameraPose: { position: cam.position, target: cam.target },
        lookHint,
      })
    },
    [server, activeRole, activeCostume, activeColorId, manualHairId, manualHeadId],
  )

  const handleSavePreset = useCallback(
    (name: string) => {
      const entry: StoredStudioPresetEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        preset: makeCurrentPresetDoc(name),
      }
      setSavedPresets((prev) => {
        const next = [entry, ...prev]
        saveSavedStudioPresets(next)
        return next
      })
    },
    [makeCurrentPresetDoc],
  )

  const handleOverwritePreset = useCallback(
    (id: string) => {
      setSavedPresets((prev) => {
        const next = prev.map((e) =>
          e.id === id ? { ...e, preset: makeCurrentPresetDoc(e.preset.name) } : e,
        )
        saveSavedStudioPresets(next)
        return next
      })
    },
    [makeCurrentPresetDoc],
  )

  const handleRenamePreset = useCallback((id: string, name: string) => {
    setSavedPresets((prev) => {
      const next = prev.map((e) =>
        e.id === id ? { ...e, preset: { ...e.preset, name } } : e,
      )
      saveSavedStudioPresets(next)
      return next
    })
  }, [])

  const handleDeletePreset = useCallback((id: string) => {
    setSavedPresets((prev) => {
      const next = prev.filter((e) => e.id !== id)
      saveSavedStudioPresets(next)
      return next
    })
  }, [])

  const handleExportPresetJson = useCallback((preset: StudioPresetDocument) => {
    const blob = new Blob([`${JSON.stringify(preset, null, 2)}\n`], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const safeName = preset.name.replace(/[\\/:*?"<>|]/g, '_') || 'studio-preset'
    a.download = `${safeName}.studio.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }, [])

  const handleApplyPreset = useCallback(
    (preset: StudioPresetDocument, options: StudioPresetApplyOptions) => {
      commitDiscreteStudioChange((prev) => applyStudioPresetToState(prev, preset, options))
      if (options.pose && stageRef.current) {
        if (preset.pose.playing) {
          stageRef.current.scrubTo(preset.pose.motionPhase, preset.pose.motionTime)
          stageRef.current.play()
        } else {
          stageRef.current.scrubTo(preset.pose.motionPhase, preset.pose.motionTime)
        }
      }
      if (options.camera && stageRef.current) {
        stageRef.current.setCameraPose(
          preset.camera.position,
          preset.camera.target,
          preset.camera.fov,
        )
      }
      if (options.lookHint && preset.lookHint) {
        const lh = preset.lookHint
        if (COSTUME3D_SERVERS.includes(lh.server as Costume3dServer)) {
          setServer(lh.server as Costume3dServer)
        }
        setWant({
          characterId: lh.characterId,
          unit: lh.unit,
          costumeNumber: lh.costumeNumber,
          colorId: lh.colorId,
          hair: lh.hair,
          head: lh.head,
        })
      }
    },
    [commitDiscreteStudioChange],
  )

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
    if (item.kind === 'motion') {
      setStudioState((prev) => ({
        ...prev,
        pose: {
          ...prev.pose,
          bodyMotionSource: { characterId: item.characterId, unit: item.unit },
        },
      }))
      setPanelMode('studio')
      setStudioTab('pose')
      return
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
      setPanelMode('wardrobe')
    } else if (item.kind === 'hair') {
      setWant((prev) => ({
        ...prev,
        characterId: item.characterId,
        unit: item.unit,
        hair: item.targetId,
      }))
      setTab('hair')
      setPanelMode('wardrobe')
    } else if (item.kind === 'head') {
      setWant((prev) => ({
        ...prev,
        characterId: item.characterId,
        unit: item.unit,
        head: item.targetId,
      }))
      setTab('head')
      setPanelMode('wardrobe')
    }
  }, [])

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

  const studioActive = useMemo(() => hasActiveStudioOverrides(studioState), [studioState])
  const { canUndo, canRedo } = historyFlags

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
              <div className="mcp-status-wrap">
                <button
                  type="button"
                  id="mcp-status-btn"
                  className="mcp-status-pill"
                  data-status={mcpStatus}
                  aria-expanded={mcpPopoverOpen}
                  onClick={() => setMcpPopoverOpen((v) => !v)}
                  title={
                    mcpStatus === 'busy'
                      ? 'MCP 正在操控当前 3D 舞台（点击查看接入配置）'
                      : mcpStatus === 'ready'
                        ? `本地 MCP 已就绪: ${mcpEndpointUrl}（点击查看接入配置）`
                        : '本地 MCP 舞台桥接重连中…'
                  }
                >
                  <span className="mcp-status-dot" aria-hidden="true" />
                  <span>
                    {mcpStatus === 'busy'
                      ? 'MCP 操控中'
                      : mcpStatus === 'ready'
                        ? 'MCP 就绪'
                        : 'MCP 未连接'}
                  </span>
                </button>

                {mcpPopoverOpen && (
                  <div className="mcp-popover" role="dialog" aria-label="本地 MCP 接入配置">
                    <div className="mcp-popover-title">本地 MCP 舞台控制（零落盘）</div>
                    <p className="mcp-popover-desc">
                      外部 AI 客户端可直接连接 Streamable HTTP 端点，或使用 stdio 脚本转发。所有姿态修改均支持 Ctrl+Z 撤回。
                    </p>
                    <div className="mcp-popover-row">
                      <code className="mcp-popover-code">{mcpEndpointUrl}</code>
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => void handleCopyMcp('http')}
                      >
                        {mcpCopiedKey === 'http' ? <Check size={12} /> : <Copy size={12} />}
                        {mcpCopiedKey === 'http' ? '已复制' : '复制 URL'}
                      </button>
                    </div>
                    <div className="mcp-popover-row">
                      <code className="mcp-popover-code">pnpm --silent mcp</code>
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => void handleCopyMcp('stdio')}
                      >
                        {mcpCopiedKey === 'stdio' ? <Check size={12} /> : <Copy size={12} />}
                        {mcpCopiedKey === 'stdio' ? '已复制' : '复制配置'}
                      </button>
                    </div>
                    <div className="mcp-popover-setting">
                      <label className="mcp-popover-toggle" htmlFor="mcp-allow-external-toggle">
                        <span>允许外部访问（非本机 Host / Origin）</span>
                        <input
                          id="mcp-allow-external-toggle"
                          type="checkbox"
                          checked={mcpAllowExternal}
                          disabled={mcpConfigSaving}
                          onChange={(e) => void handleToggleMcpExternal(e.target.checked)}
                        />
                      </label>
                      <p className="mcp-popover-hint">
                        {mcpAllowExternal
                          ? '已放开非本机 Host / Origin 校验，仅建议在可信内网或反代鉴权环境下开启。'
                          : '默认仅允许 127.0.0.1 / localhost 接入；通过局域网 IP、反代或远程域名访问时请开启。'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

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
          screenshotBaseName={screenshotBaseName}
          currentLookCached={currentLookCached}
          currentLookProgress={currentLookProgress}
          canSaveCurrentLook={localApiAvailable && Boolean(activeRole && activeCostume)}
          onSaveCurrentLook={() => void startCacheSave(currentLookTargets)}
          studioMode={panelMode === 'studio'}
          studioState={studioState}
          selectedBoneName={selectedBoneName}
          gizmoMode={gizmoMode}
          onStageControllerChange={handleStageControllerChange}
          capturing={capturing}
          onCaptureScreenshot={() => void handleCaptureScreenshot()}
          onSelectBone={setSelectedBoneName}
          onGizmoModeChange={setGizmoMode}
          onActorReady={setActorMeta}
          onBoneTransformStart={() => handleBeginDrag()}
          onBoneTransformChange={handleBoneTransformChange}
          onBoneTransformEnd={() => handleEndDrag()}
          onToggleOutlines={() =>
            setStudioState((prev) => ({
              ...prev,
              lighting: { ...prev.lighting, outlinesVisible: !prev.lighting.outlinesVisible },
            }))
          }
          onToggleTransparentPng={() =>
            setStudioState((prev) => ({
              ...prev,
              camera: { ...prev.camera, transparentPng: !prev.camera.transparentPng },
            }))
          }
          onPlaybackRateChange={(rate) =>
            setStudioState((prev) => ({
              ...prev,
              pose: { ...prev.pose, playbackRate: rate },
            }))
          }
          onToggleLoopPhase={() =>
            setStudioState((prev) => ({
              ...prev,
              pose: { ...prev.pose, loopCurrentPhase: !prev.pose.loopCurrentPhase },
            }))
          }
          onCameraFovReset={(fov) =>
            setStudioState((prev) => ({
              ...prev,
              camera: { ...prev.camera, fov },
            }))
          }
        />

        <aside className="wardrobe-pane" id="wardrobe-panel" aria-label="衣柜与摄影棚控制台">
          {/* Primary Right-Pane Mode Switcher */}
          <div className="panel-mode-switcher" role="tablist" aria-label="工作台模式">
            <button
              type="button"
              role="tab"
              id="mode-tab-wardrobe"
              aria-selected={panelMode === 'wardrobe'}
              className="panel-mode-btn"
              data-active={panelMode === 'wardrobe' ? 'true' : undefined}
              onClick={() => setPanelMode('wardrobe')}
            >
              <Shirt size={15} />
              衣柜
            </button>
            <button
              type="button"
              role="tab"
              id="mode-tab-studio"
              aria-selected={panelMode === 'studio'}
              className="panel-mode-btn"
              data-active={panelMode === 'studio' ? 'true' : undefined}
              onClick={() => setPanelMode('studio')}
            >
              <Clapperboard size={15} />
              摄影棚
              {studioActive && (
                <span className="studio-active-dot" title="摄影棚效果生效中" />
              )}
            </button>
          </div>

          {panelMode === 'studio' ? (
            <StudioPanel
              studioTab={studioTab}
              onStudioTabChange={setStudioTab}
              studioState={studioState}
              characterTitle={characterTitle}
              costumeSubtitle={costumeSubtitle}
              characterIconUrl={
                activeRole ? resolver.resolveCharacterIconUrl(activeRole.characterId) : null
              }
              unitColor={unitColor}
              headerCollapsed={studioHeaderCollapsed}
              onToggleHeaderCollapsed={() => setStudioHeaderCollapsed((v) => !v)}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onResetCurrentTab={handleResetCurrentTab}
              onResetAll={handleResetAllStudio}
              onJumpToWardrobe={() => setPanelMode('wardrobe')}
              expressionDescriptors={actorMeta.expressions}
              onExpressionChange={(expression) =>
                setStudioState((prev) => ({ ...prev, expression }))
              }
              onExpressionDiscreteChange={(expression) =>
                commitDiscreteStudioChange((prev) => ({ ...prev, expression }))
              }
              onBeginDrag={handleBeginDrag}
              onEndDrag={handleEndDrag}
              activeRole={activeRole}
              availableMotionRoles={availableMotionRoles}
              physicsBoneGroups={actorMeta.physicsBoneGroups}
              availableBones={actorMeta.availableBones}
              selectedBoneName={selectedBoneName}
              gizmoMode={gizmoMode}
              localApiAvailable={localApiAvailable}
              isMotionRoleCached={isMotionRoleCached}
              motionCacheProgress={motionCacheProgress}
              onCacheMotionRole={(ref) =>
                void startCacheSave([
                  { kind: 'motion', sourceCharacterId: ref.characterId, sourceUnit: ref.unit },
                ])
              }
              onSelectBone={setSelectedBoneName}
              onGizmoModeChange={setGizmoMode}
              onPoseChange={(pose) => setStudioState((prev) => ({ ...prev, pose }))}
              onPoseDiscreteChange={(pose) =>
                commitDiscreteStudioChange((prev) => ({ ...prev, pose }))
              }
              onToggleFreezePhysics={handleToggleFreezePhysics}
              onLightingChange={(lighting) =>
                setStudioState((prev) => ({ ...prev, lighting }))
              }
              onBackgroundChange={(background) =>
                setStudioState((prev) => ({ ...prev, background }))
              }
              savedPresets={savedPresets}
              capturing={capturing}
              onCameraChange={(camera) => setStudioState((prev) => ({ ...prev, camera }))}
              onViewBody={() => stageRef.current?.viewBody()}
              onViewHead={() => stageRef.current?.viewHead()}
              onCaptureScreenshot={() => void handleCaptureScreenshot()}
              onSavePreset={handleSavePreset}
              onOverwritePreset={handleOverwritePreset}
              onRenamePreset={handleRenamePreset}
              onDeletePreset={handleDeletePreset}
              onExportPresetJson={handleExportPresetJson}
              onApplyPreset={handleApplyPreset}
              getBoneRestQuaternion={(boneName) =>
                stageRef.current?.getBoneRestQuaternion(boneName) ?? undefined
              }
            />
          ) : cachedOnly && effectiveRoles.length === 0 && !rolesLoading ? (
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
                collapsed={wardrobeHeaderCollapsed}
                onToggleCollapsed={() => setWardrobeHeaderCollapsed((v) => !v)}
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
