import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type {
  CachedBlobMeta,
  CachedItemMeta,
  CacheManifestSnapshot,
  CostumeTranslations,
  ICostumeInfo,
} from '../src/types/costume3d.ts'

export type { CachedBlobMeta, CachedItemMeta, CacheManifestSnapshot }

const SHA256_RE = /^[a-f0-9]{64}$/

export function createEmptyManifest(): CacheManifestSnapshot {
  return {
    version: 1,
    updatedAt: null,
    totalBytes: 0,
    blobs: {},
    assets: {},
    roleBlobs: {},
    thumbnails: {},
    masterdataServers: [],
    hasTranslations: false,
    items: {},
  }
}

export function isValidSha256(hash: string): boolean {
  return SHA256_RE.test(hash)
}

export class LocalCacheStore {
  readonly rootDir: string
  private writeLock: Promise<void> = Promise.resolve()

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir)
  }

  get manifestPath(): string {
    return path.join(this.rootDir, 'manifest.json')
  }

  hasDiskCache(): boolean {
    return existsSync(this.manifestPath)
  }

  /** Serializes manifest/file mutations so concurrent cache jobs never race on `manifest.json`. */
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.writeLock
    let release!: () => void
    this.writeLock = new Promise<void>((resolve) => {
      release = resolve
    })
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }

  blobRelativePath(sha256: string, ext: string): string {
    if (!isValidSha256(sha256)) {
      throw new Error(`Invalid sha256: ${sha256}`)
    }
    const cleanExt = ext.replace(/^\.+/, '') || 'bin'
    return path.posix.join('blobs', sha256.slice(0, 2), `${sha256}.${cleanExt}`)
  }

  blobAbsolutePath(sha256: string, ext: string): string {
    return path.join(this.rootDir, this.blobRelativePath(sha256, ext))
  }

  resolveSafeFile(relativePath: string): string | null {
    const normalized = path.posix
      .normalize(relativePath.replace(/\\/g, '/'))
      .replace(/^\/+/, '')
    if (!normalized || normalized.startsWith('..') || normalized.includes('/../')) {
      return null
    }
    const resolved = path.resolve(this.rootDir, normalized)
    if (resolved !== this.rootDir && !resolved.startsWith(`${this.rootDir}${path.sep}`)) {
      return null
    }
    return resolved
  }

  /**
   * Reads `cache/manifest.json` without creating any directories or files on miss
   * ("零静默落盘" / zero silent disk writes).
   */
  async readManifest(): Promise<CacheManifestSnapshot> {
    if (!existsSync(this.manifestPath)) {
      return createEmptyManifest()
    }
    const raw = await readFile(this.manifestPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<CacheManifestSnapshot>
    return {
      version: 1,
      updatedAt: parsed.updatedAt ?? null,
      totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : 0,
      blobs: parsed.blobs ?? {},
      assets: parsed.assets ?? {},
      roleBlobs: parsed.roleBlobs ?? {},
      thumbnails: parsed.thumbnails ?? {},
      masterdataServers: parsed.masterdataServers ?? [],
      hasTranslations: Boolean(parsed.hasTranslations),
      items: parsed.items ?? {},
    }
  }

  async writeManifest(manifest: CacheManifestSnapshot): Promise<void> {
    await mkdir(this.rootDir, { recursive: true })
    manifest.totalBytes = Object.values(manifest.blobs).reduce((sum, b) => sum + b.bytes, 0)
    manifest.updatedAt = new Date().toISOString()
    await writeFile(this.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  }

  hasBlobOnDisk(sha256: string, ext: string): boolean {
    if (!isValidSha256(sha256)) return false
    return existsSync(this.blobAbsolutePath(sha256, ext))
  }

  async putBlob(
    data: Uint8Array,
    ext: string,
    expectedSha256?: string,
  ): Promise<CachedBlobMeta> {
    const actualSha256 = createHash('sha256').update(data).digest('hex')
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      throw new Error(`SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}`)
    }
    const cleanExt = ext.replace(/^\.+/, '') || 'bin'
    const target = this.blobAbsolutePath(actualSha256, cleanExt)
    if (!existsSync(target)) {
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, data)
    }
    const info = await stat(target)
    return {
      sha256: actualSha256,
      ext: cleanExt,
      bytes: info.size,
      refCount: 0,
    }
  }

  async writeAuxiliaryFile(relativePath: string, data: Uint8Array | string): Promise<string> {
    const normalized = path.posix
      .normalize(relativePath.replace(/\\/g, '/'))
      .replace(/^\/+/, '')
    const abs = this.resolveSafeFile(normalized)
    if (!abs) throw new Error(`Unsafe cache path: ${relativePath}`)
    await mkdir(path.dirname(abs), { recursive: true })
    await writeFile(abs, data)
    return normalized
  }

  async mergeCostumeMasterdata(server: string, entries: ICostumeInfo[]): Promise<void> {
    if (!entries.length) return
    const rel = `masterdata/${server}-costumes.json`
    const abs = this.resolveSafeFile(rel)
    if (!abs) return
    let current: Record<string, ICostumeInfo> = {}
    if (existsSync(abs)) {
      try {
        current = JSON.parse(await readFile(abs, 'utf8')) as Record<string, ICostumeInfo>
      } catch {
        current = {}
      }
    }
    for (const info of entries) {
      current[String(info.costumeNumber)] = info
    }
    await this.writeAuxiliaryFile(rel, `${JSON.stringify(current, null, 2)}\n`)
  }

  async mergeTranslations(subset: CostumeTranslations): Promise<void> {
    const hasAny =
      Object.keys(subset.name ?? {}).length > 0 ||
      Object.keys(subset.colorName ?? {}).length > 0 ||
      Object.keys(subset.designer ?? {}).length > 0
    if (!hasAny) return

    const rel = 'masterdata/zh-CN-translations.json'
    const abs = this.resolveSafeFile(rel)
    if (!abs) return
    let current: CostumeTranslations = { name: {}, colorName: {}, designer: {} }
    if (existsSync(abs)) {
      try {
        current = JSON.parse(await readFile(abs, 'utf8')) as CostumeTranslations
      } catch {
        current = { name: {}, colorName: {}, designer: {} }
      }
    }
    const merged: CostumeTranslations = {
      name: { ...current.name, ...subset.name },
      colorName: { ...current.colorName, ...subset.colorName },
      designer: { ...current.designer, ...subset.designer },
    }
    await this.writeAuxiliaryFile(rel, `${JSON.stringify(merged, null, 2)}\n`)
  }

  /**
   * Registers or refreshes a cached item and updates blob reference counts atomically.
   */
  registerItemInManifest(
    manifest: CacheManifestSnapshot,
    item: Omit<CachedItemMeta, 'bytes'>,
    newBlobs: Map<string, Omit<CachedBlobMeta, 'refCount'>>,
  ): void {
    const uniqueBlobs = [...new Set(item.blobs)]
    const existing = manifest.items[item.id]

    // If overwriting an existing item, release its previous refCounts first
    if (existing) {
      for (const oldHash of existing.blobs) {
        const b = manifest.blobs[oldHash]
        if (b) b.refCount = Math.max(0, b.refCount - 1)
      }
    }

    let itemBytes = 0
    for (const sha of uniqueBlobs) {
      const meta = manifest.blobs[sha] ?? newBlobs.get(sha)
      if (!meta) continue
      const currentRef = manifest.blobs[sha]?.refCount ?? 0
      manifest.blobs[sha] = {
        sha256: meta.sha256,
        ext: meta.ext,
        bytes: meta.bytes,
        refCount: currentRef + 1,
      }
      itemBytes += meta.bytes
    }

    // Clean any blobs that dropped to 0 during an item update
    for (const [sha, b] of Object.entries(manifest.blobs)) {
      if (b.refCount <= 0) {
        delete manifest.blobs[sha]
      }
    }

    manifest.items[item.id] = {
      ...item,
      blobs: uniqueBlobs,
      files: [...new Set(item.files)],
      bytes: itemBytes,
    }
  }

  private async deleteSingleItemFromManifest(
    manifest: CacheManifestSnapshot,
    itemId: string,
  ): Promise<void> {
    const item = manifest.items[itemId]
    if (!item) return

    for (const sha256 of item.blobs) {
      const blob = manifest.blobs[sha256]
      if (!blob) continue
      blob.refCount = Math.max(0, blob.refCount - 1)
      if (blob.refCount === 0) {
        const blobPath = this.blobAbsolutePath(blob.sha256, blob.ext)
        await unlink(blobPath).catch(() => undefined)
        delete manifest.blobs[sha256]
      }
    }

    delete manifest.items[itemId]

    // Clean roleBlobs entry if neither role-base nor motion package remains for this role
    if (item.kind === 'role-base' || item.kind === 'motion') {
      const roleKey = `${item.server}:${item.characterId}-${item.unit}`
      const hasRoleCatalogOwner =
        Boolean(manifest.items[`role-base:${roleKey}`]) ||
        Boolean(manifest.items[`motion:${roleKey}`])
      if (!hasRoleCatalogOwner) {
        delete manifest.roleBlobs[roleKey]
      }
    }
  }

  /**
   * Removes a single item (and auto-cleans its role-base if no wardrobe items remain for that role).
   */
  async removeItem(itemId: string): Promise<CacheManifestSnapshot> {
    return this.withLock(async () => {
      const manifest = await this.readManifest()
      const target = manifest.items[itemId]
      if (!target) return manifest

      await this.deleteSingleItemFromManifest(manifest, itemId)

      // Auto-remove role-base when the last wardrobe item (costume/hair/head) for `(server, characterId, unit)` is removed
      if (target.kind !== 'role-base' && target.kind !== 'motion') {
        const hasRemainingForRole = Object.values(manifest.items).some(
          (other) =>
            other.kind !== 'role-base' &&
            other.kind !== 'motion' &&
            other.server === target.server &&
            other.characterId === target.characterId &&
            other.unit === target.unit,
        )
        if (!hasRemainingForRole) {
          const baseId = `role-base:${target.server}:${target.characterId}-${target.unit}`
          await this.deleteSingleItemFromManifest(manifest, baseId)
        }
      }

      return this.finalizeAfterRemoval(manifest)
    })
  }

  /**
   * Removes all cached items for a character (optionally scoped to `server` and/or `unit`).
   */
  async removeCharacterItems(filter: {
    characterId: number
    server?: string
    unit?: string
  }): Promise<CacheManifestSnapshot> {
    return this.withLock(async () => {
      const manifest = await this.readManifest()
      const matchingIds = Object.values(manifest.items)
        .filter(
          (item) =>
            item.characterId === filter.characterId &&
            (!filter.server || item.server === filter.server) &&
            (!filter.unit || item.unit === filter.unit),
        )
        .map((item) => item.id)

      for (const id of matchingIds) {
        await this.deleteSingleItemFromManifest(manifest, id)
      }

      return this.finalizeAfterRemoval(manifest)
    })
  }

  private async finalizeAfterRemoval(
    manifest: CacheManifestSnapshot,
  ): Promise<CacheManifestSnapshot> {
    // Prune unreferenced auxiliary files (assets & thumbnails)
    const referencedFiles = new Set<string>()
    for (const item of Object.values(manifest.items)) {
      for (const f of item.files) referencedFiles.add(f)
    }

    for (const [key, relPath] of Object.entries(manifest.assets)) {
      if (!referencedFiles.has(relPath)) {
        const abs = this.resolveSafeFile(relPath)
        if (abs) await unlink(abs).catch(() => undefined)
        delete manifest.assets[key]
      }
    }

    for (const [key, relPath] of Object.entries(manifest.thumbnails)) {
      if (!referencedFiles.has(relPath)) {
        const abs = this.resolveSafeFile(relPath)
        if (abs) await unlink(abs).catch(() => undefined)
        delete manifest.thumbnails[key]
      }
    }

    if (Object.keys(manifest.items).length === 0 && Object.keys(manifest.blobs).length === 0) {
      await rm(this.rootDir, { recursive: true, force: true }).catch(() => undefined)
      return createEmptyManifest()
    }

    await this.writeManifest(manifest)
    return manifest
  }
}
