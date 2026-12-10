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

  it('downloads the temporary file from the image API', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const requested: string[] = []
    const data = await loadTapdImage({
      pageUrl: 'https://file.tapd.cn/compress/compress_img/1400/a.png?src=/tfl/captures/2024-12/tapd_1.png',
      workspaceId: '35364280',
      token: 'secret',
      fetchImpl: async (url) => {
        requested.push(String(url))
        if (String(url).includes('/files/get_image')) {
          return new Response(
            JSON.stringify({ status: 1, data: { Attachment: { download_url: 'https://file.tapd.cn/attachments/tmp_download/pic' } }, info: 'success' }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response(png, { status: 200, headers: { 'content-type': 'application/octet-stream' } })
      }
    })
    expect(requested[0]).toContain(encodeURIComponent('/tfl/captures/2024-12/tapd_1.png'))
    expect(requested[1]).toBe('https://file.tapd.cn/attachments/tmp_download/pic')
    expect(data.mime).toBe('image/png')
    expect(data.base64).toBe(png.toString('base64'))
  })

  it('refuses addresses outside TAPD', async () => {
    await expect(loadTapdImage({ pageUrl: 'https://cdn.example.com/a.png', workspaceId: '1', token: 't', fetchImpl: async () => new Response() })).rejects.toMatchObject({
      code: 'TAPD_IMAGE'
    })
  })
})