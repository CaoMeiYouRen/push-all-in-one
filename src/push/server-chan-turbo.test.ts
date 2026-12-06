import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/ajax', () => ({
    ajax: vi.fn(),
}))

import { ServerChanTurbo } from './server-chan-turbo'
import { ajax } from '@/utils/ajax'

const mockedAjax = vi.mocked(ajax)

describe('ServerChanTurbo', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockedAjax.mockResolvedValue({ data: { code: 0 }, status: 200, statusText: 'OK', headers: {}, config: {} } as any)
    })

    it('should validate config', () => {
        expect(() => new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: '' })).toThrow('"SERVER_CHAN_TURBO_SENDKEY" 字段是必须的！')
    })

    it('should send push request', async () => {
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: 'SCTtestkey123' })
        const result = await serverChanTurbo.send('测试标题', '测试内容')
        expect(result.data).toEqual({ code: 0 })
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe('https://sctapi.ftqq.com/SCTtestkey123.send')
        expect(config.method).toBe('POST')
        expect(config.headers).toEqual({
            'Content-Type': 'application/x-www-form-urlencoded',
        })
        expect(config.data).toEqual({
            text: '测试标题',
            desp: '测试内容',
        })
    })

    it('should convert noip option to string', async () => {
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: 'SCTtestkey123' })
        await serverChanTurbo.send('测试标题', '', { noip: 1 })
        const [config] = mockedAjax.mock.calls[0]
        expect((config.data as any).noip).toBe('1')
    })

    it('should not mutate the provided option object', async () => {
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: 'SCTtestkey123' })
        const option = { noip: 1 as const }
        await serverChanTurbo.send('测试标题', '测试内容', option)
        expect(option).toEqual({ noip: 1 })
        const [config] = mockedAjax.mock.calls[0]
        expect((config.data as any).noip).toBe('1')
    })

    it('should route ServerChan Max sendkey to max.ft07.com and preserve case', async () => {
        const sendkey = 'scx-12345-AbCdEfGhIjKlMnOpQrStUvWx'
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: `  ${sendkey}  ` })
        const result = await serverChanTurbo.send('测试标题', '测试内容', { short: '摘要' })
        expect(result.data).toEqual({ code: 0 })
        expect(mockedAjax).toHaveBeenCalledTimes(1)
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe(`https://12345.max.ft07.com/${sendkey}.send`)
        expect(config.method).toBe('POST')
        expect(config.headers).toEqual({
            'Content-Type': 'application/x-www-form-urlencoded',
        })
        expect(config.data).toEqual({
            text: '测试标题',
            desp: '测试内容',
            short: '摘要',
        })
    })

    it('should route ServerChan V3 sendkey to push.ft07.com', async () => {
        const sendkey = 'sctp12345tAbCdEf'
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: sendkey })
        await serverChanTurbo.send('测试标题', '测试内容')
        expect(mockedAjax).toHaveBeenCalledTimes(1)
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe(`https://12345.push.ft07.com/send/${sendkey}.send`)
    })

    it('should route Turbo sendkey to sctapi.ftqq.com with whitespace trimmed', async () => {
        const sendkey = 'SCT12345TAbCdEf'
        const serverChanTurbo = new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: ` ${sendkey}\n` })
        await serverChanTurbo.send('测试标题', '测试内容')
        expect(mockedAjax).toHaveBeenCalledTimes(1)
        const [config] = mockedAjax.mock.calls[0]
        expect(config.url).toBe(`https://sctapi.ftqq.com/${sendkey}.send`)
    })

    it.each([
        'scx-0-abc',
        'scx-abc-def',
        'scx-1-',
        'scx-1',
        `scx-${'1'.repeat(21)}-abc`,
    ])('should reject invalid ServerChan Max sendkey (%s) without fallback or key leak', (invalidKey) => {
        let thrown: Error | undefined
        try {
            new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: invalidKey })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).not.toContain(invalidKey)
        expect(mockedAjax).not.toHaveBeenCalled()
    })

    it.each([
        'sctpabc',
        'sctp',
        'sctp-123t',
    ])('should reject invalid sctp sendkey (%s) without fallback or key leak', (invalidKey) => {
        let thrown: Error | undefined
        try {
            new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: invalidKey })
        } catch (err) {
            thrown = err as Error
        }
        expect(thrown).toBeInstanceOf(Error)
        expect(thrown?.message).not.toContain(invalidKey)
        expect(mockedAjax).not.toHaveBeenCalled()
    })

    it('should reject whitespace-only sendkey', () => {
        expect(() => new ServerChanTurbo({ SERVER_CHAN_TURBO_SENDKEY: '   ' })).toThrow('"SERVER_CHAN_TURBO_SENDKEY" 字段是必须的！')
    })
})
