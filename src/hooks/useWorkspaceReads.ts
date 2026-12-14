import { useEffect, useMemo, useState } from 'react'
import { apiRequest } from '../lib/api'
import { changedReads, viewReads } from '../lib/workspaceReads'

// A snapshot belongs only to the currently mounted stage and assessment.
// Navigation always checks the server. Returning from another tab revalidates too.
export function useWorkspaceReads(scope: string, refreshOnOpportunitySave = false) {
  const [refreshKey, setRefreshKey] = useState(0)
  const source = useMemo(() => {
    const { read, invalidate } = viewReads(scope)
    return {
      invalidate,
      load: <T,>(path: string) => read(path.split('?')[0].split('/').at(-1)!, () => apiRequest<T>(path)),
    }
  }, [scope])

  useEffect(() => {
    let timer: number | undefined
    function local(event: Event) {
      const path = (event as CustomEvent<string>).detail
      if (source.invalidate(path) && refreshOnOpportunitySave && path.startsWith(scope + '/opportunities/'))
        setRefreshKey(n => n + 1)
    }
    function external(event: Event) {
      const path = event.type === 'latitude:external-save' ? (event as CustomEvent<string>).detail : scope
      if (!source.invalidate(path) || document.hidden) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setRefreshKey(n => n + 1), 60)
    }
    window.addEventListener('latitude:record-saved', local)
    window.addEventListener('latitude:external-save', external)
    window.addEventListener('focus', external)
    document.addEventListener('visibilitychange', external)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('latitude:record-saved', local)
      window.removeEventListener('latitude:external-save', external)
      window.removeEventListener('focus', external)
      document.removeEventListener('visibilitychange', external)
    }
  }, [source, scope, refreshOnOpportunitySave])

  return { load: source.load, refreshKey, setRefreshKey }
}

export function useRemoteRefresh(scope: string, resource: string) {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let timer: number | undefined
    function refresh(event: Event) {
      if (document.hidden) return
      const changed = event.type === 'latitude:external-save'
        ? changedReads(scope, (event as CustomEvent<string>).detail) : 'all'
      if (changed !== 'all' && !changed.includes(resource)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setVersion(n => n + 1), 60)
    }
    window.addEventListener('latitude:external-save', refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('latitude:external-save', refresh)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [scope, resource])
  return version
}
