import readline from 'node:readline'

const port = process.env.PJSK_VIEWER_PORT ?? '5173'
const endpoint = `http://127.0.0.1:${port}/mcp`

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})

function writeStdoutJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

async function forwardLine(line: string): Promise<void> {
  const trimmed = line.trim()
  if (!trimmed) return

  let parsed: Record<string, unknown>
  try {
    const raw: unknown = JSON.parse(trimmed)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      writeStdoutJson({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request: expected JSON-RPC 2.0 object' },
      })
      return
    }
    parsed = raw as Record<string, unknown>
  } catch {
    writeStdoutJson({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error: invalid JSON input' },
    })
    return
  }

  const isNotification = parsed.id === undefined
  const id = (parsed.id as string | number | null | undefined) ?? null

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(parsed),
    })

    if (isNotification || res.status === 202) {
      return
    }

    const text = await res.text()
    if (!text) return
    process.stdout.write(`${text.trim()}\n`)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    process.stderr.write(`[pjsk-3dviewer-mcp] Failed to reach ${endpoint}: ${detail}\n`)
    if (isNotification) return

    writeStdoutJson({
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: `无法连接到本地 PJSK 3D Viewer 服务 (${endpoint})，请先在项目目录运行 pnpm dev 并在浏览器打开舞台页面。`,
      },
    })
  }
}

// Serialize stdin processing so responses match request ordering cleanly
let queue = Promise.resolve()
rl.on('line', (line) => {
  queue = queue.then(() => forwardLine(line))
})

rl.on('close', () => {
  void queue.then(() => {
    process.exit(0)
  })
})
