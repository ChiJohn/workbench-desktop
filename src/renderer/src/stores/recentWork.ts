import { create } from 'zustand'
import { readRecentWork, recordRecentWork, type RecentWork } from '../../../shared/recentWork'

const KEY = 'wb.recentWork'

function load() {
  try {
    return readRecentWork(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

export const useRecentWork = create<{ items: RecentWork[]; record(item: RecentWork): void }>((set) => ({
  items: load(),
  record: (item) => set((state) => {
    const items = recordRecentWork(state.items, item)
    if (items === state.items) return state
    try {
      localStorage.setItem(KEY, JSON.stringify(items))
    } catch {
      // Keep session history usable when storage is unavailable.
    }
    return { items }
  })
}))
