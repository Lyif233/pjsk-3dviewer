import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

export interface CachedBlobEntry {
  sha256: string
  ext: string
  bytes: number
  refCount: number
}

export interface CachedItemEntry {
  id: string
  kind: 'role-base' | 'costume' | 'hair' | 'head'
  server: string
  characterId: number
  unit?: string
  targetId: number
  label: string
  blobs: string[]
  files: string[]
  savedAt: string
}

export interface CacheManifest {
  version: 1
  updatedAt: string | null
  totalBytes: number
  blobs: Record<string, CachedBlobEntry>
  assets: Record<string, string>
  items: Record<string, CachedItemEntry>
}

const SHA256_RE = /^[a-f0-9]{64}$/

export function createEmptyManifest(): CacheManifest {
  return {
    version: 1,
    updatedAt: null,
    totalBytes: 0,
    blobs: {},
    assets: {},
    items: {},
  }
}

export function isValidSha256(hash: string): boolean {
  return SHA256_RE.test(hash)
}

export class LocalCacheStore {
  readonly rootDir: string

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir)
  }

  get manifestPath(): string {
    return path.join(this.rootDir, 'manifest.json')
  }

  hasDiskCache(): boolean {
    return existsSync(this.manifestPath)
  }

  blobRelativePath(sha256: string, ext: string): string {
    if (!isValidSha256(sha256)) {
      throw new Error(`Invalid sha256: ${sha256}`)
    }
    const cleanExt = ext.replace(/^\.+/, '') || 'bin'
    return path.join('blobs', sha256.slice(0, 2), `${sha256}.${cleanExt}`)
  }

  blobAbsolutePath(sha256: string, ext: string): string {
    return path.join(this.rootDir, this.blobRelativePath(sha256, ext))
  }

  /**
   * Safe path resolution inside `cache/` preventing directory traversal.
   */
  resolveSafeFile(relativePath: string): string | null {
    const normalized = path.posix.normalize(relativePath.replace(/\\/g, '/')).replace(/^\/+/, '')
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
  async readManifest(): Promise<CacheManifest> {
    if (!existsSync(this.manifestPath)) {
      return createEmptyManifest()
    }
    const raw = await readFile(this.manifestPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<CacheManifest>
    return {
      version: 1,
      updatedAt: parsed.updatedAt ?? null,
      totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : 0,
      blobs: parsed.blobs ?? {},
      assets: parsed.assets ?? {},
      items: parsed.items ?? {},
    }
  }

  async writeManifest(manifest: CacheManifest): Promise<void> {
    await mkdir(this.rootDir, { recursive: true })
    manifest.totalBytes = Object.values(manifest.blobs).reduce((sum, b) => sum + b.bytes, 0)
    manifest.updatedAt = new Date().toISOString()
    await writeFile(this.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  }

  /**
   * Stores a content-addressed blob only when explicitly triggered by a manual cache action.
   */
  async putBlob(data: Uint8Array, ext: string, expectedSha256?: string): Promise<CachedBlobEntry> {
    const actualSha256 = createHash('sha256').update(data).digest('hex')
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      throw new Error(`SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}`)
    }
    const target = this.blobAbsolutePath(actualSha256, ext)
    if (!existsSync(target)) {
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, data)
    }
    const info = await stat(target)
    return {
      sha256: actualSha256,
      ext: ext.replace(/^\.+/, '') || 'bin',
      bytes: info.size,
      refCount: 0,
    }
  }

  /**
   * Removes an item from the manifest and physically deletes any blobs whose refCount drops to 0.
   */
  async removeItem(itemId: string): Promise<CacheManifest> {
    const manifest = await this.readManifest()
    const item = manifest.items[itemId]
    if (!item) {
      return manifest
    }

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

    if (Object.keys(manifest.items).length === 0 && Object.keys(manifest.blobs).length === 0) {
      await rm(this.manifestPath, { force: true })
      return createEmptyManifest()
    }

    await this.writeManifest(manifest)
    return manifest
  }
}
