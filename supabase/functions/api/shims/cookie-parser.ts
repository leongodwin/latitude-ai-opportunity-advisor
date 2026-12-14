// Cookie headers are parsed by the request adapter; this shim keeps the
// middleware signature for the ported app.
export default function cookieParser() {
  return (
    _request: unknown,
    _response: unknown,
    next: (error?: unknown) => void,
  ) => next()
}
