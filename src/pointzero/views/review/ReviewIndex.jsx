// src/pointzero/views/review/ReviewIndex.jsx — /review. Everything waiting
// now lives in the one Review modal (ReviewRepository.jsx; user, 2026-12-04),
// so this route opens it over the home page. Kept for old links and toasts.

import { useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { openReview } from './reviewHubStore.js'

export default function ReviewIndex() {
  useEffect(() => { openReview() }, [])
  return <Navigate to="/" replace />
}
