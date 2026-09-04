import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'

interface Options {
  url: string
  edgePath?: string
  viewport: string
  timeoutMs: number
}

interface CdpTarget {
  webSocketDebuggerUrl?: string
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    url: 'http://127.0.0.1:5174',
    viewport: '390x844',
    timeoutMs: 20_000,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--url') {
      options.url = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--edge-path') {
      options.edgePath = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--viewport') {
      options.viewport = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--timeout-ms') {
      options.timeoutMs = Number(argv[index + 1])
      index += 1
      continue
    }
    throw new Error(`Unknown argument: ${value}`)
  }
  return options
}

function defaultEdgePath() {
  const candidates = [
    process.env['ProgramFiles(x86)']
      ? `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`
      : '',
    process.env.ProgramFiles
      ? `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`
      : '',
    process.env.LOCALAPPDATA
      ? `${process.env.LOCALAPPDATA}\\Microsoft\\Edge\\Application\\msedge.exe`
      : '',
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate))
}

async function waitForJson<T>(url: string, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json() as T
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : 'no response'}`)
}

function openWebSocket(url: string) {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener('open', () => resolve(socket), { once: true })
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket failed to open')), { once: true })
  })
}

async function runCdpSmoke(options: Options) {
  const [widthText, heightText] = options.viewport.split('x')
  const width = Number(widthText)
  const height = Number(heightText)
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error('--viewport must be WIDTHxHEIGHT')
  }

  const edgePath = options.edgePath ?? defaultEdgePath()
  if (!edgePath) throw new Error('Microsoft Edge path was not found; pass --edge-path')
  const debuggingPort = 9229
  const profileDir = `${process.cwd()}\\.tmp\\edge-cdp-${Date.now()}`
  let edge: ChildProcess | null = null
  const pending = new Map<number, PendingCall>()
  let id = 0
  try {
    edge = spawn(edgePath, [
      `--remote-debugging-port=${debuggingPort}`,
      `--user-data-dir=${profileDir}`,
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--window-size=${width},${height}`,
      options.url,
    ], { stdio: 'ignore' })

    const targets = await waitForJson<CdpTarget[]>(`http://127.0.0.1:${debuggingPort}/json`, options.timeoutMs)
    const target = targets.find((item) => item.webSocketDebuggerUrl)
    if (!target?.webSocketDebuggerUrl) throw new Error('No debuggable page target found')
    const socket = await openWebSocket(target.webSocketDebuggerUrl)
    socket.addEventListener('message', (message) => {
      const data = JSON.parse(String(message.data)) as { id?: number; result?: unknown; error?: { message?: string } }
      if (!data.id) return
      const call = pending.get(data.id)
      if (!call) return
      pending.delete(data.id)
      if (data.error) {
        call.reject(new Error(data.error.message ?? 'CDP command failed'))
      } else {
        call.resolve(data.result)
      }
    })
    const send = (method: string, params: Record<string, unknown> = {}) => new Promise<unknown>((resolve, reject) => {
      const callId = ++id
      pending.set(callId, { resolve, reject })
      socket.send(JSON.stringify({ id: callId, method, params }))
    })
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width <= 430,
    })
    await send('Page.navigate', { url: options.url })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await send('Input.dispatchKeyEvent', { type: 'keyDown', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, key: 'Tab', code: 'Tab' })
    const evaluation = await send('Runtime.evaluate', {
      expression: `({
        title: document.title,
        url: location.href,
        focusTag: document.activeElement ? document.activeElement.tagName : null,
        bodyTextLength: document.body ? document.body.innerText.length : 0,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
      })`,
      returnByValue: true,
    }) as { result?: { value?: unknown } }
    socket.close()
    process.stdout.write(JSON.stringify({
      url: options.url,
      viewport: `${width}x${height}`,
      result: evaluation.result?.value ?? null,
      dependency: 'native Microsoft Edge CDP via WebSocket',
    }, null, 2))
    process.stdout.write('\n')
  } finally {
    if (edge?.pid) edge.kill()
  }
}

void runCdpSmoke(parseArgs(process.argv.slice(2))).catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
