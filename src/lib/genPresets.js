/**
 * 外接生成 API 服务商预设。
 * 这里只放 UI 需要展示/回填的静态信息；具体协议差异见 imagegen.js。
 */

export const DEFAULT_PROVIDER = 'openai'

export const GEN_PRESETS = [
  {
    id: 'openai',
    name: 'OpenAI',
    note: '官方 Images API。gpt-image-1 默认返回 base64；dall-e-3 只支持 1024x1024 / 1792x1024 / 1024x1792。',
    image: {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-image-1',
      sizeField: 'size',
      responseFormat: 'b64_json',
    },
    docs: 'https://platform.openai.com/docs/api-reference/images',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    note: '图片用 image_size 而不是 size，返回 url；视频走 /video/submit + /video/status 异步轮询。',
    image: {
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Kwai-Kolors/Kolors',
      sizeField: 'image_size',
      responseFormat: 'url',
    },
    video: {
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Wan-AI/Wan2.1-T2V-14B-720P',
    },
    docs: 'https://docs.siliconflow.cn/cn/api-reference/images/images-generations',
  },
  {
    id: 'zhipu',
    name: '智谱 AI',
    note: '图片 CogView 同步返回 url；视频 CogVideoX 是异步任务，提交后用 /async-result/{id} 查询。',
    image: {
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'cogview-3-flash',
      sizeField: 'size',
      responseFormat: 'url',
    },
    video: {
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'cogvideox-3',
    },
    docs: 'https://docs.bigmodel.cn/cn/guide/models/video-generation/cogvideox-3',
  },
  {
    id: 'modelscope',
    name: '魔搭 ModelScope',
    note: '免费额度友好。图片和视频都带 X-ModelScope-Async-Mode: true，任务结果需要再查 /tasks/{task_id}。',
    image: {
      baseUrl: 'https://api-inference.modelscope.cn/v1',
      model: 'Qwen/Qwen-Image',
      sizeField: 'size',
      responseFormat: 'url',
    },
    video: {
      baseUrl: 'https://api-inference.modelscope.cn/v1',
      model: 'Wan-AI/Wan2.1-T2V-14B',
    },
    docs: 'https://modelscope.cn/docs/model-service/API-Inference/intro',
  },
  {
    id: 'custom',
    name: '自定义 / 兼容网关',
    note: '自填 baseUrl 与模型名，按 OpenAI 兼容格式请求。视频会先试 /video/submit，再试 /videos/generations。',
    image: {
      baseUrl: '',
      model: '',
      sizeField: 'size',
      responseFormat: 'url',
    },
    video: {
      baseUrl: '',
      model: '',
    },
    docs: '',
  },
]

export function getPreset(id) {
  return GEN_PRESETS.find((preset) => preset.id === id) || GEN_PRESETS[0]
}
