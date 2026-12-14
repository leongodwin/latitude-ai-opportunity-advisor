import pino from 'pino'

export default function pinoHttp() {
  const log = pino()
  return (request: { log?: unknown }, _response: unknown, next: (error?: unknown) => void) => {
    request.log = log
    next()
  }
}
