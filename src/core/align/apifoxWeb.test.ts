import { describe, expect, it } from 'vitest'
import { apifoxApiFromUrl, apifoxIssueComment, apifoxOpenApiUrl, isCompanyApifoxUrl } from '../../shared/apifoxWeb'

describe('company apifox', () => {
  it('reads an api page from the path or the hash', () => {
    expect(apifoxApiFromUrl('https://apifox-web.evertro.tech/project/12/apis/api-34')).toEqual({
      url: 'https://apifox-web.evertro.tech/project/12/apis/api-34',
      projectId: '12',
      apiId: '34'
    })
    expect(apifoxApiFromUrl('https://apifox-web.evertro.tech/#/project/12/apis/api-34')).toMatchObject({
      projectId: '12',
      apiId: '34'
    })
    expect(apifoxApiFromUrl('https://apifox-web.evertro.tech/project/12')).toBeNull()
    expect(isCompanyApifoxUrl('https://apifox-web.evertro.tech/')).toBe(true)
    expect(isCompanyApifoxUrl('https://app.apifox.com/')).toBe(false)
  })

  it('exports the company project from the company host', () => {
    expect(apifoxOpenApiUrl({ url: 'https://apifox-web.evertro.tech/project/9/apis/api-8', projectId: '9' })).toBe(
      'https://apifox-web.evertro.tech/api/v1/projects/9/export-openapi?locale=zh-CN'
    )
    expect(apifoxOpenApiUrl({ url: 'https://app.apifox.com/link/project/9/apis/api-8', projectId: '9' })).toBe(
      'https://api.apifox.com/v1/projects/9/export-openapi?locale=zh-CN'
    )
  })

  it('writes a short comment with the page title and the link', () => {
    const api = apifoxApiFromUrl('https://apifox-web.evertro.tech/project/9/apis/api-8')
    expect(api).not.toBeNull()
    expect(apifoxIssueComment(api!, '创建订单 - 商城 - Apifox')).toBe(
      '接口：创建订单 - 商城 - Apifox\n\nhttps://apifox-web.evertro.tech/project/9/apis/api-8'
    )
    expect(apifoxIssueComment(api!, 'Apifox')).toBe('接口 8\n\nhttps://apifox-web.evertro.tech/project/9/apis/api-8')
  })
})
