export interface Draft<T> {
  key: string
  baseline: T
  value: T
  revision: number
}

export const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

// A save can resolve after navigation or after the next edit.
export function acknowledge<T>(current: Draft<T>, sent: Draft<T>, submitted: T): Draft<T> {
  if (current.key !== sent.key || current.revision !== sent.revision ||
      !equal(current.baseline, sent.baseline)) return current
  return { ...current, baseline: submitted }
}

export function mergeFields<T>(base: T, local: T, latest: T) {
  const value = { ...latest }
  const conflicts: string[] = []
  for (const field of Object.keys(local as object) as (keyof T)[]) {
    if (equal(local[field], base[field])) continue
    if (!equal(latest[field], base[field]) && !equal(latest[field], local[field]))
      conflicts.push(String(field))
    value[field] = local[field]
  }
  return { value, conflicts }
}
