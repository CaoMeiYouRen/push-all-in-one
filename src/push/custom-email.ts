import debug from 'debug'
import { createTransport, type Mail, type SMTPSentMessageInfo, type SMTPTransportOptions } from 'nodemailer'
import { Send } from '@/interfaces/send'
import { SendResponse } from '@/interfaces/response'
import { ConfigSchema, OptionSchema } from '@/interfaces/schema'
import { validate } from '@/utils/validate'
import { maskSensitiveData } from '@/utils/helper'
import { assertSafeHost } from '@/utils/url'

const Debugger = debug('push:custom-email')

/**
 * 默认允许透传到 nodemailer 的 option 字段。
 * 其余字段（attachments、headers、alternatives 等）可能读取本地文件或篡改邮件头，
 * 仅在 EMAIL_ALLOW_ADVANCED_OPTIONS=true 时放行。
 */
const SAFE_CUSTOM_EMAIL_OPTION_KEYS = ['to', 'from', 'subject', 'text', 'html'] as const

export type CustomEmailType = 'text' | 'html'
export interface CustomEmailConfig {
    /**
     *  邮件类型
     */
    EMAIL_TYPE: CustomEmailType
    /**
     * 收件邮箱
     */
    EMAIL_TO_ADDRESS: string
    /**
     * 发件邮箱
     */
    EMAIL_AUTH_USER: string
    /**
     * 发件授权码(或密码)
     */
    EMAIL_AUTH_PASS: string
    /**
     * 发件域名
     */
    EMAIL_HOST: string
    /**
     * 发件端口
     */
    EMAIL_PORT: number
    /**
     * 是否允许 option 透传完整的 nodemailer Mail.Options。
     * 默认关闭；仅在调用方完全可信时开启，避免 attachments/headers 等字段被滥用。
     */
    EMAIL_ALLOW_ADVANCED_OPTIONS?: boolean
    /**
     * 是否使用隐式 TLS。默认端口 465 为 true，其他端口为 false。
     */
    EMAIL_SECURE?: boolean
    /**
     * 非隐式 TLS 时是否强制 STARTTLS。默认 true；设为 false 才允许明文连接。
     */
    EMAIL_REQUIRE_TLS?: boolean
}

export type CustomEmailConfigSchema = ConfigSchema<CustomEmailConfig>

export const customEmailConfigSchema: CustomEmailConfigSchema = {
    EMAIL_TYPE: {
        type: 'select',
        title: '邮件类型',
        description: '邮件类型',
        required: true,
        default: 'text',
        options: [
            {
                label: '文本',
                value: 'text',
            },
            {
                label: 'HTML',
                value: 'html',
            },
        ],
    },
    EMAIL_TO_ADDRESS: {
        type: 'string',
        title: '收件邮箱',
        description: '收件邮箱',
        required: true,
        default: '',
    },
    EMAIL_AUTH_USER: {
        type: 'string',
        title: '发件邮箱',
        description: '发件邮箱',
        required: true,
        default: '',
    },
    EMAIL_AUTH_PASS: {
        type: 'string',
        title: '发件授权码(或密码)',
        description: '发件授权码(或密码)',
        required: true,
        default: '',
    },
    EMAIL_HOST: {
        type: 'string',
        title: '发件域名',
        description: '发件域名',
        required: true,
        default: '',
    },
    EMAIL_PORT: {
        type: 'number',
        title: '发件端口',
        description: '发件端口',
        required: true,
        default: 465,
    },
    EMAIL_ALLOW_ADVANCED_OPTIONS: {
        type: 'boolean',
        title: '允许高级邮件选项',
        description: '开启后 option 可透传完整的 nodemailer Mail.Options（含 attachments、headers 等），仅限调用方完全可信时使用；默认关闭',
        required: false,
        default: false,
    },
    EMAIL_SECURE: {
        type: 'boolean',
        title: '使用隐式 TLS',
        description: '是否使用隐式 TLS。默认端口 465 为 true，其他端口为 false',
        required: false,
        default: false,
    },
    EMAIL_REQUIRE_TLS: {
        type: 'boolean',
        title: '强制 STARTTLS',
        description: '非隐式 TLS 时是否强制 STARTTLS。默认 true；设为 false 才允许明文连接',
        required: false,
        default: true,
    },
} as const

export type CustomEmailOption = Mail.Options

type OptionalCustomEmailOption = Pick<CustomEmailOption, 'to' | 'from' | 'subject' | 'text' | 'html'>

/**
 * 由于 CustomEmailOption 的配置太多，所以不提供完整的 Schema，只提供部分配置 schema。
 * 如需使用完整的配置，请查看官方文档
 */
export type CustomEmailOptionSchema = OptionSchema<{
    [K in keyof OptionalCustomEmailOption]: string
}>

