import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { StageBridgeHub } from './mcpBridgeHub.ts'
import { dispatchMcpJsonRpc, isLoopbackHost, isLoopbackOrigin } from './mcpProtocol.ts'

const MAX_BODY_BYTES = 1024 * 1024 // 1 MiB

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 1 MiB limit'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : null)
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(payload)
}

/**
 * Creates a standalone HTTP request handler for `/mcp` and `/api/mcp/status`
 * backed by the provided `StageBridgeHub`. Exported for direct unit testing.
 */
export function createMcpHttpHandler(hub: StageBridgeHub) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const rawUrl = req.url ?? ''
    let pathname: string
    try {
      pathname = new URL(rawUrl, 'http://127.0.0.1').pathname
    } catch {
      return false
    }

    if (pathname === '/api/mcp/status') {
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('Allow', 'GET')
        res.end()
        return true
      }
      sendJson(res, 200, hub.getStatus())
      return true
    }

    if (pathname === '/api/mcp/config') {
      if (req.method === 'GET') {
        sendJson(res, 200, { allowExternalAccess: hub.getAllowExternalAccess() })
        return true
      }
      if (req.method === 'POST') {
        let body: unknown
        try {
          body = await readJsonBody(req)
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON body' })
          return true
        }
        if (
          !body ||
          typeof body !== 'object' ||
          typeof (body as { allowExternalAccess?: unknown }).allowExternalAccess !== 'boolean'
        ) {
          sendJson(res, 400, { error: 'allowExternalAccess (boolean) is required' })
          return true
        }
        hub.setAllowExternalAccess((body as { allowExternalAccess: boolean }).allowExternalAccess)
        sendJson(res, 200, { allowExternalAccess: hub.getAllowExternalAccess() })
        return true
      }
      res.statusCode = 405
      res.setHeader('Allow', 'GET, POST')
      res.end()
      return true
    }

    if (pathname !== '/mcp') return false

    // Local loopback security validation (prevents DNS rebinding & cross-site hijacking)
    if (!hub.getAllowExternalAccess()) {
      if (!isLoopbackHost(req.headers.host)) {
        sendJson(res, 403, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32000, message: 'Forbidden: MCP endpoint accepts loopback Host only' },
        })
        return true
      }

      const origin = req.headers.origin
      if (origin && !isLoopbackOrigin(origin)) {
        sendJson(res, 403, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32000, message: 'Forbidden: non-loopback Origin rejected' },
        })
        return true
      }
    }

    if (req.method === 'GET' || req.method === 'DELETE') {
      res.statusCode = 405
      res.setHeader('Allow', 'POST')
      res.end()
      return true
    }

    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('Allow', 'POST')
      res.end()
      return true
    }

    let payload: unknown
    try {
      payload = await readJsonBody(req)
    } catch {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON body' },
      })
      return true
    }

    const outcome = await dispatchMcpJsonRpc(payload, (toolName, args) =>
      hub.invokeTool(toolName, args),
    )

    if (outcome.response === null) {
      res.statusCode = outcome.statusCode
      res.end()
      return true
    }

    sendJson(res, outcome.statusCode, outcome.response)
    return true
  }
}

/**
 * Vite dev-server plugin exposing:
 * - Streamable HTTP MCP endpoint at `/mcp`
 * - WebSocket stage bridge at `/api/mcp-ws`
 * - Lightweight status endpoint at `/api/mcp/status`
 */
export function mcpStagePlugin(): Plugin {
  return {
    name: 'pjsk-3dviewer-mcp-stage',
    configureServer(server) {
      const hub = new StageBridgeHub()
      const handleHttp = createMcpHttpHandler(hub)

      server.httpServer?.on('upgrade', (req, socket, head) => {
        hub.handleUpgrade(req, socket, head)
      })

      server.httpServer?.on('close', () => {
        hub.close()
      })

      server.middlewares.use((req, res, next) => {
        void handleHttp(req, res).then((handled) => {
          if (!handled) next()
        })
      })
    },
  }
}
