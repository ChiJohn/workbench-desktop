import { create } from 'zustand'
import { ignoreAttentionId, readIgnoredAttention, restoreAttentionId } from '../../../core/attention'

const KEY = 'wb.ignoredAttention'

function load(): string[] {
  try {
    return readIgnoredAttention(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

function save(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids))
  } catch {
    // Keep ignore state usable in-memory when storage is unavailable.
  }
}

interface AttentionIgnoreState {
  ignoredIds: string[]
  ignore(id: string): void
  restore(id: string): void
  restoreAll(): void
}

export const useAttentionIgnore = create<AttentionIgnoreState>((set) => ({
  ignoredIds: load(),
  ignore: (id) =>
    set((state) => {
      const ignoredIds = ignoreAttentionId(state.ignoredIds, id)
      if (ignoredIds === state.ignoredIds) return state
      save(ignoredIds)
      return { ignoredIds }
    }),
  restore: (id) =>
    set((state) => {
      const ignoredIds = restoreAttentionId(state.ignoredIds, id)
      if (ignoredIds === state.ignoredIds) return state
      save(ignoredIds)
      return { ignoredIds }
    }),
  restoreAll: () =>
    set((state) => {
      if (state.ignoredIds.length === 0) return state
      save([])
      return { ignoredIds: [] }
    })
}))