export const customEmailOptionSchema: CustomEmailOptionSchema = {
    to: {
        type: 'string',
        title: '收件邮箱',
        description: '收件邮箱',
        required: false,
        default: '',
    },
    from: {
        type: 'string',
        title: '发件邮箱',
        description: '发件邮箱',
        required: false,
        default: '',
    },
    subject: {
        type: 'string',
        title: '邮件主题',
        description: '邮件主题',
        required: false,
        default: '',
    },
    text: {
        type: 'string',
        title: '邮件内容',
        description: '邮件内容',
        required: false,
        default: '',
    },
    html: {
        type: 'string',
        title: '邮件内容',
        description: '邮件内容',
        required: false,
        default: '',
    },
} as const

/**
 * 自定义邮件。官方文档: https://github.com/nodemailer/nodemailer
 *
 * @author CaoMeiYouRen
 * @date 2023-03-12
 * @export
 * @class CustomEmail
 */
export class CustomEmail implements Send {

    // 命名空间
    static readonly namespace = '自定义邮件'

    static readonly configSchema = customEmailConfigSchema

    static readonly optionSchema = customEmailOptionSchema

    private config: CustomEmailConfig

    private transporter: Mail<SMTPSentMessageInfo, SMTPTransportOptions>

    /**
     * 过滤 option，默认只允许安全字段，防止 attachments/headers 等能力被外部输入利用
     */
    private sanitizeOption(option?: CustomEmailOption): CustomEmailOption {
        if (!option || typeof option !== 'object') {
            return {}
        }
        if (this.config.EMAIL_ALLOW_ADVANCED_OPTIONS) {
            return option
        }
        const safeOption: CustomEmailOption = {}
        const ignoredKeys: string[] = []
        for (const [key, value] of Object.entries(option)) {
            if ((SAFE_CUSTOM_EMAIL_OPTION_KEYS as readonly string[]).includes(key)) {
                (safeOption as Record<string, unknown>)[key] = value
            } else {
                ignoredKeys.push(key)
            }
        }
        if (ignoredKeys.length) {
            Debugger('CustomEmail option 中的高风险字段已忽略: %o', ignoredKeys)
        }
        return safeOption
    }

    constructor(config: CustomEmailConfig) {
        this.config = config
        Debugger('CustomEmailConfig: %o', maskSensitiveData(config))
        // 根据 configSchema 验证 config
        validate(config, CustomEmail.configSchema)
        assertSafeHost(this.config.EMAIL_HOST)
        const { EMAIL_AUTH_USER, EMAIL_AUTH_PASS, EMAIL_HOST, EMAIL_PORT } = this.config
        const port = Number(EMAIL_PORT)
        const secure = this.config.EMAIL_SECURE ?? port === 465
        const requireTLS = this.config.EMAIL_REQUIRE_TLS ?? !secure
        this.transporter = createTransport({
            host: EMAIL_HOST,
            port,
            secure,
            requireTLS,
            auth: {
                user: EMAIL_AUTH_USER,
                pass: EMAIL_AUTH_PASS,
            },
        })
    }

    /**
     * 释放资源（需要支持 Symbol.dispose）
     *
     * @author CaoMeiYouRen
     * @date 2024-11-08
     */
    [Symbol.dispose](): void {
        if (this.transporter) {
            this.transporter.close()
        }
    }

    /**
     *
     * @author CaoMeiYouRen
     * @date 2024-11-08
     * @param title 消息的标题
     * @param [desp] 消息的内容，支持 html
     * @param [option] 额外选项
     */
    async send(title: string, desp?: string, option?: CustomEmailOption): Promise<SendResponse<SMTPSentMessageInfo>> {
        const safeOption = this.sanitizeOption(option)
        Debugger('titleLength: %d, despLength: %d, optionKeys: %o', title?.length ?? 0, desp?.length ?? 0, Object.keys(safeOption))
        const { EMAIL_TYPE, EMAIL_TO_ADDRESS, EMAIL_AUTH_USER } = this.config
        if (!await this.transporter.verify()) {
            throw new Error('自定义邮件的发件配置无效')
        }
        const { to: _to, ...args } = safeOption
        const from = EMAIL_AUTH_USER
        const to = _to || EMAIL_TO_ADDRESS
        const type = EMAIL_TYPE
        const response = await this.transporter.sendMail({
            from,
            to,
            subject: title,
            [type]: desp,
            ...args,
        })
        if (typeof Symbol.dispose === 'undefined') { // 如果不支持 Symbol.dispose ，则手动释放
            this.transporter.close()
        }
        Debugger('CustomEmail Response: %o', response)
        if (response.response?.includes('250 OK')) {
            return {
                status: 200,
                statusText: 'OK',
                data: response,
                headers: {},
            }
        }
        return {
            status: 500,
            statusText: 'Internal Server Error',
            data: response,
            headers: {},
        }
    }

}
