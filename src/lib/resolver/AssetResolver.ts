import { getUnitByField } from '@/lib/characters'
import {
  ASSET_DOMAINS,
  COSTUME3D_FORMATS,
  COSTUME3D_FORMS,
  MOE_STATIC_BASE_URL,
  type AssetLine,
  type Costume3dServer,
} from '@/lib/config'
import type {
  CacheManifestSnapshot,
  Costume3dAssetDocument,
  Costume3dCatalog,
  Costume3dClip,
  Costume3dComponents,
  Costume3dCostume,
  Costume3dDirectoryListing,
  Costume3dFile,
  Costume3dOptionalTransformDocument,
} from '@/types/costume3d'
import { fetchUnlessStalled } from './request'

const ROLE_DIRECTORY = 'costume/role/'
const ASSET_DOCUMENT = '.asset.json'

export class Costume3dUnavailableError extends Error {
  readonly reason: 'region' | 'format' | 'network'

  constructor(reason: 'region' | 'format' | 'network', detail?: string) {
    super(`costume3d_unavailable:${reason}${detail ? `:${detail}` : ''}`)
    this.reason = reason
  }
}

export class Costume3dDocumentError extends Error {
  readonly reason: 'missing' | 'failed' | 'format'

  constructor(reason: 'missing' | 'failed' | 'format', detail?: string) {
    super(`costume3d_document:${reason}${detail ? `:${detail}` : ''}`)
    this.reason = reason
  }
}

export interface RoleRef {
  characterId: number
  unit: string
}

export interface AssetResolverOptions {
  server: Costume3dServer
  line?: AssetLine
  publishedVersion?: string | null
  manifest?: CacheManifestSnapshot | null
  offlineOnly?: boolean
}

function parseRoleKey(key: string): RoleRef | null {
  const match = /^(\d+)-([a-z_]+)$/.exec(key)
  return match ? { characterId: Number(match[1]), unit: match[2] } : null
}

function requireVersion(doc: { format?: string; version?: number }, format: string): void {
  if (doc.format !== format || doc.version !== COSTUME3D_FORMATS[format]) {
    throw new Costume3dUnavailableError('format', `${doc.format} ${doc.version}`)
  }
}

function checkDocumentError(doc: { error?: { code: string } }): void {
  if (doc.error) throw new Costume3dDocumentError('failed', doc.error.code)
}

function memoizeAsync<K, T>(
  cache: Map<K, Promise<T>>,
  key: K,
  loader: () => Promise<T>,
): Promise<T> {
  let pending = cache.get(key)
  if (!pending) {
    pending = loader()
    pending.catch(() => cache.delete(key))
    cache.set(key, pending)
  }
  return pending
}

/**
 * Local-first unified asset resolver (Architecture Contract #3: AssetResolver).
 * Resolution order:
 *   1. Check local cache manifest index (`cache/manifest.json`)
 *   2. Hit -> serve from local `/api/cache/blob/:sha256` or `/api/cache/file/...`
 *   3. Miss -> serve from online CDN (`<base>/<server>@<published_version>/...`) with zero silent disk writes.
 */
export class AssetResolver {
  readonly server: Costume3dServer
  readonly line: AssetLine
  private publishedVersion: string | null
  private manifest: CacheManifestSnapshot | null
  private offlineOnly: boolean

  private readonly directRoleFiles = new Set<string>()
  private readonly jsonCache = new Map<string, Promise<unknown>>()
  private readonly assetCache = new Map<string, Promise<Costume3dAssetDocument>>()
  private readonly catalogCache = new Map<string, Promise<Costume3dCatalog>>()
  private readonly costumeCache = new Map<number, Promise<Costume3dCostume>>()
  private readonly listingCache = new Map<string, Promise<string[]>>()
  private readonly optionalTransformCache = new Map<
    string,
    Promise<Costume3dOptionalTransformDocument | null>
  >()

