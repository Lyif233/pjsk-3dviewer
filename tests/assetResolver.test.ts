import { describe, expect, it } from 'vitest'
import { AssetResolver } from '../src/lib/resolver/AssetResolver.ts'

const SAMPLE_HASH = 'a'.repeat(64)
const ROLE_HASH = 'b'.repeat(64)

describe('AssetResolver', () => {
  it('falls back to version-locked CDN URL when blob is not cached locally', () => {
    const resolver = new AssetResolver({
      server: 'cn',
      publishedVersion: '6.4.0-29-7ac5c8a49a3e',
    })

    const resolved = resolver.resolveBlobUrl(SAMPLE_HASH, 'costume/model/body.glb')
    expect(resolved).toEqual({
      sha256: SAMPLE_HASH,
      source: 'cdn',
      url: 'https://storage.pjsk.moe/cn@6.4.0-29-7ac5c8a49a3e/costume/model/body.glb',
    })
  })

  it('resolves to local /api/cache/blob/:sha256 across published_version updates and lists offline roles', async () => {
    const resolver = new AssetResolver({
      server: 'cn',
      publishedVersion: '9.9.9-future',
      offlineOnly: true,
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
          [ROLE_HASH]: {
            sha256: ROLE_HASH,
            ext: 'json',
            bytes: 2048,
            refCount: 1,
          },
        },
        assets: {},
        roleBlobs: {
          'cn:21-piapro': ROLE_HASH,
          'jp:1-light_sound': ROLE_HASH,
        },
        thumbnails: {
          'chara:21': 'thumbnails/chara/chr_ts_21.png',
        },
        masterdataServers: ['cn'],
        hasTranslations: true,
        items: {},
      },
    })

    const resolved = resolver.resolveBlobUrl(SAMPLE_HASH, 'costume/model/body.glb')
    expect(resolved).toEqual({
      sha256: SAMPLE_HASH,
      source: 'local',
      url: `/api/cache/blob/${SAMPLE_HASH}`,
    })

    expect(resolver.resolveCharacterIconUrl(21)).toBe(
      '/api/cache/file/thumbnails/chara/chr_ts_21.png',
    )

    const { roles, offlineFallback } = await resolver.openRoles()
    expect(offlineFallback).toBe(true)
    expect(roles).toEqual([{ characterId: 21, unit: 'piapro' }])
  })
})
