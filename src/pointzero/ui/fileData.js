// src/pointzero/ui/fileData.js — reading a chosen file for upload, and sizes
// in words. Shared by the Files panel and the start screen's Upload files.

export const mb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** A file as base64, without its data: prefix, as the attachments API takes it. */
export const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
  r.onerror = () => reject(r.error ?? new Error('The file could not be read from your disk.'))
  r.readAsDataURL(file)
})
