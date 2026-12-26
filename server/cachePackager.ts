import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { CHARACTERS, getUnitByField } from '../src/lib/characters.ts'
import {
  ASSET_DOMAINS,
  METADATA_DOMAINS,
  MOE_STATIC_BASE_URL,
  TRANSLATION_COSTUMES_URL,
  type AssetLine,
  type Costume3dServer,
} from '../src/lib/config.ts'
import type {
  CachedBlobMeta,
  CacheManifestSnapshot,
  Costume3dAssetDocument,
  Costume3dCatalog,
  Costume3dCostume,
  Costume3dDirectoryListing,
  Costume3dPart,
  Costume3dPartModel,
  CostumeTranslations,
  ICostumeInfo,
  IMoeCostumeData,
} from '../src/types/costume3d.ts'
import type { LocalCacheStore } from './cacheStore.ts'

export type CacheSaveTarget =
  | { kind: 'costume'; costumeNumber: number }
  | { kind: 'hair'; costume3dId: number }
  | { kind: 'head'; headGroupKey: string }
  | { kind: 'motion'; sourceCharacterId: number; sourceUnit: string }

export interface CacheSaveRequest {
  server: Costume3dServer
  line?: AssetLine
  characterId: number
  unit: string
  targets: CacheSaveTarget[]
}

export interface CacheJobProgress {
  jobId: string
  status: 'running' | 'done' | 'error'
  completedFiles: number
  totalFiles: number
  downloadedBytes: number
  currentLabel: string
  targetKeys: string[]
  error?: string
  manifest?: CacheManifestSnapshot
}

interface BlobDownloadSpec {
  sha256: string
  ext: string
  url: string
  label: string
}

interface ThumbDownloadSpec {
  thumbKey: string
  relPath: string
  urls: string[]
  label: string
}

interface PendingPackage {
  id: string
  kind: 'role-base' | 'costume' | 'hair' | 'head' | 'motion'
  server: string
  characterId: number
  unit: string
  targetId: number
  targetKey?: string
  label: string
  blobs: Set<string>
  files: Set<string>
}

function compactAssetDoc(doc: Costume3dAssetDocument): Costume3dAssetDocument {
  return {
    format: doc.format,
    version: doc.version,
    name: doc.name,
    form: doc.form,
    form_version: doc.form_version,
    fingerprint: doc.fingerprint,
    members: doc.members,
  }
}

async function fetchJsonStrict<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`)
  }
  return (await res.json()) as T
}

async function fetchBytesStrict(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`)
  }
  return new Uint8Array(await res.arrayBuffer())
}

function pickThumbnailNames(
  info: ICostumeInfo | undefined,
  partType: string,
  characterId: number,
  colorId?: number,
): string[] {
  if (!info) return []
  const names = new Set<string>()
  const shared = info.parts?.[partType] ?? []
  const extra =
    info.extraParts?.find((p) => p.characterId === characterId && p.partType === partType)
      ?.variants ?? []

  for (const list of [extra, shared]) {
    for (const entry of list) {
      if (colorId != null && entry.colorId !== colorId) continue
      if (entry.assetbundleName) names.add(entry.assetbundleName)
    }
  }
  return [...names]
}

export function buildTargetTrackingKeys(
  server: string,
  characterId: number,
  unit: string,
  targets: CacheSaveTarget[],
): string[] {
  const prefix = `${server}:${characterId}-${unit}`
  return targets.map((t) => {
    if (t.kind === 'costume') return `costume:${prefix}:${t.costumeNumber}`
    if (t.kind === 'hair') return `hair:${prefix}:${t.costume3dId}`
    if (t.kind === 'motion') return `motion:${server}:${t.sourceCharacterId}-${t.sourceUnit}`
    return `head:${prefix}:${t.headGroupKey}`
  })
}

