export const STALL_SECONDS = 30

export class FetchStalledError extends Error {
  readonly reason = 'stalled' as const
  readonly seconds: number

  constructor(url: string, seconds: number) {
    super(`fetch_stalled:${seconds}s:${url}`)
    this.name = 'FetchStalledError'
    this.seconds = seconds
  }
}

let lastArrival = -Infinity

function watchStall(limitMs: number, onStall: () => void): { arrived(): void; stop(): void } {
  let own = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined

  const wait = (ms: number) => {
    timer = setTimeout(check, ms)
    ;(timer as unknown as { unref?: () => void }).unref?.()
  }

  const check = () => {
    const quiet = performance.now() - Math.max(own, lastArrival)
    if (quiet >= limitMs) onStall()
    else wait(limitMs - quiet)
  }

  wait(limitMs)

  return {
    arrived: () => {
      own = lastArrival = performance.now()
    },
    stop: () => clearTimeout(timer),
  }
}

export async function fetchUnlessStalled(
  url: string,
  init: RequestInit = {},
  seconds = STALL_SECONDS,
): Promise<Response> {
  const controller = new AbortController()
  const outer = init.signal
  const forward = () => controller.abort(outer?.reason)
  if (outer?.aborted) forward()
  else outer?.addEventListener('abort', forward, { once: true })

  let stalled: FetchStalledError | null = null
  const watcher = watchStall(seconds * 1000, () => {
    stalled = new FetchStalledError(url, seconds)
    outer?.removeEventListener('abort', forward)
    controller.abort(stalled)
  })

  const settle = () => {
    watcher.stop()
    outer?.removeEventListener('abort', forward)
  }

  let response: Response
  try {
    response = await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    settle()
    throw stalled ?? error
  }

  watcher.arrived()
  const body = response.body
  if (!body || !response.ok) {
    settle()
    return response
  }

  const reader = body.getReader()
  const stream = new ReadableStream<Uint8Array>({
    async pull(out) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          settle()
          out.close()
          return
        }
        watcher.arrived()
        out.enqueue(value)
      } catch (error) {
        settle()
        out.error(stalled ?? error)
      }
    },
    cancel(reason) {
      settle()
      return reader.cancel(reason)
    },
  })

  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}
