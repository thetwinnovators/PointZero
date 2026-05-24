// src/lib/generationHistory.js
const STORAGE_KEY = 'flowagent.generation.jobs'
const MAX_JOBS = 50

export function createJob(partial = {}) {
  const now = Date.now()
  return {
    id:             crypto.randomUUID(),
    providerJobId:  null,
    type:           'image',
    mode:           'text-to-image',
    provider:       'huggingface',
    model:          '',
    prompt:         '',
    sourceImageUrl: null,
    status:         'queued',
    createdAt:      now,
    updatedAt:      now,
    resultUrl:      null,
    thumbnailUrl:   null,
    error:          null,
    ...partial,
  }
}

export function loadJobs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function _persist(jobs) {
  const trimmed = jobs.slice(-MAX_JOBS)
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed)) } catch { /* quota */ }
  return trimmed
}

export function saveJob(job) {
  const jobs = loadJobs()
  const idx = jobs.findIndex(j => j.id === job.id)
  if (idx >= 0) jobs[idx] = job
  else jobs.push(job)
  _persist(jobs)
}

export function updateJob(id, patch) {
  const jobs = loadJobs()
  const idx = jobs.findIndex(j => j.id === id)
  if (idx < 0) return null
  const updated = { ...jobs[idx], ...patch, updatedAt: Date.now() }
  jobs[idx] = updated
  _persist(jobs)
  return updated
}

export function getJob(id) {
  return loadJobs().find(j => j.id === id) ?? null
}

export function getLastDoneJob(type) {
  const jobs = loadJobs()
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (jobs[i].type === type && jobs[i].status === 'done') return jobs[i]
  }
  return null
}

export function getActiveJob(type) {
  return loadJobs().find(
    j => j.type === type && (j.status === 'queued' || j.status === 'generating')
  ) ?? null
}

// Returns a 64×64 base64 JPEG thumbnail from an image blob URL.
// Must be called in a browser context (uses HTMLImageElement + Canvas).
export function makeThumbnailFromImage(imageUrl) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(img, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = imageUrl
  })
}

// Returns a 64×64 base64 JPEG thumbnail from the first frame of a video URL.
export function makeThumbnailFromVideo(videoUrl) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.onseeked = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(video, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    video.onerror = () => resolve(null)
    video.onloadedmetadata = () => { video.currentTime = 0.1 }
    video.src = videoUrl
  })
}