export async function executeCacheSave(options: {
  store: LocalCacheStore
  request: CacheSaveRequest
  onProgress?: (update: Omit<CacheJobProgress, 'jobId' | 'targetKeys'>) => void
}): Promise<CacheManifestSnapshot> {
  const { store, request, onProgress } = options
  const { server, line = 'main', characterId, unit, targets } = request
  if (!targets.length) {
    return store.readManifest()
  }

  const assetDomain = ASSET_DOMAINS[line]
  const metaDomain = METADATA_DOMAINS[line]
  const roleStem = `${characterId}-${unit}`
  const roleAssetName = `costume/role/${roleStem}`

  const report = (
    completedFiles: number,
    totalFiles: number,
    downloadedBytes: number,
    currentLabel: string,
  ) => {
    onProgress?.({
      status: 'running',
      completedFiles,
      totalFiles,
      downloadedBytes,
      currentLabel,
    })
  }

  report(0, 1, 0, '正在解析线上版本与角色目录…')

  // 1. Resolve version-locked root + masterdata + translations in parallel
  const [roleListing, moeCostumeMap, fullTranslations, initialManifest] = await Promise.all([
    fetchJsonStrict<Costume3dDirectoryListing>(`${assetDomain}/${server}/costume/role/`),
    fetchJsonStrict<IMoeCostumeData>(`${metaDomain}/${server}/master/moe_costume.json`)
      .then((d) => new Map((d.costumes ?? []).map((c) => [c.costumeNumber, c])))
      .catch(() => new Map<number, ICostumeInfo>()),
    fetchJsonStrict<CostumeTranslations>(TRANSLATION_COSTUMES_URL).catch(
      (): CostumeTranslations => ({}),
    ),
    store.readManifest(),
  ])

  const rootUrl = `${assetDomain}/${server}@${roleListing.published_version}/`
  const hasWardrobeTargets = targets.some((t) => t.kind !== 'motion')

  // Only fetch & store the current character's role catalog when wardrobe targets are present
  let roleCatalog: Costume3dCatalog | null = null
  let roleBlobMeta: CachedBlobMeta | null = null
  const roleBlobsToWrite = new Map<string, string>()
  const newBlobsMeta = new Map<string, Omit<CachedBlobMeta, 'refCount'>>()

  if (hasWardrobeTargets) {
    const roleJsonBytes = await fetchBytesStrict(`${rootUrl}${roleAssetName}.json`)
    roleCatalog = JSON.parse(new TextDecoder().decode(roleJsonBytes)) as Costume3dCatalog
    roleBlobMeta = await store.putBlob(roleJsonBytes, 'json')
    roleBlobsToWrite.set(`${server}:${roleStem}`, roleBlobMeta.sha256)
    newBlobsMeta.set(roleBlobMeta.sha256, {
      sha256: roleBlobMeta.sha256,
      ext: roleBlobMeta.ext,
      bytes: roleBlobMeta.bytes,
    })
  }

  const assetDocMemo = new Map<string, Promise<Costume3dAssetDocument>>()
  const dirFilesMemo = new Map<string, Promise<string[]>>()

  const fetchAssetDoc = (assetName: string): Promise<Costume3dAssetDocument> => {
    let p = assetDocMemo.get(assetName)
    if (!p) {
      p = fetchJsonStrict<Costume3dAssetDocument>(`${rootUrl}${assetName}.asset.json`)
      assetDocMemo.set(assetName, p)
    }
    return p
  }

  const listDirFiles = (dir: string): Promise<string[]> => {
    let p = dirFilesMemo.get(dir)
    if (!p) {
      p = fetch(`${rootUrl}${dir}`).then(async (res) => {
        if (!res.ok) return []
        const listing = (await res.json()) as Costume3dDirectoryListing
        return listing.files?.map((f) => f.name) ?? []
      })
      dirFilesMemo.set(dir, p)
    }
    return p
  }

  const assetDocsToWrite = new Map<string, Costume3dAssetDocument>()
  const blobDownloads = new Map<string, BlobDownloadSpec>()
  const thumbDownloads = new Map<string, ThumbDownloadSpec>()
  const masterEntriesToMerge = new Map<number, ICostumeInfo>()
  const translationsSubset: CostumeTranslations = { name: {}, colorName: {}, designer: {} }
  const packages: PendingPackage[] = []

  const recordTranslationForText = (
    bucket: 'name' | 'colorName' | 'designer',
    raw: string | undefined,
  ) => {
    if (!raw) return
    const translated = fullTranslations[bucket]?.[raw]
    if (translated) {
      translationsSubset[bucket]![raw] = translated
    }
  }

  const recordMasterCostume = (costumeNumber: number) => {
    if (costumeNumber <= 0) return
    const info = moeCostumeMap.get(costumeNumber)
    if (!info) return
    masterEntriesToMerge.set(costumeNumber, info)
    recordTranslationForText('name', info.name)
    recordTranslationForText('designer', info.designer)
    for (const list of Object.values(info.parts ?? {})) {
      for (const p of list) recordTranslationForText('colorName', p.colorName)
    }
    for (const extra of info.extraParts ?? []) {
      for (const p of extra.variants) recordTranslationForText('colorName', p.colorName)
    }
  }

  const enqueueAssetAndMembers = async (pkg: PendingPackage, assetName: string, label: string) => {
    const doc = await fetchAssetDoc(assetName)
    const assetRelPath = `assets/${server}/${assetName}.asset.json`
    assetDocsToWrite.set(assetName, compactAssetDoc(doc))
    pkg.files.add(assetRelPath)

    for (const member of doc.members) {
      const relBase = doc.members.length === 1 ? doc.name : `${doc.name}/${member.role}`
      const url = `${rootUrl}${relBase}.${member.extension}`
      pkg.blobs.add(member.sha256)
      if (!blobDownloads.has(member.sha256)) {
        blobDownloads.set(member.sha256, {
          sha256: member.sha256,
          ext: member.extension,
          url,
          label: `${label} (${member.role})`,
        })
      }
    }
    return doc
  }

  const enqueuePartModel = async (
    pkg: PendingPackage,
    partModel: Costume3dPartModel | undefined,
    label: string,
    includeOptionalTransform = false,
  ) => {
    if (!partModel?.asset) return
    await enqueueAssetAndMembers(pkg, partModel.asset, label)
    const colorAssets = [
      partModel.colors?.color,
      partModel.colors?.shadow,
      partModel.colors?.value,
    ].filter((c): c is string => Boolean(c))

    await Promise.all(colorAssets.map((c) => enqueueAssetAndMembers(pkg, c, `${label} 贴图`)))

    if (includeOptionalTransform && partModel.asset.includes('/head_optional/')) {
      const slash = partModel.asset.lastIndexOf('/')
      if (slash >= 0) {
        const dir = partModel.asset.slice(0, slash + 1)
        const leaf = partModel.asset.slice(slash + 1)
        const optAssetFile = `${leaf}@costume-optional-transform.asset.json`
        const files = await listDirFiles(dir)
        if (files.includes(optAssetFile)) {
          await enqueueAssetAndMembers(
            pkg,
            `${partModel.asset}@costume-optional-transform`,
            `${label} 脸型偏移`,
          )
        }
      }
    }
  }

  const enqueueCostumeThumb = (pkg: PendingPackage, assetbundleName: string) => {
    const thumbKey = `${server}:${assetbundleName}`
    const relPath = `thumbnails/${server}/${assetbundleName}.webp`
    pkg.files.add(relPath)
    if (!thumbDownloads.has(thumbKey)) {
      const urls = [`${assetDomain}/sekai-${server}-assets/thumbnail/costume/${assetbundleName}.webp`]
      if (server !== 'jp') {
        urls.push(`${assetDomain}/sekai-jp-assets/thumbnail/costume/${assetbundleName}.webp`)
      }
      thumbDownloads.set(thumbKey, {
        thumbKey,
        relPath,
        urls,
        label: `缩略图 ${assetbundleName}`,
      })
    }
  }

  // 2A. Auto-prerequisite: Role Base Package (only for wardrobe items, never for standalone motion packs)
  const roleBaseId = `role-base:${server}:${roleStem}`
  if (hasWardrobeTargets && roleCatalog && roleBlobMeta && !initialManifest.items[roleBaseId]) {
    const charName = CHARACTERS[characterId]?.name ?? `角色 #${characterId}`
    const basePkg: PendingPackage = {
      id: roleBaseId,
      kind: 'role-base',
      server,
      characterId,
      unit,
      targetId: characterId,
      label: `${charName} · 角色基础包`,
      blobs: new Set([roleBlobMeta.sha256]),
      files: new Set(),
    }

    const defaultHairPart =
      roleCatalog.parts.find(
        (p) => p.slot === 'hair' && p.costume3dId === roleCatalog.role.defaultHair,
      ) ??
      roleCatalog.parts.find(
        (p) => p.slot === 'hair' && (p.costumeNumber ?? 0) === 0 && Boolean(p.model),
      )

    if (defaultHairPart?.model) {
      await enqueuePartModel(basePkg, defaultHairPart.model, `${charName} 默认发型`)
    }

    const motionAssets = Object.values(roleCatalog.role.motions ?? {})
    await Promise.all(
      motionAssets.map((m) => enqueueAssetAndMembers(basePkg, m, `${charName} 试衣间动作`)),
    )

    // Character avatar & unit icon
    const charIconRel = `thumbnails/chara/chr_ts_${characterId}.png`
    basePkg.files.add(charIconRel)
    thumbDownloads.set(`chara:${characterId}`, {
      thumbKey: `chara:${characterId}`,
      relPath: charIconRel,
      urls: [`${MOE_STATIC_BASE_URL}/assets/chr_ts_${characterId}.png`],
      label: `${charName} 头像`,
    })

    const unitCode = getUnitByField(unit)?.tabCode ?? 'vs'
    const unitIconRel = `thumbnails/unit/${unit}.png`
    basePkg.files.add(unitIconRel)
    thumbDownloads.set(`unit:${unit}`, {
      thumbKey: `unit:${unit}`,
      relPath: unitIconRel,
      urls: [`${assetDomain}/client/jp/player/loose/Sprite/icon_tab_unit_${unitCode}_on/image.png`],
      label: `团体图标 ${unit}`,
    })

    packages.push(basePkg)
  }

  // 2B. User-selected packages
  for (const target of targets) {
    if (target.kind === 'motion') {
      const srcCid = target.sourceCharacterId
      const srcUnit = target.sourceUnit
      const srcStem = `${srcCid}-${srcUnit}`
      const srcAssetName = `costume/role/${srcStem}`
      const srcCharName = CHARACTERS[srcCid]?.name ?? `角色 #${srcCid}`
      const pkgId = `motion:${server}:${srcStem}`

      const srcRoleBytes = await fetchBytesStrict(`${rootUrl}${srcAssetName}.json`)
      const srcCatalog = JSON.parse(new TextDecoder().decode(srcRoleBytes)) as Costume3dCatalog
      const srcRoleBlob = await store.putBlob(srcRoleBytes, 'json')
      roleBlobsToWrite.set(`${server}:${srcStem}`, srcRoleBlob.sha256)
      newBlobsMeta.set(srcRoleBlob.sha256, {
        sha256: srcRoleBlob.sha256,
        ext: srcRoleBlob.ext,
        bytes: srcRoleBlob.bytes,
      })

      const pkg: PendingPackage = {
        id: pkgId,
        kind: 'motion',
        server,
        characterId: srcCid,
        unit: srcUnit,
        targetId: srcCid,
        targetKey: pkgId,
        label: `${srcCharName} · 动作包`,
        blobs: new Set([srcRoleBlob.sha256]),
        files: new Set(),
      }

      // Also save role .asset.json if available for offline lookup
      await enqueueAssetAndMembers(pkg, srcAssetName, `${srcCharName} 角色目录`).catch(
        () => undefined,
      )

      const motionAssets = Object.values(srcCatalog.role.motions ?? {})
      await Promise.all(
        motionAssets.map((m) => enqueueAssetAndMembers(pkg, m, `${srcCharName} 动作曲线`)),
      )

      packages.push(pkg)
      continue
    }

    if (!roleCatalog) continue

    if (target.kind === 'costume') {
      const { costumeNumber } = target
      const pkgId = `costume:${server}:${roleStem}:${costumeNumber}`
      const bodyParts = roleCatalog.parts.filter(
        (p) => p.slot === 'body' && (p.costumeNumber ?? 0) === costumeNumber,
      )
      const rawName =
        moeCostumeMap.get(costumeNumber)?.name ?? bodyParts[0]?.name ?? `服装 #${costumeNumber}`
      recordTranslationForText('name', rawName)
      for (const bp of bodyParts) recordTranslationForText('colorName', bp.colorName)
      recordMasterCostume(costumeNumber)

      const displayName = fullTranslations.name?.[rawName] || rawName
      const pkg: PendingPackage = {
        id: pkgId,
        kind: 'costume',
        server,
        characterId,
        unit,
        targetId: costumeNumber,
        targetKey: pkgId,
        label: displayName,
        blobs: new Set(),
        files: new Set(),
      }

      const costumeAssetDoc = await enqueueAssetAndMembers(
        pkg,
        `costume/${costumeNumber}`,
        displayName,
      )
      const costumeMember = costumeAssetDoc.members.find((m) => m.role === 'costume')
      if (costumeMember) {
        const costumeUrl =
          costumeAssetDoc.members.length === 1
            ? `${rootUrl}${costumeAssetDoc.name}.${costumeMember.extension}`
            : `${rootUrl}${costumeAssetDoc.name}/costume.${costumeMember.extension}`
        const costumeDoc = await fetchJsonStrict<Costume3dCostume>(costumeUrl)

        const ownVariants = costumeDoc.variants.filter(
          (v) =>
            v.role === roleAssetName || (v.characterId === characterId && v.unit === unit),
        )

        for (const variant of ownVariants) {
          await enqueuePartModel(pkg, variant.models.body, `${displayName} 服装模型`)
          if (variant.models.face) {
            await enqueueAssetAndMembers(pkg, variant.models.face, `${displayName} 脸与发型`)
          }
          if (variant.models.accessory) {
            await enqueuePartModel(pkg, variant.models.accessory, `${displayName} 头饰`, true)
          }
        }
      }

      // Also include any matching hair/head parts in role catalog under this costumeNumber
      const relatedParts = roleCatalog.parts.filter(
        (p) => (p.costumeNumber ?? 0) === costumeNumber && Boolean(p.model),
      )
      for (const part of relatedParts) {
        recordTranslationForText('name', part.name)
        recordTranslationForText('colorName', part.colorName)
        await enqueuePartModel(pkg, part.model, `${displayName} 配套部件`, part.slot === 'head')
      }

      // 2D thumbnails across all part types and colors
      const info = moeCostumeMap.get(costumeNumber)
      for (const pt of ['body', 'hair', 'head']) {
        for (const thumbName of pickThumbnailNames(info, pt, characterId)) {
          enqueueCostumeThumb(pkg, thumbName)
        }
      }

      packages.push(pkg)
    } else if (target.kind === 'hair') {
      const hairPart = roleCatalog.parts.find(
        (p) => p.slot === 'hair' && p.costume3dId === target.costume3dId && Boolean(p.model),
      )
      if (!hairPart?.model) continue
      const cNum = hairPart.costumeNumber ?? 0
      recordMasterCostume(cNum)
      recordTranslationForText('name', hairPart.name)
      recordTranslationForText('colorName', hairPart.colorName)
      const rawName = hairPart.name || (cNum === 0 ? '默认发型' : `发型 #${target.costume3dId}`)
      const displayName = fullTranslations.name?.[rawName] || rawName
      const pkgId = `hair:${server}:${roleStem}:${hairPart.costume3dId}`

      const pkg: PendingPackage = {
        id: pkgId,
        kind: 'hair',
        server,
        characterId,
        unit,
        targetId: hairPart.costume3dId,
        targetKey: pkgId,
        label: displayName,
        blobs: new Set(),
        files: new Set(),
      }

      await enqueuePartModel(pkg, hairPart.model, displayName)
      if (cNum > 0) {
        for (const thumbName of pickThumbnailNames(
          moeCostumeMap.get(cNum),
          'hair',
          characterId,
          hairPart.colorId,
        )) {
          enqueueCostumeThumb(pkg, thumbName)
        }
      }
      packages.push(pkg)
    } else if (target.kind === 'head') {
      const matchingHeads: Costume3dPart[] = roleCatalog.parts.filter(
        (p) =>
          p.slot === 'head' &&
          Boolean(p.model) &&
          `${p.costumeNumber ?? 0}:${p.headType ?? ''}` === target.headGroupKey,
      )
      if (!matchingHeads.length) continue
      const first = matchingHeads[0]
      const cNum = first.costumeNumber ?? 0
      recordMasterCostume(cNum)
      const rawName = first.name || `头饰 #${cNum}`
      recordTranslationForText('name', rawName)
      const displayName = fullTranslations.name?.[rawName] || rawName
      const pkgId = `head:${server}:${roleStem}:${target.headGroupKey}`

      const pkg: PendingPackage = {
        id: pkgId,
        kind: 'head',
        server,
        characterId,
        unit,
        targetId: first.costume3dId,
        targetKey: pkgId,
        label: displayName,
        blobs: new Set(),
        files: new Set(),
      }

      for (const hp of matchingHeads) {
        recordTranslationForText('colorName', hp.colorName)
        await enqueuePartModel(pkg, hp.model, displayName, true)
        const pairedHairId = roleCatalog.defaultHairs[String(hp.costume3dId)]
        if (pairedHairId) {
          const pairedHair = roleCatalog.parts.find(
            (p) => p.slot === 'hair' && p.costume3dId === pairedHairId && Boolean(p.model),
          )
          if (pairedHair?.model) {
            await enqueuePartModel(pkg, pairedHair.model, `${displayName} 配套默认发型`)
          }
        }
      }

      if (cNum > 0) {
        for (const thumbName of pickThumbnailNames(moeCostumeMap.get(cNum), 'head', characterId)) {
          enqueueCostumeThumb(pkg, thumbName)
        }
      }
      packages.push(pkg)
    }
  }

  // 3. Download missing blobs & thumbnails with bounded concurrency
  const blobTasks = [...blobDownloads.values()]
  const thumbTasks = [...thumbDownloads.values()]
  const totalFiles = Math.max(1, blobTasks.length + thumbTasks.length)
  let completedFiles = 0
  let downloadedBytes = 0

  report(0, totalFiles, 0, '开始下载 3D 模型与贴图离线包…')

  const WORKER_COUNT = 6
  const taskQueue: Array<() => Promise<void>> = []

  for (const spec of blobTasks) {
    taskQueue.push(async () => {
      if (store.hasBlobOnDisk(spec.sha256, spec.ext)) {
        const existing = initialManifest.blobs[spec.sha256]
        if (existing) {
          newBlobsMeta.set(spec.sha256, {
            sha256: existing.sha256,
            ext: existing.ext,
            bytes: existing.bytes,
          })
        } else {
          // Compute stat via re-verifying or reading disk size
          const abs = store.blobAbsolutePath(spec.sha256, spec.ext)
          const { stat } = await import('node:fs/promises')
          const info = await stat(abs)
          newBlobsMeta.set(spec.sha256, {
            sha256: spec.sha256,
            ext: spec.ext.replace(/^\.+/, ''),
            bytes: info.size,
          })
        }
        completedFiles++
        report(completedFiles, totalFiles, downloadedBytes, `已复用缓存 ${spec.label}`)
        return
      }

      const bytes = await fetchBytesStrict(spec.url)
      const actualHash = createHash('sha256').update(bytes).digest('hex')
      if (actualHash !== spec.sha256) {
        throw new Error(`SHA-256 mismatch for ${spec.url}`)
      }
      const saved = await store.putBlob(bytes, spec.ext, spec.sha256)
      newBlobsMeta.set(saved.sha256, {
        sha256: saved.sha256,
        ext: saved.ext,
        bytes: saved.bytes,
      })
      downloadedBytes += saved.bytes
      completedFiles++
      report(completedFiles, totalFiles, downloadedBytes, spec.label)
    })
  }

  const savedThumbs = new Map<string, string>()
  for (const spec of thumbTasks) {
    taskQueue.push(async () => {
      const abs = store.resolveSafeFile(spec.relPath)
      if (abs && existsSync(abs)) {
        savedThumbs.set(spec.thumbKey, spec.relPath)
        completedFiles++
        report(completedFiles, totalFiles, downloadedBytes, spec.label)
        return
      }
      for (const candidateUrl of spec.urls) {
        try {
          const res = await fetch(candidateUrl)
          if (!res.ok) continue
          const bytes = new Uint8Array(await res.arrayBuffer())
          await store.writeAuxiliaryFile(spec.relPath, bytes)
          savedThumbs.set(spec.thumbKey, spec.relPath)
          downloadedBytes += bytes.byteLength
          break
        } catch {
          // Try next fallback URL if any
        }
      }
      completedFiles++
      report(completedFiles, totalFiles, downloadedBytes, spec.label)
    })
  }

  const runWorker = async () => {
    while (taskQueue.length > 0) {
      const next = taskQueue.shift()
      if (next) await next()
    }
  }
  await Promise.all(Array.from({ length: Math.min(WORKER_COUNT, taskQueue.length || 1) }, runWorker))

  // 4. Commit asset docs, masterdata, translations, and manifest under write lock
  return store.withLock(async () => {
    const manifest = await store.readManifest()

    for (const [assetName, doc] of assetDocsToWrite) {
      const rel = `assets/${server}/${assetName}.asset.json`
      await store.writeAuxiliaryFile(rel, `${JSON.stringify(doc)}\n`)
      manifest.assets[`${server}:${assetName}`] = rel
    }

    for (const [roleKey, sha] of roleBlobsToWrite) {
      manifest.roleBlobs[roleKey] = sha
    }

    for (const [thumbKey, rel] of savedThumbs) {
      manifest.thumbnails[thumbKey] = rel
    }

    if (masterEntriesToMerge.size > 0) {
      await store.mergeCostumeMasterdata(server, [...masterEntriesToMerge.values()])
      if (!manifest.masterdataServers.includes(server)) {
        manifest.masterdataServers.push(server)
      }
    }

    await store.mergeTranslations(translationsSubset)
    if (
      Object.keys(translationsSubset.name ?? {}).length > 0 ||
      Object.keys(translationsSubset.colorName ?? {}).length > 0
    ) {
      manifest.hasTranslations = true
    }

    const nowIso = new Date().toISOString()
    for (const pkg of packages) {
      store.registerItemInManifest(
        manifest,
        {
          id: pkg.id,
          kind: pkg.kind,
          server: pkg.server,
          characterId: pkg.characterId,
          unit: pkg.unit,
          targetId: pkg.targetId,
          targetKey: pkg.targetKey,
          label: pkg.label,
          blobs: [...pkg.blobs],
          files: [...pkg.files],
          savedAt: nowIso,
        },
        newBlobsMeta,
      )
    }

    await store.writeManifest(manifest)
    return manifest
  })
}
