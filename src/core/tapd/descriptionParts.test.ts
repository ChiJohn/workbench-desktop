import { describe, expect, it } from 'vitest'
import { descriptionParts } from './descriptionParts'
import { loadTapdImage } from './previewImage'

describe('descriptionParts', () => {
  it('keeps text and lifts marked or inline images', () => {
    const parts = descriptionParts('步骤如下\n[图片] https://www.tapd.cn/tfl/captures/a.png\n见 https://cdn.example.com/b.jpg 这里')
    expect(parts).toEqual([
      { kind: 'text', text: '步骤如下\n' },
      { kind: 'image', url: 'https://www.tapd.cn/tfl/captures/a.png' },
      { kind: 'text', text: '\n见 ' },
      { kind: 'image', url: 'https://cdn.example.com/b.jpg' },
      { kind: 'text', text: ' 这里' }
    ])
  })
})

describe('loadTapdImage', () => {
  it('asks the TAPD image API with the workspace and path', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    let requested = ''
    const data = await loadTapdImage({
      pageUrl: 'https://www.tapd.cn/tfl/captures/a.png',
      workspaceId: '35364280',
      token: 'secret',
      fetchImpl: async (url, init) => {
        requested = String(url)
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer secret')
        return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } })
      }
    })
    expect(requested).toContain('https://api.tapd.cn/files/get_image?')
    expect(requested).toContain('workspace_id=35364280')
    expect(requested).toContain(encodeURIComponent('/tfl/captures/a.png'))
    expect(data.mime).toBe('image/png')
    expect(data.base64).toBe(png.toString('base64'))
  })

  it('refuses addresses outside TAPD', async () => {
    await expect(loadTapdImage({ pageUrl: 'https://cdn.example.com/a.png', workspaceId: '1', token: 't', fetchImpl: async () => new Response() })).rejects.toMatchObject({
      code: 'TAPD_IMAGE'
    })
  })
})