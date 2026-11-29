import http from 'node:http'
import debug from 'debug'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ajax } from '@/utils/ajax'

const BOT_TOKEN = 'AAFAKE-repro-token-not-real-0000000'
const HEADER_TOKEN = 'FAKE_HEADER_TOKEN'
const QUERY_SECRET = 'FAKE_QUERY_SECRET'
const BODY_SECRET = 'FAKE_BODY_SECRET'

let server: http.Server
let base = ''
let statusCode = 403

beforeAll(async () => {
    process.env.NO_PROXY = 'true'
    server = http.createServer((req, res) => {
        res.writeHead(statusCode, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, description: 'Forbidden: bot was blocked by the user' }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address() as { port: number }
    base = `http://127.0.0.1:${addr.port}`
})

afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
})

beforeEach(() => {
    statusCode = 403
})

function requestConfig(url: string) {
    return {
        url,
        method: 'POST' as const,
        headers: { Authorization: `Bearer ${HEADER_TOKEN}` },
        query: { key: QUERY_SECRET },
        data: { token: BODY_SECRET, text: 'hello' },
    }
}

describe('ajax 日志安全', () => {
    it('失败时不输出 url/query/body/header 中的密钥', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        const response = await ajax(requestConfig(`${base}/bot${BOT_TOKEN}/sendMessage`))
        const logged = spy.mock.calls.map((args) => args.map((arg) => String(arg)).join(' ')).join('\n')
        spy.mockRestore()

        expect(response.status).toBe(403)
        expect(response.data).toEqual({ ok: false, description: 'Forbidden: bot was blocked by the user' })
        expect(logged).toContain('403')
        expect(logged).toContain('Forbidden')
        expect(logged).toContain('127.0.0.1')
        expect(logged).not.toContain(BOT_TOKEN)
        expect(logged).not.toContain(HEADER_TOKEN)
        expect(logged).not.toContain(QUERY_SECRET)
        expect(logged).not.toContain(BODY_SECRET)
    })

    it('DEBUG 输出不包含 url/query/body/header 中的密钥', async () => {
        statusCode = 200
        const previousDebug = process.env.DEBUG
        debug.enable('push:ajax')
        const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
        try {
            await ajax(requestConfig(`${base}/bot${BOT_TOKEN}/sendMessage?key=${QUERY_SECRET}`))
            const logged = spy.mock.calls.map((args) => String(args[0])).join('\n')
            expect(logged).toContain('ajax config')
            expect(logged).toContain('127.0.0.1')
            expect(logged).not.toContain(BOT_TOKEN)
            expect(logged).not.toContain(HEADER_TOKEN)
            expect(logged).not.toContain(QUERY_SECRET)
            expect(logged).not.toContain(BODY_SECRET)
        } finally {
            spy.mockRestore()
            if (previousDebug === undefined) {
                delete process.env.DEBUG
                debug.disable()
            } else {
                process.env.DEBUG = previousDebug
                debug.enable(previousDebug)
            }
        }
    })
})
