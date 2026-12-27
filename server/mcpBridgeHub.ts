import crypto from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { isLoopbackOrigin, type McpToolResult } from './mcpProtocol.ts'

export const MCP_WS_PATH = '/api/mcp-ws'
export const DEFAULT_RPC_TIMEOUT_MS = 10_000

interface ConnectedStageClient {
  clientId: string
  ws: WebSocket
  connectedAt: number
  lastFocusedAt: number
}

interface PendingRpc {
  resolve: (result: McpToolResult) => void
  timer: ReturnType<typeof setTimeout>
  clientId: string
}

export interface BridgeStatusSnapshot {
  connectedClients: number
  mcpActive: boolean
  lastCallAt: number | null
  allowExternalAccess: boolean
}

export interface StageBridgeHubOptions {
  allowExternalAccess?: boolean
}

function readDefaultAllowExternalAccess(): boolean {
  const raw = process.env.PJSK_MCP_ALLOW_EXTERNAL?.trim().toLowerCase()
  return raw === '1' || raw === 'true'
}

/**
 * In-memory WebSocket bridge between the local Vite MCP server and open browser stage tabs.
 * Zero disk writes: all state, RPC calls, and PNG screenshots live strictly in memory.
 */
export class StageBridgeHub {
  private readonly wss = new WebSocketServer({ noServer: true })
  private readonly clients = new Map<string, ConnectedStageClient>()
  private readonly pending = new Map<string, PendingRpc>()
  private activeCalls = 0
  private lastCallAt: number | null = null
  private allowExternalAccess: boolean

  constructor(options: StageBridgeHubOptions = {}) {
    this.allowExternalAccess = options.allowExternalAccess ?? readDefaultAllowExternalAccess()

    this.wss.on('connection', (ws: WebSocket) => {
      const now = Date.now()
      const clientId = crypto.randomUUID()
      const entry: ConnectedStageClient = {
        clientId,
        ws,
        connectedAt: now,
        lastFocusedAt: now,
      }
      this.clients.set(clientId, entry)
      this.sendStatus(ws)

      ws.on('message', (raw) => {
        this.handleClientMessage(entry, raw.toString())
      })

      ws.on('close', () => {
        this.clients.delete(clientId)
        this.rejectPendingForClient(clientId, '舞台标签页已断开连接')
      })

      ws.on('error', () => {
        this.clients.delete(clientId)
        this.rejectPendingForClient(clientId, '舞台 WebSocket 连接异常中断')
      })
    })
  }

  getAllowExternalAccess(): boolean {
    return this.allowExternalAccess
  }

  setAllowExternalAccess(enabled: boolean): void {
    const next = Boolean(enabled)
    if (this.allowExternalAccess === next) return
    this.allowExternalAccess = next
    this.broadcastStatus()
  }

  /**
   * Handles HTTP `upgrade` events only for `/api/mcp-ws`, leaving Vite HMR untouched.
   * Returns `true` if the upgrade request was handled (or rejected by security policy).
   */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const rawUrl = req.url ?? ''
    let pathname: string
    try {
      pathname = new URL(rawUrl, 'http://127.0.0.1').pathname
    } catch {
      return false
    }
    if (pathname !== MCP_WS_PATH) return false

