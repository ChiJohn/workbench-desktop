import { create } from 'zustand'
import type { AgentChatEvent, AgentChatMessage, AgentChatSession } from '../../../shared/types'

interface AgentChatsState {
  sessions: Record<string, AgentChatSession>
  upsert(session: AgentChatSession): void
  remove(sessionId: string): void
  applyEvent(event: AgentChatEvent): void
}

function updateMessage(
  session: AgentChatSession,
  messageId: string,
  updater: (msg: AgentChatMessage) => AgentChatMessage
): AgentChatSession {
  const idx = session.messages.findIndex((m) => m.id === messageId)
  if (idx < 0) return session
  const messages = session.messages.slice()
  messages[idx] = updater(messages[idx])
  return { ...session, messages }
}

export const useAgentChats = create<AgentChatsState>((set, get) => ({
  sessions: {},
  upsert: (session) => set({ sessions: { ...get().sessions, [session.id]: session } }),
  remove: (sessionId) => {
    const next = { ...get().sessions }
    delete next[sessionId]
    set({ sessions: next })
  },
  applyEvent: (event) => {
    const sessions = get().sessions
    if (event.type === 'session') {
      set({ sessions: { ...sessions, [event.session.id]: event.session } })
      return
    }
    if (event.type === 'closed') {
      const next = { ...sessions }
      delete next[event.sessionId]
      set({ sessions: next })
      return
    }
    const current = sessions[event.sessionId]
    if (!current) return
    let updated: AgentChatSession = current
    if (event.type === 'meta') {
      updated = {
        ...current,
        ...(event.model ? { model: event.model } : {}),
        ...(event.remoteSessionId ? { remoteSessionId: event.remoteSessionId } : {})
      }
    } else if (event.type === 'thinking_delta') {
      updated = updateMessage(current, event.messageId, (m) => ({
        ...m,
        thinking: (m.thinking ?? '') + event.text
      }))
    } else if (event.type === 'message_delta') {
      updated = updateMessage(current, event.messageId, (m) => ({
        ...m,
        text: m.text + event.text
      }))
    } else if (event.type === 'message_replace') {
      updated = updateMessage(current, event.messageId, (m) => ({
        ...m,
        text: event.text
      }))
    } else if (event.type === 'tool_call') {
      updated = updateMessage(current, event.messageId, (m) => {
        const list = m.toolCalls ? [...m.toolCalls] : []
        const idx = list.findIndex((t) => t.id === event.tool.id)
        if (idx >= 0) list[idx] = { ...list[idx], ...event.tool }
        else list.push(event.tool)
        return { ...m, toolCalls: list }
      })
    } else if (event.type === 'turn_done') {
      updated = {
        ...updateMessage(current, event.messageId, (m) => ({ ...m, streaming: false })),
        status: 'idle'
      }
    } else if (event.type === 'error') {
      updated = {
        ...(event.messageId
          ? updateMessage(current, event.messageId, (m) => ({ ...m, streaming: false }))
          : current),
        status: 'error',
        error: event.message
      }
    }
    set({ sessions: { ...sessions, [event.sessionId]: updated } })
  }
}))