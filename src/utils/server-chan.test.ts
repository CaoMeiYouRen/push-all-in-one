import { describe, it, expect } from 'vitest'
import { resolveServerChanEndpoint } from './server-chan'

describe('resolveServerChanEndpoint', () => {
    it('should route ServerChan Max key and preserve case', () => {
        const key = 'scx-12345-AbCdEfGhIjKlMnOpQrStUvWx'
        expect(resolveServerChanEndpoint(`  ${key}  `, { fieldName: 'SERVER_CHAN_TURBO_SENDKEY' })).toEqual({
            sendkey: key,
            uid: '12345',
            variant: 'max',
            url: `https://12345.max.ft07.com/${key}.send`,
        })
    })

    it('should accept max 20-digit uid for ServerChan Max key', () => {
        const uid = '9'.repeat(20)
        const key = `scx-${uid}-TokenAbC`
        const resolved = resolveServerChanEndpoint(key, { fieldName: 'SERVER_CHAN_TURBO_SENDKEY' })
        expect(resolved.uid).toBe(uid)
        expect(resolved.url).toBe(`https://${uid}.max.ft07.com/${key}.send`)
    })

    it('should route ServerChan V3 key', () => {
        const key = 'sctp12345tAbCdEf'
        expect(resolveServerChanEndpoint(key, { fieldName: 'SERVER_CHAN_V3_SENDKEY', allowTurboFallback: false })).toEqual({
            sendkey: key,
            uid: '12345',
            variant: 'v3',
            url: `https://12345.push.ft07.com/send/${key}.send`,
        })
    })

    it('should route Turbo key when allowTurboFallback is enabled', () => {
        const key = 'SCT12345TAbCdEf'
        expect(resolveServerChanEndpoint(` ${key}\t`, { fieldName: 'SERVER_CHAN_TURBO_SENDKEY' })).toEqual({
            sendkey: key,
            variant: 'turbo',
            url: `https://sctapi.ftqq.com/${key}.send`,
        })
    })

    it.each([
        'scx-0-abc',
        'scx-abc-def',
        'scx-1-',
        'scx-1',
        `scx-${'1'.repeat(21)}-abc`,
    ])('should reject invalid Max key (%s) without leaking it', (invalidKey) => {
        let thrown: Error | undefined
        try {
            resolveServerChanEndpoint(invalidKey, { fieldName: 'SENDKEY' })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).toContain('SENDKEY 不合法！')
        expect(thrown?.message).not.toContain(invalidKey)
    })

    it.each([
        'sctpabc',
        'sctp',
        'sctp-123t',
    ])('should reject invalid sctp key (%s) without leaking it', (invalidKey) => {
        let thrown: Error | undefined
        try {
            resolveServerChanEndpoint(invalidKey, { fieldName: 'SENDKEY' })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).toContain('SENDKEY 不合法！')
        expect(thrown?.message).not.toContain(invalidKey)
    })

    it('should reject non-Max/non-V3 key when allowTurboFallback is false', () => {
        const key = 'SCX-12345-AbCdEf'
        let thrown: Error | undefined
        try {
            resolveServerChanEndpoint(key, { fieldName: 'SERVER_CHAN_V3_SENDKEY', allowTurboFallback: false })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).toBe('SERVER_CHAN_V3_SENDKEY 不合法！')
        expect(thrown?.message).not.toContain(key)
    })

    it('should reject empty or whitespace-only key', () => {
        expect(() => resolveServerChanEndpoint('   ', { fieldName: 'SENDKEY' })).toThrow('"SENDKEY" 字段是必须的！')
    })
})