    const origin = req.headers.origin
    if (!this.allowExternalAccess && origin && !isLoopbackOrigin(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return true
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit('connection', ws, req)
    })
    return true
  }

  getStatus(): BridgeStatusSnapshot {
    return {
      connectedClients: this.clients.size,
      mcpActive: this.activeCalls > 0,
      lastCallAt: this.lastCallAt,
      allowExternalAccess: this.allowExternalAccess,
    }
  }

  async invokeTool(
    tool: string,
    args: Record<string, unknown>,
    timeoutMs = DEFAULT_RPC_TIMEOUT_MS,
  ): Promise<McpToolResult> {
    const target = this.pickActiveClient()
    if (!target) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: '未检测到已打开的 PJSK 3D 舞台页面，请先运行 pnpm dev 并在浏览器打开 http://127.0.0.1:5173',
          },
        ],
      }
    }

    const id = crypto.randomUUID()
    this.activeCalls += 1
    this.lastCallAt = Date.now()
    this.broadcastStatus()

    return await new Promise<McpToolResult>((resolve) => {
      const finish = (result: McpToolResult) => {
        const record = this.pending.get(id)
        if (!record) return
        clearTimeout(record.timer)
        this.pending.delete(id)
        this.activeCalls = Math.max(0, this.activeCalls - 1)
        this.broadcastStatus()
        resolve(result)
      }

      const timer = setTimeout(() => {
        finish({
          isError: true,
          content: [
            {
              type: 'text',
              text: `舞台执行工具 ${tool} 超时（>${timeoutMs}ms），请检查浏览器标签页是否处于活跃状态。`,
            },
          ],
        })
      }, timeoutMs)

      this.pending.set(id, { resolve: finish, timer, clientId: target.clientId })

      try {
        target.ws.send(
          JSON.stringify({
            type: 'rpc_call',
            id,
            tool,
            args,
          }),
        )
      } catch (err) {
        finish({
          isError: true,
          content: [
            {
              type: 'text',
              text: `向舞台发送指令失败: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        })
      }
    })
  }

  close(): void {
    for (const [id, record] of this.pending) {
      clearTimeout(record.timer)
      this.pending.delete(id)
      record.resolve({
        isError: true,
        content: [{ type: 'text', text: '本地 MCP 服务已关闭' }],
      })
    }
    for (const client of this.clients.values()) {
      try {
        client.ws.close()
      } catch {
        // ignore
      }
    }
    this.clients.clear()
    this.wss.close()
  }

  private pickActiveClient(): ConnectedStageClient | null {
    let best: ConnectedStageClient | null = null
    for (const client of this.clients.values()) {
      if (client.ws.readyState !== WebSocket.OPEN) continue
      if (!best || client.lastFocusedAt > best.lastFocusedAt) {
        best = client
      }
    }
    return best
  }

  private handleClientMessage(entry: ConnectedStageClient, raw: string): void {
    let msg: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return
      msg = parsed as Record<string, unknown>
    } catch {
      return
    }

    if (msg.type === 'focus') {
      entry.lastFocusedAt = Date.now()
      return
    }

    if (msg.type === 'ping') {
      if (entry.ws.readyState === WebSocket.OPEN) {
        entry.ws.send(JSON.stringify({ type: 'pong' }))
      }
      return
    }

    if (msg.type === 'rpc_result' && typeof msg.id === 'string') {
      const record = this.pending.get(msg.id)
      if (!record) return
      if (typeof msg.error === 'string') {
        record.resolve({
          isError: true,
          content: [{ type: 'text', text: msg.error }],
        })
        return
      }
      const result = msg.result as McpToolResult | undefined
      if (result && Array.isArray(result.content)) {
        record.resolve(result)
      } else {
        record.resolve({
          content: [{ type: 'text', text: JSON.stringify(result ?? {}) }],
        })
      }
    }
  }

  private rejectPendingForClient(clientId: string, reason: string): void {
    for (const [id, record] of this.pending) {
      if (record.clientId !== clientId) continue
      clearTimeout(record.timer)
      this.pending.delete(id)
      this.activeCalls = Math.max(0, this.activeCalls - 1)
      record.resolve({
        isError: true,
        content: [{ type: 'text', text: reason }],
      })
    }
    this.broadcastStatus()
  }

  private sendStatus(ws: WebSocket): void {
    if (ws.readyState !== WebSocket.OPEN) return
    try {
      ws.send(
        JSON.stringify({
          type: 'bridge_status',
          mcpActive: this.activeCalls > 0,
          lastCallAt: this.lastCallAt,
          connectedClients: this.clients.size,
          allowExternalAccess: this.allowExternalAccess,
        }),
      )
    } catch {
      // ignore
    }
  }

  private broadcastStatus(): void {
    for (const client of this.clients.values()) {
      this.sendStatus(client.ws)
    }
  }
}
