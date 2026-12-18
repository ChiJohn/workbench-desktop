import { create } from 'zustand'
import type { ShellSession } from '../../../shared/types'

interface ShellsState {
  sessions: Record<string, ShellSession>
  order: string[]
  names: Record<string, string>
  rename(id: string, name: string): void
  upsert(session: ShellSession): void
  markExited(id: string, exitCode: number | null): void
  remove(id: string): void
}

export const useShells = create<ShellsState>((set, get) => ({
  sessions: {},
  order: [],
  names: {},
  rename: (id, name) => set(({ sessions, names }) => {
    if (!sessions[id]) return { names }
    const next = { ...names }
    const title = name.trim().slice(0, 80)
    if (title) next[id] = title
    else delete next[id]
    return { names: next }
  }),
  upsert: (session) => {
    const { sessions, order } = get()
    const prev = sessions[session.id]
    set({
      sessions: { ...sessions, [session.id]: prev?.status === 'exited' ? prev : session },
      order: order.includes(session.id) ? order : [...order, session.id]
    })
  },
  markExited: (id, exitCode) => {
    const session = get().sessions[id]
    if (!session) return
    set({ sessions: { ...get().sessions, [id]: { ...session, status: 'exited', exitCode } } })
  },
  remove: (id) => {
    const { sessions, order, names } = get()
    const rest = { ...sessions }
    const restNames = { ...names }
    delete rest[id]
    delete restNames[id]
    set({ sessions: rest, names: restNames, order: order.filter((item) => item !== id) })
  }
}))
