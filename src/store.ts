import { useSyncExternalStore } from 'react'

export class Store<T extends object> {
  private value: T
  private listeners = new Set<() => void>()
  constructor(value: T) {
    this.value = value
  }
  get = (): T => this.value
  set = (change: Partial<T>): void => {
    this.value = { ...this.value, ...change }
    for (const l of this.listeners) l()
  }
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
}

/** Redraws a component when the part it picks changes. The part has to be a value or a stored object, not a new one each time. */
export function useStore<T extends object, U>(store: Store<T>, pick: (value: T) => U): U {
  return useSyncExternalStore(store.subscribe, () => pick(store.get()))
}
