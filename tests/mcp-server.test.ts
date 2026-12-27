import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { MCP_WS_PATH, StageBridgeHub } from '../server/mcpBridgeHub.ts'
import { createMcpHttpHandler } from '../server/mcpPlugin.ts'
import { isLoopbackHost, isLoopbackOrigin, MCP_TOOLS } from '../server/mcpProtocol.ts'

interface TestServer {
  server: http.Server
  hub: StageBridgeHub
  port: number
  baseUrl: string
  close: () => Promise<void>
}

async function startTestMcpServer(): Promise<TestServer> {
  const hub = new StageBridgeHub()
  const handler = createMcpHttpHandler(hub)
  const server = http.createServer((req, res) => {
    void handler(req, res).then((handled) => {
      if (!handled) {
        res.statusCode = 404
        res.end()
      }
    })
  })
  server.on('upgrade', (req, socket, head) => {
    const handled = hub.handleUpgrade(req, socket, head)
    if (!handled) socket.destroy()
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port')
  }
  const port = addr.port

  return {
    server,
    hub,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      hub.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

async function postMcp(baseUrl: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  }
}

describe('Local MCP Server & StageBridgeHub', () => {
  let instance: TestServer | null = null

  afterEach(async () => {
    if (instance) {
      await instance.close()
      instance = null
    }
  })

  it('validates loopback Host and Origin strictly', () => {
    expect(isLoopbackHost('127.0.0.1:5173')).toBe(true)
    expect(isLoopbackHost('localhost:5173')).toBe(true)
    expect(isLoopbackHost('[::1]:5173')).toBe(true)
    expect(isLoopbackHost('evil.example.com:5173')).toBe(false)
    expect(isLoopbackHost(undefined)).toBe(false)

    expect(isLoopbackOrigin('http://127.0.0.1:5173')).toBe(true)
    expect(isLoopbackOrigin('http://localhost:5173')).toBe(true)
    expect(isLoopbackOrigin('https://evil.example.com')).toBe(false)
    expect(isLoopbackOrigin('javascript:alert(1)')).toBe(false)
  })

  it('handles initialize, notifications/initialized, ping, tools/list, and 405 on GET/DELETE', async () => {
    instance = await startTestMcpServer()

    const initRes = await postMcp(instance.baseUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    })
    expect(initRes.status).toBe(200)
    expect((initRes.json?.result as { protocolVersion: string }).protocolVersion).toBe('2025-03-26')

    const notifRes = await postMcp(instance.baseUrl, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    })
    expect(notifRes.status).toBe(202)
    expect(notifRes.json).toBeNull()

    const pingRes = await postMcp(instance.baseUrl, {
      jsonrpc: '2.0',
      id: 2,
      method: 'ping',
    })
    expect(pingRes.status).toBe(200)
    expect(pingRes.json?.result).toEqual({})

    const listRes = await postMcp(instance.baseUrl, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    })
    expect(listRes.status).toBe(200)
    const tools = (listRes.json?.result as { tools: typeof MCP_TOOLS }).tools
    expect(tools.map((t) => t.name)).toEqual([
      'get_stage_state',
      'control_builtin_motion',
      'apply_character_pose',
      'set_expression_and_gaze',
      'reset_character_pose',
      'get_stage_screenshot',
    ])

    const getRes = await fetch(`${instance.baseUrl}/mcp`, { method: 'GET' })
    expect(getRes.status).toBe(405)
    const delRes = await fetch(`${instance.baseUrl}/mcp`, { method: 'DELETE' })
    expect(delRes.status).toBe(405)
  })

  it('returns friendly Chinese error when no stage tab is connected', async () => {
    instance = await startTestMcpServer()

    const callRes = await postMcp(instance.baseUrl, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'get_stage_state', arguments: {} },
    })
    expect(callRes.status).toBe(200)
    const result = callRes.json?.result as { isError?: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('未检测到已打开的 PJSK 3D 舞台页面')
  })

  it('rejects non-loopback Origin on HTTP /mcp and WebSocket /api/mcp-ws', async () => {
    instance = await startTestMcpServer()

    const badHttp = await postMcp(
      instance.baseUrl,
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { Origin: 'https://evil.example.com' },
    )
    expect(badHttp.status).toBe(403)

    const wsRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${instance!.port}${MCP_WS_PATH}`, {
        headers: { Origin: 'https://evil.example.com' },
      })
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode === 403)
      })
      ws.on('open', () => {
        ws.close()
        resolve(false)
      })
      ws.on('error', () => {
        // expected when 403 closes handshake
      })
    })
    expect(wsRejected).toBe(true)
  })

  it('routes tools/call to the most recently focused stage tab with zero silent cache writes', async () => {
    instance = await startTestMcpServer()
    const cacheDir = path.resolve(import.meta.dirname, '../cache')
    const cacheExistedBefore = fs.existsSync(cacheDir)
    const cacheEntriesBefore = cacheExistedBefore ? fs.readdirSync(cacheDir) : []

    const receivedBy: string[] = []
    const openClient = (label: string) =>
      new Promise<WebSocket>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${instance!.port}${MCP_WS_PATH}`, {
          headers: { Origin: `http://127.0.0.1:${instance!.port}` },
        })
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; id?: string; tool?: string }
          if (msg.type === 'rpc_call' && msg.id) {
            receivedBy.push(`${label}:${msg.tool}`)
            ws.send(
              JSON.stringify({
                type: 'rpc_result',
                id: msg.id,
                result: {
                  content: [{ type: 'text', text: JSON.stringify({ handledBy: label, tool: msg.tool }) }],
                },
              }),
            )
          }
        })
        ws.on('open', () => resolve(ws))
      })

    const tabA = await openClient('tabA')
    const tabB = await openClient('tabB')

    // Focus tabA so it becomes the active target
    await new Promise((r) => setTimeout(r, 15))
    tabA.send(JSON.stringify({ type: 'focus' }))
    await new Promise((r) => setTimeout(r, 15))

    for (const tool of MCP_TOOLS) {
      const res = await postMcp(instance.baseUrl, {
        jsonrpc: '2.0',
        id: `call-${tool.name}`,
        method: 'tools/call',
        params: { name: tool.name, arguments: {} },
      })
      expect(res.status).toBe(200)
      const result = res.json?.result as { content: Array<{ text: string }> }
      expect(JSON.parse(result.content[0].text)).toEqual({ handledBy: 'tabA', tool: tool.name })
    }

    expect(receivedBy).toHaveLength(MCP_TOOLS.length)

    tabA.close()
    tabB.close()

    // Zero silent disk writes guarantee
    expect(fs.existsSync(cacheDir)).toBe(cacheExistedBefore)
    if (cacheExistedBefore) {
      expect(fs.readdirSync(cacheDir)).toEqual(cacheEntriesBefore)
    }
  })

  it('toggles external Host and Origin access at runtime via /api/mcp/config', async () => {
    instance = await startTestMcpServer()
    const port = instance.port

    const postWithCustomHost = (hostHeader: string, originHeader?: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
        const headers: Record<string, string | number> = {
          Host: hostHeader,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        }
        if (originHeader) headers.Origin = originHeader
        const req = http.request(
          { hostname: '127.0.0.1', port, path: '/mcp', method: 'POST', headers },
          (res) => {
            const chunks: Buffer[] = []
            res.on('data', (c: Buffer) => chunks.push(c))
            res.on('end', () => {
              resolve({
                status: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString('utf8'),
              })
            })
          },
        )
        req.on('error', reject)
        req.write(payload)
        req.end()
      })

    // Default config is loopback-only
    const initialCfg = await fetch(`${instance.baseUrl}/api/mcp/config`)
    expect(initialCfg.status).toBe(200)
    expect(await initialCfg.json()).toEqual({ allowExternalAccess: false })

    // Non-loopback Host rejected by default
    const blockedHost = await postWithCustomHost('192.168.1.50:5173', 'http://192.168.1.50:5173')
    expect(blockedHost.status).toBe(403)
    expect(blockedHost.body).toContain('Forbidden: MCP endpoint accepts loopback Host only')

    // Invalid config body returns 400
    const badCfg = await fetch(`${instance.baseUrl}/api/mcp/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowExternalAccess: 'yes' }),
    })
    expect(badCfg.status).toBe(400)

    // Enable external access
    const enableRes = await fetch(`${instance.baseUrl}/api/mcp/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowExternalAccess: true }),
    })
    expect(enableRes.status).toBe(200)
    expect(await enableRes.json()).toEqual({ allowExternalAccess: true })

    // Non-loopback Host and Origin now succeed on /mcp
    const allowedHost = await postWithCustomHost('192.168.1.50:5173', 'http://192.168.1.50:5173')
    expect(allowedHost.status).toBe(200)
    expect(JSON.parse(allowedHost.body)).toMatchObject({ jsonrpc: '2.0', id: 1, result: {} })

    // Non-loopback Origin now succeeds on /api/mcp-ws
    const wsAllowed = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${MCP_WS_PATH}`, {
        headers: { Origin: 'http://192.168.1.50:5173' },
      })
      ws.on('open', () => {
        ws.close()
        resolve(true)
      })
      ws.on('unexpected-response', () => resolve(false))
      ws.on('error', () => resolve(false))
    })
    expect(wsAllowed).toBe(true)

    // Disable external access again -> 403 restored
    const disableRes = await fetch(`${instance.baseUrl}/api/mcp/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowExternalAccess: false }),
    })
    expect(disableRes.status).toBe(200)
    expect(await disableRes.json()).toEqual({ allowExternalAccess: false })

    const blockedAgain = await postWithCustomHost('192.168.1.50:5173')
    expect(blockedAgain.status).toBe(403)
  })
})
