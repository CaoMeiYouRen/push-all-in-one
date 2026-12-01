import { BlockList, isIP } from 'node:net'

/**
 * 出站 URL 安全校验。
 *
 * 默认放行私网/回环地址，以兼容自托管 OneBot、PushDeer、本地 SMTP 等场景；
 * 云元数据地址始终拦截。多租户部署可设置 PUSH_SSRF_ALLOW_PRIVATE_NETWORK=false，
 * 一并拒绝私网/回环/单标签主机名。
 *
 * 注意：这里只做字面量主机与协议校验，不解析 DNS，也不覆盖 DNS rebinding；
 * 需要更强防护的宿主应自行在连接层校验解析结果。
 */

const PRIVATE_RANGES = [
    '0.0.0.0/8',
    '10.0.0.0/8',
    '100.64.0.0/10',
    '127.0.0.0/8',
    '169.254.0.0/16',
    '172.16.0.0/12',
    '192.0.0.0/24',
    '192.0.2.0/24',
    '192.168.0.0/16',
    '198.18.0.0/15',
    '198.51.100.0/24',
    '203.0.113.0/24',
    '224.0.0.0/4',
    '240.0.0.0/4',
    '::/128',
    '::/96',
    '::1/128',
    'fc00::/7',
    'fe80::/10',
    'ff00::/8',
    '64:ff9b::/96',
    '2001:db8::/32',
    // 严格模式下拒绝所有 IPv4-mapped IPv6，避免用映射形式绕过 IPv4 判断
    '::ffff:0:0/96',
]

const METADATA_ADDRESSES = [
    '169.254.169.254/32',
    '169.254.170.2/32',
    '100.100.100.200/32',
    'fd00:ec2::254/128',
    '::ffff:169.254.169.254/128',
    '::ffff:169.254.170.2/128',
    '::ffff:100.100.100.200/128',
]

const METADATA_HOSTNAMES = new Set([
    'metadata',
    'metadata.google.internal',
    'instance-data',
])

const BLOCKED_HOSTNAME_SUFFIXES = ['.localhost', '.internal', '.local']

function createBlockList(ranges: string[]): BlockList {
    const blockList = new BlockList()
    for (const range of ranges) {
        const [address, prefix] = range.split('/')
        const family = isIP(address)
        if (!family) {
            continue
        }
        if (typeof prefix === 'undefined') {
            blockList.addAddress(address, family === 6 ? 'ipv6' : 'ipv4')
            continue
        }
        blockList.addSubnet(address, Number(prefix), family === 6 ? 'ipv6' : 'ipv4')
    }
    return blockList
}

const privateBlockList = createBlockList(PRIVATE_RANGES)
const metadataBlockList = createBlockList(METADATA_ADDRESSES)

export interface SafeUrlOptions {
    /** 是否允许私网/回环地址，默认读取 PUSH_SSRF_ALLOW_PRIVATE_NETWORK（默认允许） */
    allowPrivateNetwork?: boolean
}

export function isPrivateNetworkAllowed(): boolean {
    return process.env.PUSH_SSRF_ALLOW_PRIVATE_NETWORK !== 'false'
}

function normalizeHostname(hostname: string): string {
    let host = hostname.trim().toLowerCase()
    if (host.startsWith('[') && host.endsWith(']')) {
        host = host.slice(1, -1)
    }
    let end = host.length
    while (end > 0 && host.charCodeAt(end - 1) === 46) { // 46 = '.'
        end--
    }
    return host.slice(0, end)
}

function assertHostAllowed(hostname: string, options: SafeUrlOptions = {}): void {
    const host = normalizeHostname(hostname)
    if (!host) {
        throw new Error('URL 缺少主机名')
    }
    const allowPrivateNetwork = options.allowPrivateNetwork ?? isPrivateNetworkAllowed()
    const family = isIP(host)
    if (family) {
        const type = family === 6 ? 'ipv6' : 'ipv4'
        if (metadataBlockList.check(host, type)) {
            throw new Error(`禁止访问云元数据地址：${host}`)
        }
        if (!allowPrivateNetwork && privateBlockList.check(host, type)) {
            throw new Error(`禁止访问内网地址：${host}`)
        }
        return
    }
    if (METADATA_HOSTNAMES.has(host)) {
        throw new Error(`禁止访问云元数据地址：${host}`)
    }
    if (!allowPrivateNetwork) {
        if (host === 'localhost' || BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix)) || !host.includes('.')) {
            throw new Error(`禁止访问内网主机：${host}`)
        }
    }
}

/**
 * 校验 HTTP(S) 目标 URL，返回解析后的 URL。
 * 非 http/https 协议始终拒绝。
 */
export function assertSafeHttpUrl(input: string | URL, options: SafeUrlOptions = {}): URL {
    let url: URL
    try {
        url = typeof input === 'string' ? new URL(input) : input
    } catch {
        throw new Error('无效的 URL')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error(`不支持的协议：${url.protocol}`)
    }
    assertHostAllowed(url.hostname, options)
    return url
}

/**
 * 校验代理 URL（http/https/socks/socks5）。
 * 代理通常部署在本机，因此私网地址默认放行；云元数据地址仍拒绝。
 */
export function assertSafeProxyUrl(input: string): URL {
    let url: URL
    try {
        url = new URL(input)
    } catch {
        throw new Error('无效的代理 URL')
    }
    if (!['http:', 'https:', 'socks:', 'socks5:'].includes(url.protocol)) {
        throw new Error(`不支持的代理协议：${url.protocol}`)
    }
    assertHostAllowed(url.hostname, { allowPrivateNetwork: true })
    return url
}

/**
 * 校验非 URL 形式的外部主机（例如 SMTP host）。
 * 只拒绝带协议/路径/空白的主机名与云元数据地址；私网默认放行。
 */
export function assertSafeHost(hostname: string, options: SafeUrlOptions = {}): void {
    if (!hostname || /\s/.test(hostname) || hostname.includes('/') || hostname.includes('://')) {
        throw new Error('无效的主机名')
    }
    assertHostAllowed(hostname, options)
}
