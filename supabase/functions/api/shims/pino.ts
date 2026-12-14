const describe = (parts: unknown[]) => parts.map((p) =>
  typeof p === 'object' && p !== null
    ? JSON.stringify(p, (_k, v) => v instanceof Error ? `${v.name}: ${v.message}\n${v.stack}` : v)
    : String(p)
).join(' ')

const logger = {
  level: 'info',
  child: () => logger,
  info: (...parts: unknown[]) => console.log(...parts.map(String)),
  warn: (...parts: unknown[]) => console.warn(...parts.map(String)),
  error: (...parts: unknown[]) => console.error(describe(parts)),
  debug: () => undefined,
  trace: () => undefined,
  fatal: (...parts: unknown[]) => console.error(describe(parts)),
}

export default function pino() {
  return logger
}