  constructor(options: AssetResolverOptions) {
    this.server = options.server
    this.line = options.line ?? 'main'
    this.publishedVersion = options.publishedVersion ?? null
    this.manifest = options.manifest ?? null
    this.offlineOnly = options.offlineOnly ?? false
  }

  lockVersion(version: string): void {
    this.publishedVersion = version
  }

  get lockedVersion(): string | null {
    return this.publishedVersion
  }

  updateManifest(manifest: CacheManifestSnapshot | null): void {
    this.manifest = manifest
  }

  setOfflineOnly(offlineOnly: boolean): void {
    this.offlineOnly = offlineOnly
  }

  get isOfflineOnly(): boolean {
    return this.offlineOnly
  }

  get canonicalSourceUrl(): string {
    return `${ASSET_DOMAINS[this.line]}/${this.server}/`
  }

  get onlineRootUrl(): string {
    const domain = ASSET_DOMAINS[this.line]
    const view = this.publishedVersion ? `${this.server}@${this.publishedVersion}` : this.server
    return `${domain}/${view}/`
  }

  hasCachedBlob(sha256: string): boolean {
    return Boolean(this.manifest?.blobs[sha256])
  }

  resolveBlobUrl(sha256: string, onlineRelativePath: string): Costume3dFile {
    if (this.hasCachedBlob(sha256)) {
      return {
        sha256,
        url: `/api/cache/blob/${sha256}`,
        source: 'local',
      }
    }
    const cleanRel = onlineRelativePath.replace(/^\/+/, '')
    return {
      sha256,
      url: `${this.onlineRootUrl}${cleanRel}`,
      source: 'cdn',
    }
  }

  resolveCharacterIconUrl(characterId: number): string {
    const cached = this.manifest?.thumbnails?.[`chara:${characterId}`]
    if (cached) return `/api/cache/file/${cached}`
    return `${MOE_STATIC_BASE_URL}/assets/chr_ts_${characterId}.png`
  }

  resolveUnitIconUrl(unitField: string): string {
    const cached = this.manifest?.thumbnails?.[`unit:${unitField}`]
    if (cached) return `/api/cache/file/${cached}`
    const code = getUnitByField(unitField)?.tabCode ?? 'vs'
    return `${ASSET_DOMAINS[this.line]}/client/jp/player/loose/Sprite/icon_tab_unit_${code}_on/image.png`
  }

  resolveCostumeThumbnailUrl(assetbundleName: string, fallbackRegion?: Costume3dServer): string {
    const region = fallbackRegion ?? this.server
    const cached =
      this.manifest?.thumbnails?.[`${region}:${assetbundleName}`] ??
      this.manifest?.thumbnails?.[`jp:${assetbundleName}`]
    if (cached) return `/api/cache/file/${cached}`
    return `${ASSET_DOMAINS[this.line]}/sekai-${region}-assets/thumbnail/costume/${assetbundleName}.webp`
  }

  getCachedRolesForServer(): RoleRef[] {
    if (!this.manifest?.roleBlobs) return []
    const prefix = `${this.server}:`
    const roles: RoleRef[] = []
    for (const fullKey of Object.keys(this.manifest.roleBlobs)) {
      if (!fullKey.startsWith(prefix)) continue
      const parsed = parseRoleKey(fullKey.slice(prefix.length))
      if (parsed) roles.push(parsed)
    }
    return roles.sort((a, b) => a.characterId - b.characterId || a.unit.localeCompare(b.unit))
  }

