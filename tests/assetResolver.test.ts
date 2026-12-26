import { describe, expect, it } from 'vitest'
import { AssetResolver } from '../src/lib/resolver/AssetResolver'

const SAMPLE_HASH = 'a'.repeat(64)

describe('AssetResolver', () => {
  it('falls back to version-locked CDN URL when blob is not cached locally', () => {
    const resolver = new AssetResolver({
      server: 'cn',
      publishedVersion: '6.4.0-29-7ac5c8a49a3e',
    })

    const resolved = resolver.resolveBlobUrl(SAMPLE_HASH, 'costume/model/body.glb')
    expect(resolved).toEqual({
      source: 'cdn',
      url: 'https://storage.pjsk.moe/cn@6.4.0-29-7ac5c8a49a3e/costume/model/body.glb',
    })
  })

  it('resolves to local /api/cache/blob/:sha256 when present in manifest across version updates', () => {
    const resolver = new AssetResolver({
      server: 'cn',
      publishedVersion: '9.9.9-future',
      manifest: {
        version: 1,
        updatedAt: '2026-12-25T00:00:00.000Z',
        totalBytes: 1024,
        blobs: {
          [SAMPLE_HASH]: {
            sha256: SAMPLE_HASH,
            ext: 'glb',
            bytes: 1024,
            refCount: 1,
          },
        },
        assets: {},
        items: {},
      },
    })

    const resolved = resolver.resolveBlobUrl(SAMPLE_HASH, 'costume/model/body.glb')
    expect(resolved).toEqual({
      source: 'local',
      url: `/api/cache/blob/${SAMPLE_HASH}`,
    })
  })
})
