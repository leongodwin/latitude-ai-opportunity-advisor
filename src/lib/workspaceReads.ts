/** Only share identical outstanding GETs. No session or page data is kept after a read settles. */
export function sharedReads() {
  const active = new Map<string, Promise<unknown>>()
  return {
    clear: () => active.clear(),
    get<T>(path: string, fetch: () => Promise<T>) {
      const existing = active.get(path)
      if (existing) return existing as Promise<T>
      const task = fetch().finally(() => {
        if (active.get(path) === task) active.delete(path)
      })
      active.set(path, task)
      return task
    },
  }
}

// Each mounted view keeps only its own successful reads. A write drops dependent resources
// before the owner's refresh callback runs. Unknown writes invalidate the entire scoped view.
export function changedReads(scope: string, path: string): string[] | 'all' {
  const root = scope.split('/assessments/')[0]
  const route = path.split('?')[0]
  if (route === scope || route === root) return 'all'
  if (route.startsWith(root + '/knowledge')) return ['knowledge', 'cockpit', 'progress']
  if (!route.startsWith(scope + '/')) return route.startsWith(root + '/') && !route.startsWith(root + '/assessments/') ? 'all' : []
  const [name, sub, action] = route.slice(scope.length + 1).split('/')
  const summary = ['progress', 'cockpit']
  switch (name) {
    case 'assistant': return action === 'resolve' ? 'all' : []
    case 'inbox':
      if (sub === 'sources') return ['source-artifacts']
      if (sub === 'apply') return ['opportunities', 'discovery', 'knowledge', 'validations', ...summary]
      return 'all'
    case 'interviews':
      return action === 'answer' ? ['interviews', 'source-artifacts', 'validations', ...summary] : ['interviews']
    case 'governance-decisions': return ['governance-decisions', 'opportunities', ...summary]
    case 'opportunities': return ['opportunities', ...summary]
    case 'source-artifacts': return ['source-artifacts', 'validations', ...summary]
    case 'validations':
    case 'validation-records': return ['validations', ...summary]
    case 'chart-plan': return ['chart-plan']
    case 'roadmap': return ['roadmap', 'chart-plan', ...summary]
    case 'delivery': return ['roadmap', 'pilots', ...summary]
    case 'numeric-claims': return ['numeric-claims', 'cockpit']
    case 'comments':
    case 'advisor':
    case 'reports':
    case 'report-jobs': return []
    default: return 'all'
  }
}

export function viewReads(scope: string) {
  const entries = new Map<string, Promise<unknown>>()
  function invalidate(path: string) {
    const changed = changedReads(scope, path)
    if (changed === 'all') entries.clear()
    else changed.forEach(key => entries.delete(key))
    return changed === 'all' || changed.length > 0
  }
  function read<T>(key: string, load: () => Promise<T>) {
    const existing = entries.get(key)
    if (existing) return existing as Promise<T>
    const task = load().catch((error: unknown) => {
      if (entries.get(key) === task) entries.delete(key)
      throw error
    })
    entries.set(key, task)
    return task
  }
  return { invalidate, read }
}

// A stage can unmount before its PATCH settles. Hold the next assessment read
// until the save has invalidated any older in-flight GETs, even on failure.
export function opportunityWrites() {
  const pending = new Map<Promise<unknown>, string>()
  function track<T>(path: string, task: Promise<T>) {
    const scope = path.match(/^(.*\/assessments\/[^/]+)\/opportunities(?:\/|$)/)?.[1]
    if (!scope) return task
    pending.set(task, scope)
    return task.finally(() => pending.delete(task))
  }
  async function beforeRead<T>(path: string, read: () => Promise<T>): Promise<T> {
    while (pending.size) {
      const writes = [...pending].filter(([, scope]) => path.startsWith(scope + '/'))
      if (!writes.length) break
      await Promise.allSettled(writes.map(([task]) => task))
    }
    return read()
  }
  return { track, beforeRead }
}
