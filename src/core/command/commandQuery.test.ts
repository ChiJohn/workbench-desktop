import { describe, expect, it } from 'vitest'
import { commandQueryRank, matchesCommandQuery } from './commandQuery'

const issue = 'multica jinb-297 修复登录'

describe('matchesCommandQuery', () => {
  it('matches an issue number, a compact key, and the full identifier', () => {
    expect(matchesCommandQuery(issue, '297')).toBe(true)
    expect(matchesCommandQuery(issue, 'jinb297')).toBe(true)
    expect(matchesCommandQuery(issue, 'jinb-297')).toBe(true)
  })

  it('does not treat a longer number as the same issue', () => {
    expect(matchesCommandQuery('multica jinb-1297 标题', '297')).toBe(false)
    expect(matchesCommandQuery('multica jinb-2970 标题', '297')).toBe(false)
  })

  it('still matches ordinary words', () => {
    expect(matchesCommandQuery(issue, '登录')).toBe(true)
    expect(matchesCommandQuery(issue, '297 登录')).toBe(true)
  })
})

describe('commandQueryRank', () => {
  it('ranks an identifier hit above a bare number in other text', () => {
    expect(commandQueryRank(issue, '297')).toBeGreaterThan(commandQueryRank('第297次发布', '297'))
    expect(commandQueryRank(issue, 'jinb-297')).toBe(2)
  })
})
