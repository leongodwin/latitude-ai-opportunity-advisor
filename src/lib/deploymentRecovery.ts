// Vite reports both failed module imports and failed stylesheet preloads.
// Limit recovery across navigations, including when an offline reload fails.
export function shouldReloadAssets(message: string, busy: boolean,
  storage: Pick<Storage, 'getItem' | 'setItem'>, now = Date.now()) {
  if (busy || !/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError/i.test(message))
    return false
  try {
    const key = 'latitude:last-asset-reload'
    const last = storage.getItem(key)
    if (last && now - Number(last) < 60_000) return false
    storage.setItem(key, String(now))
    return true
  } catch {
    return false
  }
}
