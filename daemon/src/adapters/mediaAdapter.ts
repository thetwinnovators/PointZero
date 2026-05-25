import type { MediaService, GenerateImageParams, GenerateVideoParams } from '../media/mediaService.js'

export function createMediaAdapter(mediaSvc: MediaService) {
  return {
    async generateImage(params: {
      prompt: string
      provider?: 'higgsfield' | 'falai'
      model?: string
      width?: number
      height?: number
    }) {
      // Default provider: prefer falai (t2i capable), fallback to higgsfield
      const provider = params.provider ?? 'falai'
      const model = params.model ?? (provider === 'falai' ? 'fal-ai/flux/schnell' : 'hi3d-v2')
      const job = await mediaSvc.generateImage({
        provider,
        model,
        prompt: params.prompt,
        width: params.width,
        height: params.height,
      } as GenerateImageParams)
      return { jobId: job.id, status: job.status, resultUrl: job.resultUrl ?? null }
    },

    async generateVideo(params: {
      prompt: string
      provider?: 'higgsfield' | 'falai'
      model?: string
      mode?: 'text-to-video' | 'image-to-video'
      sourceImageUrl?: string
    }) {
      const provider = params.provider ?? 'higgsfield'
      const model = params.model ?? (provider === 'higgsfield' ? 'hi3d-v2' : 'fal-ai/wan-i2v/turbo')
      const job = await mediaSvc.generateVideo({
        provider,
        model,
        prompt: params.prompt,
        mode: params.mode ?? 'text-to-video',
        sourceImageUrl: params.sourceImageUrl ?? null,
      } as GenerateVideoParams)
      return { jobId: job.id, status: job.status, resultUrl: job.resultUrl ?? null }
    },
  }
}
