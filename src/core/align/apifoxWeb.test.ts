import { describe, expect, it } from 'vitest'
import { apifoxApiFromDocument, apifoxApiFromTraffic, apifoxApiFromUrl, apifoxIssueComment, apifoxOpenApiUrl, isCompanyApifoxUrl } from '../../shared/apifoxWeb'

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

  it('reads the api the page just loaded even when the address bar stays on the project', () => {
    const body = JSON.stringify({
      data: { id: 34, projectId: 12, name: '创建订单', method: 'post', path: '/order/create' }
    })
    expect(
      apifoxApiFromTraffic(
        'https://apifox-web.evertro.tech/api/v1/projects/12/http-apis/34',
        body,
        'https://apifox-web.evertro.tech/project/12'
      )
    ).toEqual({
      url: 'https://apifox-web.evertro.tech/project/12/apis/api-34',
      projectId: '12',
      apiId: '34',
      name: '创建订单',
      method: 'POST',
      path: '/order/create'
    })
    expect(apifoxApiFromTraffic('https://apifox-web.evertro.tech/api/v1/projects/12/http-apis', '[]', 'https://apifox-web.evertro.tech/project/12')).toBeNull()
    const seen = apifoxApiFromTraffic(
      'https://apifox-web.evertro.tech/api/v1/projects/12/http-apis/34',
      body,
      'https://apifox-web.evertro.tech/project/12'
    )
    expect(apifoxIssueComment(seen!)).toBe('接口：创建订单\nPOST /order/create\n\nhttps://apifox-web.evertro.tech/project/12/apis/api-34')
  })

  it('reads the open document from the page header when the address bar has no api id', () => {
    const page = 'https://apifox-web.evertro.tech/'
    expect(
      apifoxApiFromDocument({
        name: '创建订单',
        method: 'post',
        endpoint: 'https://api.example.com/order/create?id=1',
        pageUrl: page
      })
    ).toMatchObject({ name: '创建订单', method: 'POST', path: '/order/create', url: page })
    expect(apifoxApiFromDocument({ name: '订单', method: 'GET', endpoint: '<<baseUrl>>/order/list', pageUrl: page })).toMatchObject({
      method: 'GET',
      path: '/order/list'
    })
    expect(apifoxApiFromDocument({ name: '用户', method: 'GET', endpoint: '{{baseUrl}}/user/list', pageUrl: page })?.path).toBe('/user/list')
    expect(apifoxApiFromDocument({ name: '', method: 'PUT', endpoint: '/user/1', pageUrl: page })).toMatchObject({
      name: '/user/1',
      path: '/user/1'
    })
    expect(apifoxApiFromDocument({ name: '首页', method: 'GET', endpoint: 'https://', pageUrl: page })).toBeNull()
    expect(apifoxApiFromDocument({ name: '目录', method: 'GET', endpoint: 'https://api.example.com', pageUrl: page })).toBeNull()
    expect(apifoxApiFromDocument({ name: '创建订单', method: 'POST', endpoint: '/order/create', pageUrl: 'https://example.com' })).toBeNull()
  })
})
