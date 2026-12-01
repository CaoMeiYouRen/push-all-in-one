import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import axios from 'axios'
import debug from 'debug'

vi.mock('axios', () => ({
    __esModule: true,
    default: vi.fn(),
}))

import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'
import { ajax } from './ajax'

const mockedAxios = vi.mocked(axios)

describe('ajax', () => {
    const originalEnv = { ...process.env }

    beforeEach(() => {
        vi.clearAllMocks()
        process.env = { ...originalEnv }
        delete process.env.HTTP_PROXY
        delete process.env.HTTPS_PROXY
        delete process.env.SOCKS_PROXY
        delete process.env.NO_PROXY
        mockedAxios.mockResolvedValue({ data: {}, status: 200, statusText: 'OK', headers: {}, config: {} } as any)
    })

    afterEach(() => {
        process.env = originalEnv
    })

    it('should send GET request with query params', async () => {
        await ajax({
            url: 'https://example.com/api',
            query: { a: 1, b: 'test' },
            method: 'GET',
        })
        expect(mockedAxios).toHaveBeenCalledTimes(1)
        const [url, config = {}] = mockedAxios.mock.calls[0]!
        expect(url).toBe('https://example.com/api')
        expect(config.method).toBe('GET')
        expect(config.params).toEqual({ a: 1, b: 'test' })
        expect(config.timeout).toBe(60000)
        expect(config.proxy).toBe(false)
    })

    it('should convert form-urlencoded data', async () => {
        await ajax({
            url: 'https://example.com/api',
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            data: {
                text: 'hello world',
                num: '1',
            },
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.data).toBe('text=hello+world&num=1')
    })

    it('should keep json data as object', async () => {
        const data = { text: 'hello' }
        await ajax({
            url: 'https://example.com/api',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            data,
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.data).toEqual(data)
    })

    it('should use HTTPS_PROXY as HttpsProxyAgent', async () => {
        process.env.HTTPS_PROXY = 'http://127.0.0.1:7890'
        await ajax({
            url: 'https://example.com/api',
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.httpAgent).toBeInstanceOf(HttpsProxyAgent)
    })

    it('should use SOCKS_PROXY as SocksProxyAgent', async () => {
        process.env.SOCKS_PROXY = 'socks://127.0.0.1:7890'
        await ajax({
            url: 'https://example.com/api',
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.httpAgent).toBeInstanceOf(SocksProxyAgent)
    })

    it('should prioritize proxyUrl over environment variables', async () => {
        process.env.HTTPS_PROXY = 'http://127.0.0.1:7890'
        await ajax({
            url: 'https://example.com/api',
            proxyUrl: 'socks://127.0.0.1:7891',
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.httpAgent).toBeInstanceOf(SocksProxyAgent)
    })

    it('should disable proxy when NO_PROXY is true', async () => {
        process.env.NO_PROXY = 'true'
        process.env.HTTPS_PROXY = 'http://127.0.0.1:7890'
        await ajax({
            url: 'https://example.com/api',
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(config.httpAgent).toBeNull()
    })

    it('should return error response when axios rejects with response', async () => {
        const errorResponse = { data: { errcode: 400 }, status: 400, statusText: 'Bad Request', headers: {}, config: {} }
        mockedAxios.mockRejectedValue({ response: errorResponse })
        const result = await ajax({
            url: 'https://example.com/api',
        })
        expect(result).toEqual(errorResponse)
    })

    it('should throw error when axios rejects without response', async () => {
        mockedAxios.mockRejectedValue(new Error('network error'))
        await expect(ajax({
            url: 'https://example.com/api',
        })).rejects.toThrow('network error')
    })

    it('should mask tokens in success response debug log', async () => {
        mockedAxios.mockResolvedValue({
            data: { access_token: 'ACCESS_TOKEN_SECRET', errcode: 0 },
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {},
        } as any)
        debug.enable('push:ajax')
        const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
        try {
            await ajax({ url: 'https://example.com/api' })
            const logged = spy.mock.calls.map((args) => String(args[0])).join('\n')
            expect(logged).toContain('response data')
            expect(logged).not.toContain('ACCESS_TOKEN_SECRET')
        } finally {
            spy.mockRestore()
            debug.disable()
        }
    })

    it('should strip request details from non-response errors', async () => {
        const error = Object.assign(new Error('connect ECONNREFUSED'), {
            code: 'ECONNREFUSED',
            config: {
                url: 'https://example.com/botSECRET/send',
                headers: { Authorization: 'Bearer HEADER_SECRET' },
                data: '{"token":"BODY_SECRET"}',
            },
            request: { _header: 'Authorization: Bearer HEADER_SECRET' },
        })
        mockedAxios.mockRejectedValue(error)
        try {
            await ajax({ url: 'https://example.com/api' })
            throw new Error('should not reach here')
        } catch (thrown) {
            const sanitized = thrown as any
            expect(sanitized.message).toBe('connect ECONNREFUSED')
            expect(sanitized.code).toBe('ECONNREFUSED')
            expect(sanitized.config).toBeUndefined()
            expect(sanitized.request).toBeUndefined()
            expect(JSON.stringify(sanitized)).not.toContain('SECRET')
        }
    })

    it('should reject cloud metadata urls before sending', async () => {
        await expect(ajax({
            url: 'http://169.254.169.254/latest/meta-data/',
        })).rejects.toThrow('云元数据')
        expect(mockedAxios).not.toHaveBeenCalled()
    })

    it('should reject private urls in strict mode', async () => {
        process.env.PUSH_SSRF_ALLOW_PRIVATE_NETWORK = 'false'
        await expect(ajax({
            url: 'http://127.0.0.1:5700/send_msg',
        })).rejects.toThrow('禁止访问内网地址')
        expect(mockedAxios).not.toHaveBeenCalled()
    })

    it('should validate redirect targets', async () => {
        await ajax({
            url: 'https://example.com/api',
        })
        const [, config = {}] = mockedAxios.mock.calls[0]!
        expect(() => (config.beforeRedirect as (options: Record<string, unknown>) => void)({ href: 'http://169.254.169.254/' })).toThrow('云元数据')
    })

    it('should reject non-http urls', async () => {
        await expect(ajax({
            url: 'file:///etc/passwd',
        })).rejects.toThrow('不支持的协议')
        expect(mockedAxios).not.toHaveBeenCalled()
    })
})
