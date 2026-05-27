import type { MediaService, GenerateImageParams, GenerateVideoParams } from '../media/mediaService.js'

export function createMediaAdapter(mediaSvc: MediaService) {
  return {
    async generateImage(params: {
      prompt: string
      model?: string
      width?: number
      height?: number
    }) {
      const model = params.model ?? 'higgsfield-ai/soul/standard'
      const job = await mediaSvc.generateImage({
        provider: 'higgsfield',
        model,
        prompt: params.prompt,
        width: params.width,
        height: params.height,
      } as GenerateImageParams)
      return { jobId: job.id, status: job.status, resultUrl: job.resultUrl ?? null }
    },

    async generateVideo(params: {
      prompt: string
      model?: string
      mode?: 'text-to-video' | 'image-to-video'
      sourceImageUrl?: string
    }) {
      const model = params.model ?? 'higgsfield-ai/dop/lite'
      const job = await mediaSvc.generateVideo({
        provider: 'higgsfield',
        model,
        prompt: params.prompt,
        mode: params.mode ?? 'image-to-video',
        sourceImageUrl: params.sourceImageUrl ?? null,
      } as GenerateVideoParams)
      return { jobId: job.id, status: job.status, resultUrl: job.resultUrl ?? null }
    },
  }
}
