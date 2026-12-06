import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/ajax', () => ({
    ajax: vi.fn(),
}))

import { ServerChanV3 } from './server-chan-v3'
import { ajax } from '@/utils/ajax'

const mockedAjax = vi.mocked(ajax)

describe('ServerChanV3', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockedAjax.mockResolvedValue({ data: { code: 0 }, status: 200, statusText: 'OK', headers: {}, config: {} } as any)
    })

    it('should validate config', () => {
        expect(() => new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: '' })).toThrow('"SERVER_CHAN_V3_SENDKEY" 字段是必须的！')
    })

    it('should throw error when sendkey is invalid', () => {
        expect(() => new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: 'invalid-key' })).toThrow('SERVER_CHAN_V3_SENDKEY 不合法！')
    })

    it('should send push request', async () => {
        const serverChanV3 = new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: 'sctp442txxx' })
        const result = await serverChanV3.send('测试标题', '测试内容')
        expect(result.data).toEqual({ code: 0 })
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe('https://442.push.ft07.com/send/sctp442txxx.send')
        expect(config.method).toBe('POST')
        expect(config.headers).toEqual({
            'Content-Type': 'application/json',
        })
        expect(config.data).toEqual({
            text: '测试标题',
            desp: '测试内容',
        })
    })

    it('should join tags array with separator', async () => {
        const serverChanV3 = new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: 'sctp442txxx' })
        await serverChanV3.send('测试标题', '测试内容', { tags: ['a', 'b'] } as any)
        const [config] = mockedAjax.mock.calls[0]
        expect((config.data as any).tags).toBe('a|b')
    })

    it('should not mutate the provided option object', async () => {
        const serverChanV3 = new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: 'sctp442txxx' })
        const option = { tags: ['a', 'b'] }
        await serverChanV3.send('测试标题', '测试内容', option)
        expect(option).toEqual({ tags: ['a', 'b'] })
        const [config] = mockedAjax.mock.calls[0]
        expect((config.data as any).tags).toBe('a|b')
    })

    it('should route ServerChan Max sendkey to max.ft07.com and preserve case', async () => {
        const sendkey = 'scx-12345-AbCdEfGhIjKlMnOpQrStUvWx'
        const serverChanV3 = new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: `  ${sendkey}  ` })
        const result = await serverChanV3.send('测试标题', '测试内容', { tags: ['告警', '生产'], short: '摘要' })
        expect(result.data).toEqual({ code: 0 })
        expect(mockedAjax).toHaveBeenCalledTimes(1)
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe(`https://12345.max.ft07.com/${sendkey}.send`)
        expect(config.method).toBe('POST')
        expect(config.headers).toEqual({
            'Content-Type': 'application/json',
        })
        expect(config.data).toEqual({
            text: '测试标题',
            desp: '测试内容',
            tags: '告警|生产',
            short: '摘要',
        })
    })

    it('should trim whitespace around sctp sendkey', async () => {
        const sendkey = 'sctp12345tAbCdEf'
        const serverChanV3 = new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: ` ${sendkey} ` })
        await serverChanV3.send('测试标题', '测试内容')
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe(`https://12345.push.ft07.com/send/${sendkey}.send`)
    })

    it.each([
        'scx-0-abc',
        'scx-abc-def',
        'scx-1-',
        'scx-1',
        'SCX-12345-AbCdEf',
        'sctpabc',
    ])('should reject invalid sendkey (%s) without key leak', (invalidKey) => {
        let thrown: Error | undefined
        try {
            new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: invalidKey })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).toContain('SERVER_CHAN_V3_SENDKEY 不合法！')
        expect(thrown?.message).not.toContain(invalidKey)
        expect(mockedAjax).not.toHaveBeenCalled()
    })

    it('should reject whitespace-only sendkey', () => {
        expect(() => new ServerChanV3({ SERVER_CHAN_V3_SENDKEY: '   ' })).toThrow('"SERVER_CHAN_V3_SENDKEY" 字段是必须的！')
    })
})
