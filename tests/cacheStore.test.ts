import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalCacheStore } from '../server/cacheStore'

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

  it('stores content-addressed blobs by sha256 and garbage-collects unreferenced blobs', async () => {
    const cacheDir = await makeTempCacheRoot()
    const store = new LocalCacheStore(cacheDir)
    const payload = new TextEncoder().encode('mock-glb-binary')

    const blob = await store.putBlob(payload, 'glb')
    expect(blob.ext).toBe('glb')
    expect(blob.bytes).toBe(payload.byteLength)

    const blobDiskPath = store.blobAbsolutePath(blob.sha256, 'glb')
    expect(existsSync(blobDiskPath)).toBe(true)

    const manifest = await store.readManifest()
    manifest.blobs[blob.sha256] = { ...blob, refCount: 2 }
    manifest.items['costume:cn:21:1'] = {
      id: 'costume:cn:21:1',
      kind: 'costume',
      server: 'cn',
      characterId: 21,
      targetId: 1,
      label: 'Costume #1',
      blobs: [blob.sha256],
      files: [],
      savedAt: new Date().toISOString(),
    }
    manifest.items['costume:cn:21:2'] = {
      id: 'costume:cn:21:2',
      kind: 'costume',
      server: 'cn',
      characterId: 21,
      targetId: 2,
      label: 'Costume #2',
      blobs: [blob.sha256],
      files: [],
      savedAt: new Date().toISOString(),
    }
    await store.writeManifest(manifest)

    // Removing first item decrements refCount to 1 and keeps shared blob on disk
    const afterFirstRemove = await store.removeItem('costume:cn:21:1')
    expect(afterFirstRemove.blobs[blob.sha256]?.refCount).toBe(1)
    expect(existsSync(blobDiskPath)).toBe(true)

    // Removing final referencing item deletes physical blob and cleans up empty manifest
    const afterSecondRemove = await store.removeItem('costume:cn:21:2')
    expect(afterSecondRemove.blobs[blob.sha256]).toBeUndefined()
    expect(existsSync(blobDiskPath)).toBe(false)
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
})
