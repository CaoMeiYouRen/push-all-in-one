import axios, { AxiosResponse, Method, AxiosRequestHeaders } from 'axios'
import debug from 'debug'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'
import { isHttpURL, isSocksUrl, logger, maskSecret, maskSensitiveData, maskSensitiveText } from './helper'
import { assertSafeHttpUrl, assertSafeProxyUrl } from './url'

const Debugger = debug('push:ajax')

/**
 * 提取 URL 的 origin，避免日志中输出 path/query 里携带的密钥
 *
 * @author CaoMeiYouRen
 * @date 2026-11-29
 * @param url 请求地址
 * @param [baseURL] 基础地址
 */
function getOrigin(url?: string, baseURL?: string): string {
    if (!url) {
        return ''
    }
    try {
        return new URL(url, baseURL || undefined).origin
    } catch {
        return ''
    }
}

/**
 * 将响应体格式化为单行日志，避免对象被完整展开
 *
 * @author CaoMeiYouRen
 * @date 2026-11-29
 * @param data 响应体
 */
function formatResponseData(data: unknown): string {
    if (typeof data === 'string') {
        return maskSensitiveText(data)
    }
    try {
        return JSON.stringify(data)
    } catch {
        return maskSensitiveText(String(data))
    }
}

/**
 * 生成用于 DEBUG 的响应摘要：对象按 key 脱敏，字符串按常见密钥模式脱敏并截断
 */
function summarizeResponseData(data: unknown): unknown {
    if (typeof data === 'string') {
        return maskSensitiveText(data).slice(0, 1000)
    }
    return maskSensitiveData(data)
}

/**
 * 清理 AxiosError 中的请求详情，避免宿主记录错误时泄露 Authorization、body 与 URL。
 * 保留 message/name/stack/code/status 等定位问题所需字段。
 */
function sanitizeRequestError(error: unknown): unknown {
    if (!error || typeof error !== 'object') {
        return error
    }
    const candidate = error as { config?: unknown, request?: unknown }
    try {
        delete candidate.config
        delete candidate.request
    } catch {
        // 属性不可删除时降级为包装错误
    }
    if (candidate.config === undefined && candidate.request === undefined) {
        return error
    }
    const original = error as { message?: string, name?: string, stack?: string, code?: unknown, status?: unknown }
    const sanitized = new Error(original.message || String(error))
    sanitized.name = original.name || sanitized.name
    if (original.stack) {
        sanitized.stack = original.stack
    }
    Object.assign(sanitized, {
        code: original.code,
        status: original.status,
        isAxiosError: true,
    })
    return sanitized
}

/**
 * 解析本次请求的最终目标 URL，用于请求前的安全校验。
 * 解析失败时返回 undefined，交由 axios 抛出原有错误。
 */
function resolveTargetUrl(url: string, baseURL?: string): URL | undefined {
    try {
        if (/^[a-z][a-z\d+.-]*:/i.test(url)) {
            return new URL(url)
        }
        if (baseURL) {
            return new URL(url, baseURL)
        }
    } catch {
        // 交给 axios 处理无效 URL
    }
    return undefined
}

interface AjaxConfig {
    url: string
    query?: Record<string, unknown>
    data?: Record<string, unknown> | string | Buffer | ArrayBuffer
    method?: Method
    headers?: Record<string, unknown>
    baseURL?: string
    proxyUrl?: string
}

/**
 * axios 接口封装
 *
 * @author CaoMeiYouRen
 * @date 2021-02-27
 * @export
 * @param config
 * @returns
 */
export async function ajax<T = any>(config: AjaxConfig): Promise<AxiosResponse<T>> {
    try {
        // 只输出请求元信息，禁止输出 query/body/header 值，避免消息正文与密钥进入日志
        Debugger('ajax config: %O', {
            method: config.method || 'GET',
            url: getOrigin(config.url, config.baseURL),
            headerKeys: Object.keys(config.headers || {}),
            queryKeys: Object.keys(config.query || {}),
            dataType: typeof config.data,
            dataLength: typeof config.data === 'string' ? config.data.length : undefined,
            proxyUrl: maskSecret(config.proxyUrl),
        })
        const { url, query = {}, method = 'GET', baseURL = '', proxyUrl } = config
        const targetUrl = resolveTargetUrl(url, baseURL)
        if (targetUrl) {
            assertSafeHttpUrl(targetUrl)
        }
        const headers = (config.headers || {}) as AxiosRequestHeaders
        let { data = {} } = config

        if (headers['Content-Type'] === 'application/x-www-form-urlencoded' && typeof data === 'object') {
            data = new URLSearchParams(data as Record<string, string>).toString()
        }

        let httpAgent: HttpsProxyAgent<string> | SocksProxyAgent | null = null
        Debugger('NO_PROXY: %s', process.env.NO_PROXY)
        if (process.env.NO_PROXY !== 'true') {
            Debugger('HTTP_PROXY: %s', maskSecret(process.env.HTTP_PROXY))
            Debugger('HTTPS_PROXY: %s', maskSecret(process.env.HTTPS_PROXY))
            Debugger('SOCKS_PROXY: %s', maskSecret(process.env.SOCKS_PROXY))
            const { HTTP_PROXY, HTTPS_PROXY, SOCKS_PROXY } = process.env
            if (proxyUrl && (isHttpURL(proxyUrl) || isSocksUrl(proxyUrl))) {
                assertSafeProxyUrl(proxyUrl)
                httpAgent = isHttpURL(proxyUrl) ? new HttpsProxyAgent(proxyUrl) : new SocksProxyAgent(proxyUrl)
            } else if (HTTPS_PROXY) {
                httpAgent = new HttpsProxyAgent(HTTPS_PROXY)
            } else if (HTTP_PROXY) {
                httpAgent = new HttpsProxyAgent(HTTP_PROXY)
            } else if (SOCKS_PROXY) {
                httpAgent = new SocksProxyAgent(SOCKS_PROXY)
            }
        }
        const response = await axios(url, {
            baseURL,
            method,
            headers,
            params: query,
            data,
            timeout: 60000,
            httpAgent,
            httpsAgent: httpAgent,
            proxy: false,
            // 重定向逐跳校验，避免公网地址 302 到内网/元数据地址
            beforeRedirect: (redirectOptions: Record<string, any>) => {
                const href = redirectOptions.href
                    || (redirectOptions.protocol && redirectOptions.hostname
                        ? `${redirectOptions.protocol}//${redirectOptions.hostname}${redirectOptions.path || ''}`
                        : '')
                if (href) {
                    assertSafeHttpUrl(href)
                }
            },
        })
        Debugger('response data: %O', summarizeResponseData(response.data))
        return response
    } catch (error) {
        const err = error as { response?: AxiosResponse }
        if (err?.response) {
            const { status, statusText, data: responseData, config: responseConfig } = err.response
            const method = (responseConfig?.method || 'request').toUpperCase()
            const origin = getOrigin(responseConfig?.url, responseConfig?.baseURL)
            // 只记录定位问题所需的信息，禁止输出 config/request，避免泄露 url/query/body/header 中的密钥
            logger.error(`[ajax] ${method} ${origin} ${status} ${statusText}: ${formatResponseData(maskSensitiveData(responseData))}`)
            Debugger('error response: %O', { status, statusText, data: summarizeResponseData(responseData) })
            return err.response
        }
        throw sanitizeRequestError(error)
    }
}
