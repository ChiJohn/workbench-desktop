import { describe, expect, it } from 'vitest'
import { bookmarkList, prepareBookmark } from '../shared/quickLinks'

describe('bookmarks', () => {
  it('keeps the default links in bookmarks', () => {
    expect(bookmarkList(undefined).map((link) => link.name)).toEqual(['Apifox', 'Figma', 'TAPD', 'CNB'])
  })

  it('keeps saved bookmarks regardless of their old sidebar setting', () => {
    const links = [
      { name: 'Figma', url: 'https://www.figma.com', pinned: true },
      { name: 'CNB', url: 'https://cnb.cool', pinned: false }
    ]
    expect(bookmarkList(links)).toEqual(links)
    expect(bookmarkList([])).toEqual([])
  })

  it('names a new link from the host unless a name is given', () => {
    expect(prepareBookmark('', 'https://gitlab.example.com/group')).toEqual({
      name: 'gitlab.example.com',
      url: 'https://gitlab.example.com/group'
    })
    expect(prepareBookmark('公司 CNB', 'https://cnb.example.com')).toMatchObject({ name: '公司 CNB' })
  })

  it('rejects addresses the browser opener would refuse', () => {
    expect(prepareBookmark('本地', 'C:\\repo')).toEqual({ error: '只接受 http 或 https 链接' })
    expect(prepareBookmark('坏的', 'http://')).toEqual({ error: '这个网址无法识别' })
  })
})
