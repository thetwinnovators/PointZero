// The image viewer (generate_image): a large preview over the set, marked
// AI-generated with what made it; arrow keys move through the set; alt text
// can be suggested (marked AI-written); Save to Media keeps the image and
// never puts it into a project.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({
  saveImageToMedia: vi.fn(),
  imageBlob: vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) })),
}))
vi.mock('../../core/api.js', () => api)
vi.mock('../copilot/useImageUrl.js', () => ({
  useImageUrl: (id) => ({ url: id ? `blob:${id}` : null, error: null }),
  imageUrl: async (id) => `blob:${id}`,
}))
const alt = vi.hoisted(() => ({ canSuggestAlt: vi.fn(() => true), suggestAltText: vi.fn(async () => 'A lit corner shop at night.') }))
vi.mock('../../core/imageAlt.js', () => alt)

import ImageViewer from '../copilot/ImageViewer.jsx'

const img = (n, extra = {}) => ({
  id: `img_${n}`, aiGenerated: true, prompt: `a small corner shop at night ${n}`, provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell',
  seed: 100 + n, createdAt: '2026-12-02T10:00:00Z', width: 1024, height: 1024, mimeType: 'image/jpeg', saved: false, alt: '', altBy: null, ...extra,
})

beforeEach(() => { vi.clearAllMocks() })

describe('image viewer', () => {
  it('shows the image marked AI-generated with its prompt, provider, model and seed, and moves with the arrow keys', () => {
    render(<ImageViewer images={[img(1), img(2), img(3)]} index={0} onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: 'AI-generated images' })).toBeTruthy()
    expect(screen.getByText('AI-generated')).toBeTruthy()
    expect(screen.getByText('a small corner shop at night 1')).toBeTruthy()
    expect(screen.getByText(/Cloudflare Workers AI, @cf\/black-forest-labs\/flux-1-schnell/)).toBeTruthy()
    expect(screen.getByText('101')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Image 1 of 3' }), { key: 'ArrowRight' })
    expect(screen.getByText('a small corner shop at night 2')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Image 2 of 3' }))
    fireEvent.keyDown(document.activeElement, { key: 'End' })
    expect(screen.getByText('a small corner shop at night 3')).toBeTruthy()
    fireEvent.keyDown(document.activeElement, { key: 'Home' })
    expect(screen.getByText('a small corner shop at night 1')).toBeTruthy()
  })

  it('suggests alt text as AI-written and saves it to Media, marked as accepted from the AI', async () => {
    const onSaved = vi.fn()
    api.saveImageToMedia.mockResolvedValue(img(1, { saved: true, alt: 'A lit corner shop at night.', altBy: 'ai' }))
    render(<ImageViewer images={[img(1)]} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.click(screen.getByRole('button', { name: 'Suggest alt text' }))
    await waitFor(() => expect(screen.getByLabelText('Alt text').value).toBe('A lit corner shop at night.'))
    expect(screen.getByText(/AI-written/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Save to Media/ })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Save to Media' }))
    await waitFor(() => expect(api.saveImageToMedia).toHaveBeenCalledWith('img_1', { alt: 'A lit corner shop at night.', altBy: 'ai' }))
    expect(onSaved).toHaveBeenCalled()
    expect(await screen.findByText(/It is not in any project/)).toBeTruthy()
  })

  it('counts edited alt text as the person’s, and Regenerate and Edit prompt hand back to Agent .0', async () => {
    api.saveImageToMedia.mockResolvedValue(img(1, { saved: true }))
    const onRegenerate = vi.fn(), onEditPrompt = vi.fn()
    render(<ImageViewer images={[img(1)]} onClose={() => {}} onRegenerate={onRegenerate} onEditPrompt={onEditPrompt} />)
    fireEvent.change(screen.getByLabelText('Alt text'), { target: { value: 'My shop.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save to Media' }))
    await waitFor(() => expect(api.saveImageToMedia).toHaveBeenCalledWith('img_1', { alt: 'My shop.', altBy: 'person' }))
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    expect(onRegenerate).toHaveBeenCalledWith(expect.objectContaining({ id: 'img_1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit prompt' }))
    expect(onEditPrompt).toHaveBeenCalled()
  })

  it('has no Regenerate or Edit prompt where they are not offered (Settings), and no suggestion without a vision model', () => {
    alt.canSuggestAlt.mockReturnValue(false)
    render(<ImageViewer images={[img(1)]} onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suggest alt text' })).toBeNull()
    expect(screen.getByText(/Choose a Model for screenshots/)).toBeTruthy()
  })
})
