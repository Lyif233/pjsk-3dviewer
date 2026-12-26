import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalCacheStore } from '../server/cacheStore.ts'

const tempDirs: string[] = []

async function makeTempCacheRoot(): Promise<string> {
  const base = await mkdtemp(path.join(os.tmpdir(), 'pjsk-cache-test-'))
  tempDirs.push(base)
  return path.join(base, 'cache')
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

describe('LocalCacheStore', () => {
  it('reads empty manifest without creating cache directory on disk (zero silent writes)', async () => {
    const cacheDir = await makeTempCacheRoot()
    const store = new LocalCacheStore(cacheDir)

    const manifest = await store.readManifest()
    expect(manifest.version).toBe(1)
    expect(manifest.totalBytes).toBe(0)
    expect(existsSync(cacheDir)).toBe(false)
    expect(store.hasDiskCache()).toBe(false)
  })

  it('deduplicates shared blobs by sha256, tracks refCounts, and auto-cleans orphaned role-base', async () => {
    const cacheDir = await makeTempCacheRoot()
    const store = new LocalCacheStore(cacheDir)
    const sharedBytes = new TextEncoder().encode('shared-body-glb')
    const baseBytes = new TextEncoder().encode('role-catalog-json')

    const sharedBlob = await store.putBlob(sharedBytes, 'glb')
    const baseBlob = await store.putBlob(baseBytes, 'json')

    const manifest = await store.readManifest()
    const newBlobs = new Map([
      [sharedBlob.sha256, sharedBlob],
      [baseBlob.sha256, baseBlob],
    ])

    manifest.roleBlobs['cn:21-piapro'] = baseBlob.sha256
    store.registerItemInManifest(
      manifest,
      {
        id: 'role-base:cn:21-piapro',
        kind: 'role-base',
        server: 'cn',
        characterId: 21,
        unit: 'piapro',
        targetId: 21,
        label: '初音未来 · 基础包',
        blobs: [baseBlob.sha256],
        files: [],
        savedAt: new Date().toISOString(),
      },
      newBlobs,
    )

    store.registerItemInManifest(
      manifest,
      {
        id: 'costume:cn:21-piapro:1',
        kind: 'costume',
        server: 'cn',
        characterId: 21,
        unit: 'piapro',
        targetId: 1,
        label: 'Costume #1',
        blobs: [sharedBlob.sha256],
        files: [],
        savedAt: new Date().toISOString(),
      },
      newBlobs,
    )

    store.registerItemInManifest(
      manifest,
      {
        id: 'costume:cn:21-piapro:2',
        kind: 'costume',
        server: 'cn',
        characterId: 21,
        unit: 'piapro',
        targetId: 2,
        label: 'Costume #2',
        blobs: [sharedBlob.sha256],
        files: [],
        savedAt: new Date().toISOString(),
      },
      newBlobs,
    )
    await store.writeManifest(manifest)

    expect(manifest.blobs[sharedBlob.sha256]?.refCount).toBe(2)

    // Removing first costume keeps shared blob and role-base
    const afterFirst = await store.removeItem('costume:cn:21-piapro:1')
    expect(afterFirst.blobs[sharedBlob.sha256]?.refCount).toBe(1)
    expect(afterFirst.items['role-base:cn:21-piapro']).toBeDefined()
    expect(existsSync(store.blobAbsolutePath(sharedBlob.sha256, 'glb'))).toBe(true)

    // Removing final costume auto-removes orphaned role-base and cleans entire cache directory
    const afterSecond = await store.removeItem('costume:cn:21-piapro:2')
    expect(Object.keys(afterSecond.items)).toHaveLength(0)
    expect(Object.keys(afterSecond.blobs)).toHaveLength(0)
    expect(existsSync(store.blobAbsolutePath(sharedBlob.sha256, 'glb'))).toBe(false)
    expect(existsSync(store.blobAbsolutePath(baseBlob.sha256, 'json'))).toBe(false)
  })

  it('rejects path traversal outside cache root', async () => {
    const cacheDir = await makeTempCacheRoot()
    const store = new LocalCacheStore(cacheDir)

    expect(store.resolveSafeFile('../package.json')).toBeNull()
    expect(store.resolveSafeFile('assets/../../secret.txt')).toBeNull()
    expect(store.resolveSafeFile('thumbnails/icon.webp')).toBe(
      path.join(cacheDir, 'thumbnails', 'icon.webp'),
    )
  })

  it('tracks lightweight motion packages with refCount deduplication and roleBlobs cleanup', async () => {
    const cacheDir = await makeTempCacheRoot()
    const store = new LocalCacheStore(cacheDir)

    const motionClipBlob = await store.putBlob(new Uint8Array([10, 20, 30, 40]), 'bin')
    const roleJsonBlob = await store.putBlob(new TextEncoder().encode('{"role":{}}'), 'json')

    const manifest = await store.readManifest()
    const newBlobs = new Map([
      [motionClipBlob.sha256, motionClipBlob],
      [roleJsonBlob.sha256, roleJsonBlob],
    ])

    manifest.roleBlobs['jp:1-light_sound'] = roleJsonBlob.sha256
    store.registerItemInManifest(
      manifest,
      {
        id: 'motion:jp:1-light_sound',
        kind: 'motion',
        server: 'jp',
        characterId: 1,
        unit: 'light_sound',
        targetId: 1,
        label: '星乃一歌 · 动作包',
        blobs: [roleJsonBlob.sha256, motionClipBlob.sha256],
        files: [],
        savedAt: new Date().toISOString(),
      },
      newBlobs,
    )
    await store.writeManifest(manifest)

    expect(manifest.items['motion:jp:1-light_sound']?.kind).toBe('motion')
    expect(manifest.blobs[motionClipBlob.sha256]?.refCount).toBe(1)

    const afterRemove = await store.removeItem('motion:jp:1-light_sound')
    expect(Object.keys(afterRemove.items)).toHaveLength(0)
    expect(afterRemove.roleBlobs['jp:1-light_sound']).toBeUndefined()
    expect(existsSync(store.blobAbsolutePath(motionClipBlob.sha256, 'bin'))).toBe(false)
  })
})
