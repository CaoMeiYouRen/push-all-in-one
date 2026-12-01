import { afterEach, describe, expect, it } from 'vitest'
import { assertSafeHost, assertSafeHttpUrl, assertSafeProxyUrl } from './url'

describe('url security guard', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('allows public https urls', () => {
        expect(assertSafeHttpUrl('https://example.com/path').hostname).toBe('example.com')
    })

    it('allows private urls by default for self-hosted channels', () => {
        expect(assertSafeHttpUrl('http://127.0.0.1:5700').hostname).toBe('127.0.0.1')
        expect(assertSafeHttpUrl('http://[::1]:5700').hostname).toBe('[::1]')
    })

    it('rejects private urls in strict mode', () => {
        process.env.PUSH_SSRF_ALLOW_PRIVATE_NETWORK = 'false'
        expect(() => assertSafeHttpUrl('http://127.0.0.1:5700')).toThrow('禁止访问内网地址')
        expect(() => assertSafeHttpUrl('http://192.168.1.1')).toThrow('禁止访问内网地址')
        expect(() => assertSafeHttpUrl('http://localhost:5700')).toThrow('禁止访问内网主机')
        expect(() => assertSafeHttpUrl('http://onebot:5700')).toThrow('禁止访问内网主机')
        expect(assertSafeHttpUrl('https://example.com').hostname).toBe('example.com')
    })

    it('always rejects cloud metadata addresses', () => {
        expect(() => assertSafeHttpUrl('http://169.254.169.254/latest/meta-data/')).toThrow('云元数据')
        expect(() => assertSafeHttpUrl('http://[::ffff:169.254.169.254]/')).toThrow('云元数据')
        expect(() => assertSafeHttpUrl('http://metadata.google.internal/')).toThrow('云元数据')
        expect(() => assertSafeHost('169.254.169.254')).toThrow('云元数据')
    })

    it('rejects non-http protocols', () => {
        expect(() => assertSafeHttpUrl('file:///etc/passwd')).toThrow('不支持的协议')
        expect(() => assertSafeHttpUrl('gopher://example.com')).toThrow('不支持的协议')
    })

    it('validates proxy protocols and metadata', () => {
        expect(assertSafeProxyUrl('socks5://127.0.0.1:1080').hostname).toBe('127.0.0.1')
        expect(assertSafeProxyUrl('http://user:pass@127.0.0.1:7890').hostname).toBe('127.0.0.1')
        expect(() => assertSafeProxyUrl('ftp://127.0.0.1')).toThrow('不支持的代理协议')
        expect(() => assertSafeProxyUrl('http://169.254.169.254:80')).toThrow('云元数据')
    })

    it('validates bare smtp host', () => {
        expect(() => assertSafeHost('smtp.example.com')).not.toThrow()
        expect(assertSafeHost('127.0.0.1'))
        expect(() => assertSafeHost('http://smtp.example.com')).toThrow('无效的主机名')
        expect(() => assertSafeHost('smtp.example.com/path')).toThrow('无效的主机名')
    })
})