  async openRoles(): Promise<{ roles: RoleRef[]; offlineFallback: boolean }> {
    const cachedRoles = this.getCachedRolesForServer()
    if (this.offlineOnly) {
      return { roles: cachedRoles, offlineFallback: true }
    }

    try {
      const listing = await this.fetchJson<Costume3dDirectoryListing>(
        `${this.canonicalSourceUrl}${ROLE_DIRECTORY}`,
      )
      requireVersion(listing, 'directory-listing')
      this.publishedVersion = listing.published_version

      const listedNames = new Set(listing.files.map((f) => f.name))
      const roleMap = new Map<string, RoleRef>()

      for (const file of listing.files) {
        if (!file.name.endsWith(ASSET_DOCUMENT)) continue
        const stem = file.name.slice(0, -ASSET_DOCUMENT.length)
        const rolePath = `${ROLE_DIRECTORY}${stem}`
        if (listedNames.has(`${stem}.json`)) {
          this.directRoleFiles.add(rolePath)
        }
        const parsed = parseRoleKey(stem)
        if (parsed) roleMap.set(`${parsed.characterId}-${parsed.unit}`, parsed)
      }

      for (const cached of cachedRoles) {
        const key = `${cached.characterId}-${cached.unit}`
        if (!roleMap.has(key)) roleMap.set(key, cached)
      }

      const roles = [...roleMap.values()].sort(
        (a, b) => a.characterId - b.characterId || a.unit.localeCompare(b.unit),
      )
      return { roles, offlineFallback: false }
    } catch (error) {
      if (cachedRoles.length > 0) {
        return { roles: cachedRoles, offlineFallback: true }
      }
      if (error instanceof Costume3dUnavailableError) throw error
      throw new Costume3dUnavailableError(
        'network',
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  private fetchJson<T>(url: string): Promise<T> {
    return memoizeAsync(this.jsonCache, url, async () => {
      const response = await fetchUnlessStalled(url)
      if (!response.ok) throw new Error(`${response.status} ${url}`)
      return (await response.json()) as unknown
    }) as Promise<T>
  }

  loadAsset(name: string): Promise<Costume3dAssetDocument> {
    return memoizeAsync(this.assetCache, name, async () => {
      const localRel = this.manifest?.assets?.[`${this.server}:${name}`]
      let doc: Costume3dAssetDocument | null = null

      if (localRel) {
        const res = await fetchUnlessStalled(`/api/cache/file/${localRel}`)
        if (res.ok) {
          doc = (await res.json()) as Costume3dAssetDocument
        }
      }

      if (!doc) {
        if (this.offlineOnly) {
          throw new Costume3dDocumentError('missing', name)
        }
        const response = await fetchUnlessStalled(`${this.onlineRootUrl}${name}${ASSET_DOCUMENT}`)
        if (response.status === 404) throw new Costume3dDocumentError('missing', name)
        if (!response.ok) throw new Error(`${response.status} ${name}`)
        doc = (await response.json()) as Costume3dAssetDocument
      }

      requireVersion(doc, 'asset')
      const expectedFormVersion = COSTUME3D_FORMS[doc.form]
      if (expectedFormVersion !== undefined && doc.form_version !== expectedFormVersion) {
        throw new Costume3dDocumentError('format', `${doc.form} ${doc.form_version}`)
      }
      return doc
    })
  }

  file(asset: Costume3dAssetDocument, role: string): Costume3dFile | null {
    const member = asset.members.find((entry) => entry.role === role)
    if (!member) return null
    const relBase = asset.members.length === 1 ? asset.name : `${asset.name}/${role}`
    const relPath = `${relBase}.${member.extension}`
    if (this.offlineOnly && !this.hasCachedBlob(member.sha256)) {
      throw new Costume3dDocumentError('missing', `${asset.name}#${role}`)
    }
    return this.resolveBlobUrl(member.sha256, relPath)
  }

  member(asset: Costume3dAssetDocument, role: string): Costume3dFile {
    const resolved = this.file(asset, role)
    if (!resolved) throw new Costume3dDocumentError('missing', `${asset.name}#${role}`)
    return resolved
  }

  async readMember<T extends { format?: string; version?: number; error?: { code: string } }>(
    asset: Costume3dAssetDocument,
    role: string,
    format: string,
  ): Promise<T> {
    const fileRef = this.member(asset, role)
    const doc = await this.fetchJson<T>(fileRef.url)
    requireVersion(doc, format)
    checkDocumentError(doc)
    return doc
  }

  loadRoleCatalog(role: RoleRef): Promise<Costume3dCatalog> {
    const stem = `${role.characterId}-${role.unit}`
    const roleAssetName = `${ROLE_DIRECTORY}${stem}`
    return memoizeAsync(this.catalogCache, stem, async () => {
      const localSha = this.manifest?.roleBlobs?.[`${this.server}:${stem}`]
      if (localSha && this.hasCachedBlob(localSha)) {
        const doc = await this.fetchJson<Costume3dCatalog & { error?: { code: string } }>(
          `/api/cache/blob/${localSha}`,
        )
        requireVersion(doc, 'costume-role')
        checkDocumentError(doc)
        return doc
      }

      if (this.offlineOnly) {
        throw new Costume3dDocumentError('missing', roleAssetName)
      }

      if (this.directRoleFiles.has(roleAssetName)) {
        const doc = await this.fetchJson<Costume3dCatalog & { error?: { code: string } }>(
          `${this.onlineRootUrl}${roleAssetName}.json`,
        )
        requireVersion(doc, 'costume-role')
        checkDocumentError(doc)
        return doc
      }

      const asset = await this.loadAsset(roleAssetName)
      return this.readMember<Costume3dCatalog>(asset, 'costume-role', 'costume-role')
    })
  }

  loadCostume(costumeNumber: number): Promise<Costume3dCostume> {
    return memoizeAsync(this.costumeCache, costumeNumber, async () => {
      const asset = await this.loadAsset(`costume/${costumeNumber}`)
      return this.readMember<Costume3dCostume>(asset, 'costume', 'costume')
    })
  }

  async loadComponents(asset: Costume3dAssetDocument): Promise<Costume3dComponents> {
    const member = asset.members.find((m) => m.role === 'components')
    if (!member) {
      return { format: 'components', version: 1, components: [] }
    }
    return this.readMember<Costume3dComponents>(asset, 'components', 'components')
  }

  loadClip(asset: Costume3dAssetDocument): Promise<Costume3dClip> {
    return this.readMember<Costume3dClip>(asset, 'motion', 'clip')
  }

  private directoryFiles(directory: string): Promise<string[]> {
    return memoizeAsync(this.listingCache, directory, async () => {
      if (this.offlineOnly) return []
      const res = await fetchUnlessStalled(`${this.onlineRootUrl}${directory}`)
      if (res.status === 404) return []
      if (!res.ok) throw new Error(`${res.status} ${directory}`)
      const listing = (await res.json()) as Costume3dDirectoryListing
      requireVersion(listing, 'directory-listing')
      return listing.files.map((f) => f.name)
    })
  }

  loadOptionalTransform(
    accessoryAssetName: string,
  ): Promise<Costume3dOptionalTransformDocument | null> {
    if (!accessoryAssetName.includes('/head_optional/')) {
      return Promise.resolve(null)
    }
    const transformAssetName = `${accessoryAssetName}@costume-optional-transform`
    return memoizeAsync(this.optionalTransformCache, accessoryAssetName, async () => {
      const hasLocalAsset = Boolean(this.manifest?.assets?.[`${this.server}:${transformAssetName}`])
      if (!hasLocalAsset) {
        if (this.offlineOnly) return null
        const slash = accessoryAssetName.lastIndexOf('/')
        if (slash < 0) return null
        const directory = accessoryAssetName.slice(0, slash + 1)
        const leaf = accessoryAssetName.slice(slash + 1)
        const assetFilename = `${leaf}@costume-optional-transform${ASSET_DOCUMENT}`
        const names = await this.directoryFiles(directory)
        if (!names.includes(assetFilename)) return null
      }

      try {
        const asset = await this.loadAsset(transformAssetName)
        return await this.readMember<Costume3dOptionalTransformDocument>(
          asset,
          'costume-optional-transform',
          'costume-optional-transform',
        )
      } catch (error) {
        if (
          error instanceof Costume3dDocumentError ||
          error instanceof Costume3dUnavailableError
        ) {
          return null
        }
        throw error
      }
    })
  }
}
