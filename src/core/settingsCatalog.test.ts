import { describe, expect, it } from 'vitest'
import { SETTINGS_GROUPS, SETTINGS_TARGETS, searchSettingsTargets, settingsGroupById } from '../shared/settingsCatalog'

describe('settingsCatalog', () => {
  it('maps every target to a valid group with unique element ids', () => {
    const groupIds = new Set(SETTINGS_GROUPS.map((g) => g.id))
    const ids = new Set<string>()
    for (const target of SETTINGS_TARGETS) {
      expect(groupIds.has(target.group)).toBe(true)
      expect(ids.has(target.id)).toBe(false)
      ids.add(target.id)
      expect(settingsGroupById(target.group).id).toBe(target.group)
    }
  })

  it('finds hotkey targets when searching 快捷键 or ctrl+p', () => {
    const byZh = searchSettingsTargets('快捷键')
    expect(byZh.length).toBeGreaterThanOrEqual(6)
    expect(byZh.every((item) => item.group === 'hotkeys')).toBe(true)

    const byKey = searchSettingsTargets('ctrl+p')
    expect(byKey.map((item) => item.id)).toEqual(['settings-command-hotkey'])
  })

  it('supports multi-term queries across group label and keywords', () => {
    const hits = searchSettingsTargets('multica worktree')
    expect(hits.map((item) => item.id)).toEqual(['settings-multica-mode', 'settings-multica-projects'])
    expect(searchSettingsTargets('   ')).toEqual([])
  })
})
