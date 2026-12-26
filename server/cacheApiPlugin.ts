import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  buildTargetTrackingKeys,
  executeCacheSave,
  type CacheJobProgress,
  type CacheSaveRequest,
} from './cachePackager.ts'
import { isValidSha256, LocalCacheStore } from './cacheStore.ts'

const MIME_BY_EXT: Record<string, string> = {
  glb: 'model/gltf-binary',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  webp: 'image/webp',
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? JSON.parse(text) : {}
}

export function createCacheApiMiddleware(cacheDir: string) {
  const store = new LocalCacheStore(cacheDir)
  const jobs = new Map<string, CacheJobProgress>()

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url
    if (!rawUrl || !rawUrl.startsWith('/api/')) {
      next()
      return
    }

    const url = new URL(rawUrl, 'http://localhost')
    const pathname = url.pathname

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, {
          ok: true,
          cacheDir: store.rootDir,
          hasDiskCache: store.hasDiskCache(),
        })
        return
      }

      if (req.method === 'GET' && pathname === '/api/cache/manifest') {
        const manifest = await store.readManifest()
        sendJson(res, 200, { ...manifest, cacheDir: store.rootDir })
        return
      }

      if (req.method === 'POST' && pathname === '/api/cache/save') {
        const body = (await readJsonBody(req)) as Partial<CacheSaveRequest>
        if (
          !body.server ||
          typeof body.characterId !== 'number' ||
          typeof body.unit !== 'string' ||
          !Array.isArray(body.targets) ||
          body.targets.length === 0
        ) {
          sendJson(res, 400, { error: 'invalid_save_request' })
          return
        }

        const saveReq = body as CacheSaveRequest
        const jobId = randomUUID()
        const targetKeys = buildTargetTrackingKeys(
          saveReq.server,
          saveReq.characterId,
          saveReq.unit,
          saveReq.targets,
        )

        const initialJob: CacheJobProgress = {
          jobId,
          status: 'running',
          completedFiles: 0,
          totalFiles: 1,
          downloadedBytes: 0,
          currentLabel: '准备离线打包…',
          targetKeys,
        }
        jobs.set(jobId, initialJob)

        const waitSync = url.searchParams.get('wait') === '1'
        const runPromise = executeCacheSave({
          store,
          request: saveReq,
          onProgress: (progress) => {
            jobs.set(jobId, {
              ...progress,
              jobId,
              targetKeys,
            })
          },
        })
          .then((manifest) => {
            const current = jobs.get(jobId) ?? initialJob
            const doneState: CacheJobProgress = {
              ...current,
              status: 'done',
              completedFiles: current.totalFiles,
              currentLabel: '离线缓存已完成',
              manifest,
            }
            jobs.set(jobId, doneState)
            setTimeout(() => jobs.delete(jobId), 5 * 60 * 1000).unref?.()
            return doneState
          })
          .catch((err: unknown) => {
            const current = jobs.get(jobId) ?? initialJob
            const errState: CacheJobProgress = {
              ...current,
              status: 'error',
              error: err instanceof Error ? err.message : String(err),
            }
            jobs.set(jobId, errState)
            setTimeout(() => jobs.delete(jobId), 5 * 60 * 1000).unref?.()
            return errState
          })

        if (waitSync) {
          const finalState = await runPromise
          sendJson(res, finalState.status === 'error' ? 500 : 200, finalState)
          return
        }

        sendJson(res, 202, initialJob)
        return
      }

      if (req.method === 'GET' && pathname.startsWith('/api/cache/job/')) {
        const jobId = pathname.slice('/api/cache/job/'.length).trim()
        const job = jobs.get(jobId)
        if (!job) {
          sendJson(res, 404, { error: 'job_not_found' })
          return
        }
        sendJson(res, 200, job)
        return
      }

      if (req.method === 'GET' && pathname.startsWith('/api/cache/blob/')) {
        const sha256 = pathname.slice('/api/cache/blob/'.length).trim()
        if (!isValidSha256(sha256)) {
          sendJson(res, 400, { error: 'invalid_sha256' })
          return
        }
        const manifest = await store.readManifest()
        const entry = manifest.blobs[sha256]
        if (!entry) {
          sendJson(res, 404, { error: 'blob_not_cached' })
          return
        }
        const absPath = store.blobAbsolutePath(entry.sha256, entry.ext)
        if (!existsSync(absPath)) {
          sendJson(res, 404, { error: 'blob_missing_on_disk' })
          return
        }
        const fileStat = await stat(absPath)
        res.statusCode = 200
        res.setHeader('Content-Type', MIME_BY_EXT[entry.ext] ?? 'application/octet-stream')
        res.setHeader('Content-Length', String(fileStat.size))
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        createReadStream(absPath).pipe(res)
        return
      }

      if (req.method === 'GET' && pathname.startsWith('/api/cache/file/')) {
        const rel = decodeURIComponent(pathname.slice('/api/cache/file/'.length))
        const absPath = store.resolveSafeFile(rel)
        if (!absPath || !existsSync(absPath)) {
          sendJson(res, 404, { error: 'file_not_cached' })
          return
        }
        const fileStat = await stat(absPath)
        if (!fileStat.isFile()) {
          sendJson(res, 404, { error: 'not_a_file' })
          return
        }
        const ext = path.extname(absPath).replace(/^\./, '').toLowerCase()
        res.statusCode = 200
        res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream')
        res.setHeader('Content-Length', String(fileStat.size))
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(absPath).pipe(res)
        return
      }

      if (req.method === 'DELETE' && pathname === '/api/cache/item') {
        const body = (await readJsonBody(req)) as {
          itemId?: string
          characterId?: number
          server?: string
          unit?: string
        }
        if (typeof body.itemId === 'string' && body.itemId.length > 0) {
          const manifest = await store.removeItem(body.itemId)
          sendJson(res, 200, { ...manifest, cacheDir: store.rootDir })
          return
        }
        if (typeof body.characterId === 'number') {
          const manifest = await store.removeCharacterItems({
            characterId: body.characterId,
            server: body.server,
            unit: body.unit,
          })
          sendJson(res, 200, { ...manifest, cacheDir: store.rootDir })
          return
        }
        sendJson(res, 400, { error: 'missing_item_or_character_id' })
        return
      }

      sendJson(res, 404, { error: 'not_found', path: pathname })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown_error'
      sendJson(res, 500, { error: 'internal_error', message })
    }
  }
}

export function localCacheApiPlugin(options?: { cacheDir?: string }): Plugin {
  const cacheDir = options?.cacheDir ?? path.resolve(process.cwd(), 'cache')
  const middleware = createCacheApiMiddleware(cacheDir)

  return {
    name: 'pjsk-local-cache-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}
