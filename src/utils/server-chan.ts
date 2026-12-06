const SERVER_CHAN_MAX_KEY_PATTERN = /^scx-([1-9][0-9]{0,19})-(.+)$/
const SERVER_CHAN_V3_KEY_PATTERN = /^sctp(\d+)t/

export interface ResolvedServerChanEndpoint {
    sendkey: string
    url: string
    uid?: string
    /** 命中的 SendKey 变体，保留用于日志与排障 */
    variant: 'max' | 'v3' | 'turbo'
}

export interface ResolveServerChanOptions {
    fieldName: string
    allowTurboFallback?: boolean
}

/**
 * 根据 Server酱 SendKey 前缀解析推送接口地址（与 serverchan-sdk 1.2.0 规则一致）：
 * - `scx-<uid>-<secret>`（严格区分大小写）-> `https://<uid>.max.ft07.com/<sendkey>.send`
 * - `sctp<uid>t...` -> `https://<uid>.push.ft07.com/send/<sendkey>.send`
 * - 其余（当 allowTurboFallback 为 true 时，如 Turbo `SCT...`）-> `https://sctapi.ftqq.com/<sendkey>.send`
 *
 * 格式非法时显式抛出错误，且错误消息中绝不包含原始 SendKey 或完整 URL。
 *
 * @export
 * @param rawSendKey 原始 SendKey
 * @param options 校验与路由选项
 */
export function resolveServerChanEndpoint(
    rawSendKey: string,
    options: ResolveServerChanOptions,
): ResolvedServerChanEndpoint {
    const { fieldName, allowTurboFallback = true } = options
    const sendkey = rawSendKey.trim()
    if (!sendkey) {
        throw new Error(`"${fieldName}" 字段是必须的！`)
    }
    if (sendkey.startsWith('scx-')) {
        const match = sendkey.match(SERVER_CHAN_MAX_KEY_PATTERN)
        if (!match) {
            throw new Error(`${fieldName} 不合法！Server酱 Max SendKey 格式错误`)
        }
        const uid = match[1]
        return {
            sendkey,
            uid,
            variant: 'max',
            url: `https://${uid}.max.ft07.com/${sendkey}.send`,
        }
    }
    if (sendkey.startsWith('sctp')) {
        const match = sendkey.match(SERVER_CHAN_V3_KEY_PATTERN)
        if (!match) {
            throw new Error(`${fieldName} 不合法！`)
        }
        const uid = match[1]
        return {
            sendkey,
            uid,
            variant: 'v3',
            url: `https://${uid}.push.ft07.com/send/${sendkey}.send`,
        }
    }
    if (!allowTurboFallback) {
        throw new Error(`${fieldName} 不合法！`)
    }
    return {
        sendkey,
        variant: 'turbo',
        url: `https://sctapi.ftqq.com/${sendkey}.send`,
    }
}
