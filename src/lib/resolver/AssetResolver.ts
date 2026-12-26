import { ASSET_DOMAINS, type AssetLine, type Costume3dServer } from '@/lib/config'

export interface LocalCacheSnapshot {
  version: 1
  updatedAt: string | null
  totalBytes: number
  blobs: Record<string, { sha256: string; ext: string; bytes: number; refCount: number }>
  assets: Record<string, string>
  items: Record<string, unknown>
}

export interface AssetResolverOptions {
  server: Costume3dServer
  line?: AssetLine
  publishedVersion?: string
  manifest?: LocalCacheSnapshot | null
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
  private manifest: LocalCacheSnapshot | null

  constructor(options: AssetResolverOptions) {
    this.server = options.server
    this.line = options.line ?? 'main'
    this.publishedVersion = options.publishedVersion ?? null
    this.manifest = options.manifest ?? null
  }

  lockVersion(version: string): void {
    this.publishedVersion = version
  }

  updateManifest(manifest: LocalCacheSnapshot | null): void {
    this.manifest = manifest
  }

  get onlineRootUrl(): string {
    const domain = ASSET_DOMAINS[this.line]
    const view = this.publishedVersion ? `${this.server}@${this.publishedVersion}` : this.server
    return `${domain}/${view}/`
  }

  hasCachedBlob(sha256: string): boolean {
    return Boolean(this.manifest?.blobs[sha256])
  }

  resolveBlobUrl(sha256: string, onlineRelativePath: string): { url: string; source: 'local' | 'cdn' } {
    if (this.hasCachedBlob(sha256)) {
      return {
        url: `/api/cache/blob/${sha256}`,
        source: 'local',
      }
    }
    const cleanRel = onlineRelativePath.replace(/^\/+/, '')
    return {
      url: `${this.onlineRootUrl}${cleanRel}`,
      source: 'cdn',
    }
  }
}
