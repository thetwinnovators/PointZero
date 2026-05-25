// Receives the raw localStorage string, parses it off the main thread,
// and posts the result back. The main thread can render the empty shell
// immediately while this runs.
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ ok: true, data: JSON.parse(data) })
  } catch {
    self.postMessage({ ok: false })
  }
}
