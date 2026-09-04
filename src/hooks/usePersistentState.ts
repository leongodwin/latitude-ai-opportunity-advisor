import { useCallback, useEffect, useState, type SetStateAction } from 'react'

function readPersistentState<T>(key: string, initialValue: T) {
  try {
    const stored = window.localStorage.getItem(key)
    return stored ? (JSON.parse(stored) as T) : initialValue
  } catch {
    return initialValue
  }
}

export function usePersistentState<T>(key: string, initialValue: T) {
  const [state, setState] = useState(() => ({
    key,
    value: readPersistentState(key, initialValue),
  }))

  useEffect(() => {
    if (state.key === key) return
    window.queueMicrotask(() => {
      setState({
        key,
        value: readPersistentState(key, initialValue),
      })
    })
  }, [initialValue, key, state.key])

  useEffect(() => {
    if (state.key !== key) return
    window.localStorage.setItem(key, JSON.stringify(state.value))
  }, [key, state])

  const setValue = useCallback((next: SetStateAction<T>) => {
    setState((current) => {
      const currentValue = current.key === key
        ? current.value
        : readPersistentState(key, initialValue)
      return {
        key,
        value: typeof next === 'function'
          ? (next as (value: T) => T)(currentValue)
          : next,
      }
    })
  }, [initialValue, key])

  return [state.key === key ? state.value : readPersistentState(key, initialValue), setValue] as const
}
