import debug from 'debug'
import { Send } from '@/interfaces/send'
import { ajax } from '@/utils/ajax'
import { SendResponse } from '@/interfaces/response'
import { ConfigSchema, OptionSchema } from '@/interfaces/schema'
import { validate } from '@/utils/validate'
import { maskSecret } from '@/utils/helper'
import { resolveServerChanEndpoint } from '@/utils/server-chan'

const Debugger = debug('push:server-chan-v3')

export interface ServerChanV3Config {
    /**
     * 请前往 https://sc3.ft07.com/sendkey 领取
     */
    SERVER_CHAN_V3_SENDKEY: string
}

export type ServerChanV3ConfigSchema = ConfigSchema<ServerChanV3Config>
export const serverChanV3ConfigSchema: ServerChanV3ConfigSchema = {
    SERVER_CHAN_V3_SENDKEY: {
        type: 'string',
        title: 'SENDKEY',
        description: '请前往 https://sc3.ft07.com/sendkey 领取（也兼容 Server酱 Max SendKey，见 https://doc.max.ft07.com/）',
        required: true,
    },
} as const

/**
 * 附加参数
 */
export type ServerChanV3Option = {
    tags?: string | string[] // 标签列表，多个标签使用竖线分隔；也可以用数组格式，数组格式下不要加竖线
    short?: string // 推送消息的简短描述，用于指定消息卡片的内容部分，尤其是在推送markdown的时候
}

export type ServerChanV3OptionSchema = OptionSchema<{
    tags?: string[]
    short?: string
}>
export const serverChanV3OptionSchema: ServerChanV3OptionSchema = {
    tags: {
        type: 'array',
        title: '标签列表',
        description: '多个标签用数组格式',
        required: false,
    },
    short: {
        type: 'string',
        title: '推送消息的简短描述',
        description: '用于指定消息卡片的内容部分，尤其是在推送markdown的时候',
        required: false,
    },
} as const

export interface ServerChanV3Response {
    // 0 表示成功，其他值表示失败
    code: number
    message: string
    errno: number
    data: {
        // 推送消息的 ID
        pushid: string
        meta: {
            android: any
            devices: any[]
        }
    }
}

/**
 * Server酱³
 * 文档：https://sc3.ft07.com/doc
 * @author CaoMeiYouRen
 * @date 2024-10-04
 * @export
 * @class ServerChanV3
 */
export class ServerChanV3 implements Send {

    static readonly namespace = 'Server酱³'
    static readonly configSchema = serverChanV3ConfigSchema
    static readonly optionSchema = serverChanV3OptionSchema

    /**
     * 请前往 https://sc3.ft07.com/sendkey 领取
     *
     * @author CaoMeiYouRen
     * @date 2024-10-04
     * @private
     */
    private sendkey: string

    private uid: string = ''

    private url: string

    /**
     * 创建 ServerChanV3 实例
     * @author CaoMeiYouRen
     * @date 2024-11-08
     * @param config 请前往 https://sc3.ft07.com/sendkey 领取
     */
    constructor(config: ServerChanV3Config) {
        const { SERVER_CHAN_V3_SENDKEY } = config
        Debugger('set sendkey: "%s"', maskSecret(SERVER_CHAN_V3_SENDKEY))
        // 根据 configSchema 验证 config
        validate(config, ServerChanV3.configSchema)
        const endpoint = resolveServerChanEndpoint(SERVER_CHAN_V3_SENDKEY, {
            fieldName: 'SERVER_CHAN_V3_SENDKEY',
            allowTurboFallback: false,
        })
        this.sendkey = endpoint.sendkey
        this.uid = endpoint.uid || ''
        this.url = endpoint.url
    }

    /**
     * 发送消息
     *
     * @author CaoMeiYouRen
     * @date 2024-11-08
     * @param title 消息的标题
     * @param [desp=''] 消息的内容，支持 Markdown
     * @param [option={}] 额外发送选项
     */
    async send(title: string, desp: string = '', option: ServerChanV3Option = {}): Promise<SendResponse<ServerChanV3Response>> {
        Debugger('title: "%s", despLength: %d, optionKeys: %O', title, desp?.length ?? 0, option ? Object.keys(option) : [])
        const payloadOption: ServerChanV3Option = { ...option }
        if (Array.isArray(payloadOption.tags)) {
            payloadOption.tags = payloadOption.tags.join('|')
        }
        const data = {
            text: title,
            desp,
            ...payloadOption,
        }
        return ajax({
            url: this.url,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            data,
        })
    }

}
