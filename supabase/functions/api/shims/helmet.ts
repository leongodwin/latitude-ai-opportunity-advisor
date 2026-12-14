// Security headers are applied by the edge entry point.
export default function helmet() {
  return (
    _request: unknown,
    _response: unknown,
    next: (error?: unknown) => void,
  ) => next()
}
