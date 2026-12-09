// src/pointzero/views/settings/ImageGenerationSettings.jsx — the "Image
// generation" card: which provider makes Copilot's images, its model and
// credentials (kept by the server, never shown again), a connection test,
// and the daily limit with what is left of it today.
//
// PointZero has no Connections page; this card is that connection.

import { useEffect, useId, useState } from 'react'
import { Wand2, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw, Save } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { Section } from '../sprint/parts.jsx'
import { getImageSettings, saveImageSettings, testImageProvider, getImageQuota, listSavedImages } from '../../core/api.js'
import ImageViewer from '../copilot/ImageViewer.jsx'
import { useImageUrl } from '../copilot/useImageUrl.js'
import { resetImageSettings } from '../../core/imageGen.js'
import { showToast } from '../../ui/toastStore.js'


function blankForm(s) {
  return { provider: s.provider, model: s.models?.[s.provider] ?? s.model, accountId: '', apiToken: '', comfyuiUrl: s.comfyuiUrl ?? '', pollinationsToken: '', dailyCap: String(s.dailyCap ?? 20) }
}

export default function ImageGenerationSettings() {
  const [s, setS] = useState(null)
  const [form, setForm] = useState(null)
  const [quota, setQuota] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [report, setReport] = useState(null)
  const [saved, setSaved] = useState([])
  const providerNote = useId()
  const [viewing, setViewing] = useState(null)

  const [loading, setLoading] = useState(false)

  const load = () => {
    getImageQuota().then(setQuota).catch(() => null)
    listSavedImages().then((r) => setSaved(r.images ?? [])).catch(() => null)
    return getImageSettings().then((r) => { setError(null); setS(r); setForm(blankForm(r)) }).catch((e) => setError(`${e?.message ?? e}. Is the PointZero server running?`))
  }
  useEffect(() => { load() }, [])
  const retry = () => { setLoading(true); load().finally(() => setLoading(false)) }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const info = s?.providers?.find((p) => p.id === form?.provider)

  function chooseProvider(id) {
    setReport(null)
    setForm((f) => ({ ...f, provider: id, model: s.models?.[id] ?? s.providers.find((p) => p.id === id)?.defaultModel ?? '' }))
  }

  async function save() {
    setSaving(true); setError(null); setReport(null)
    try {
      const patch = { provider: form.provider, model: form.model.trim(), dailyCap: Number(form.dailyCap) }
      if (form.provider === 'cloudflare') {
        patch.cloudflare = {}
        if (form.accountId.trim()) patch.cloudflare.accountId = form.accountId.trim()
        if (form.apiToken.trim()) patch.cloudflare.apiToken = form.apiToken.trim()
      }
      if (form.provider === 'comfyui') patch.comfyuiUrl = form.comfyuiUrl.trim()
      if (form.provider === 'pollinations' && form.pollinationsToken.trim()) patch.pollinationsToken = form.pollinationsToken.trim()
      const next = await saveImageSettings(patch)
      setS(next); setForm(blankForm(next)); resetImageSettings()
      getImageQuota().then(setQuota).catch(() => null)
      showToast({ severity: 'success', title: 'Image generation saved', body: next.providers.find((p) => p.id === next.provider)?.label, durationMs: 3000 })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setSaving(false) }
  }

  async function removeToken() {
    setSaving(true); setError(null)
    try {
      const next = await saveImageSettings({ cloudflare: { apiToken: '' } })
      setS(next); resetImageSettings()
      showToast({ severity: 'success', title: 'Cloudflare token removed', durationMs: 3000 })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setSaving(false) }
  }

  async function test() {
    setTesting(true); setReport(null)
    try { setReport(await testImageProvider()) } catch (e) { setReport({ ok: false, message: `${e?.message ?? e}` }) } finally { setTesting(false) }
  }

  const unsaved = s && form && (form.provider !== s.provider || form.model.trim() !== (s.models?.[form.provider] ?? s.model))
  return (
    <Section id="settings-images" title="Image generation" icon={Wand2} description="Agent .0 can make images from a prompt you approve (type /image in Agent .0). Choose who makes them. Nothing is generated until you select Generate.">
      <p className="flex items-start gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">
        <ShieldAlert size={16} strokeWidth={1.5} className="mt-px flex-shrink-0 text-primary" aria-hidden="true" />
        <span><span className="font-medium">Privacy: </span>With Cloudflare or Pollinations, the prompt you approve is sent to that service; nothing else from your project is. A prompt that contains a word of a client&apos;s name is not sent. ComfyUI on this computer keeps everything here. Keys are kept by the PointZero server and never reach this page.</span>
      </p>
      {error && <p role="alert" className="flex items-start gap-1.5 rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink"><AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />{error}</p>}
      {error && !s && (
        <Button pzId="settings.images.retry" variant="secondary" size="sm" icon={RefreshCw} loading={loading} disabled={loading} onClick={retry} className="self-start">Try again</Button>
      )}
      {s && form && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save() }} noValidate>
          <div className="flex flex-col gap-1.5">
            <div className="max-w-sm">
              <SelectField pzId="settings.images.provider" label="Provider" value={form.provider} onChange={(e) => chooseProvider(e.target.value)}
                aria-describedby={info?.experimental ? providerNote : undefined}
                options={s.providers.map((p) => ({ value: p.id, label: p.label }))} />
            </div>
            {info?.experimental && <p id={providerNote} className="flex items-start gap-1.5 text-caption font-normal text-ink-soft"><AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-park-accent" aria-hidden="true" />Experimental: Pollinations changes its free access terms without notice, so it may stop working or start needing a token.</p>}
          </div>

          <TextField pzId="settings.images.model" label="Model" value={form.model} onChange={set('model')} list={`pz-image-models-${form.provider}`} spellCheck={false} autoComplete="off"
            hint={form.provider === 'cloudflare' ? 'A Workers AI model ID. FLUX.1 schnell is fast and on the free allowance.' : form.provider === 'comfyui' ? 'The checkpoint file name in ComfyUI\'s models/checkpoints folder; the workflow uses it as {{model}}.' : 'A Pollinations model name, such as flux.'} />
          <datalist id={`pz-image-models-${form.provider}`}>{(info?.models ?? []).map((m) => <option key={m} value={m} />)}</datalist>

          {form.provider === 'cloudflare' && (
            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-1.5 text-body text-ink">
                {s.configured ? <CheckCircle2 size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} className="text-ink" aria-hidden="true" />}
                {s.configured
                  ? `Account ${s.cloudflare.accountId} and an API token are set${s.cloudflare.fromEnv.apiToken || s.cloudflare.fromEnv.accountId ? ' (from the server\'s environment)' : ''}.`
                  : 'Cloudflare needs an account ID and an API token.'}
              </p>
              <TextField pzId="settings.images.cf-account" label="Account ID" value={form.accountId} onChange={set('accountId')} spellCheck={false} autoComplete="off"
                placeholder={s.cloudflare.hasAccountId ? `Saved: ${s.cloudflare.accountId}` : '32 letters and digits'}
                hint="In the Cloudflare dashboard: Workers AI, then Use REST API. Leave empty to keep the saved one." />
              <TextField pzId="settings.images.cf-token" label="API token" type="password" value={form.apiToken} onChange={set('apiToken')} spellCheck={false} autoComplete="off"
                placeholder={s.cloudflare.hasToken ? 'Saved; type to replace' : ''}
                hint="A token with the Workers AI permission (Read and Edit). It is kept by the PointZero server and never shown again." />
              {s.cloudflare.hasToken && !s.cloudflare.fromEnv.apiToken && (
                <Button pzId="settings.images.cf-remove" variant="tertiary" size="sm" onClick={removeToken} disabled={saving} className="self-start">Remove token</Button>
              )}
            </div>
          )}
          {form.provider === 'comfyui' && (
            <TextField pzId="settings.images.comfy-url" label="ComfyUI address" value={form.comfyuiUrl} onChange={set('comfyuiUrl')} spellCheck={false} autoComplete="off"
              hint={`Where ComfyUI runs, usually http://127.0.0.1:8188. The workflow it runs is in images-comfyui-workflow.json in PointZero's folder; edit it to change the graph.${s.comfyuiFromEnv ? ' Set by COMFYUI_URL until you save one here.' : ''}`} />
          )}
          {form.provider === 'pollinations' && (
            <TextField pzId="settings.images.pollinations-token" label="Pollinations token (optional)" type="password" value={form.pollinationsToken} onChange={set('pollinationsToken')} spellCheck={false} autoComplete="off"
              placeholder={s.pollinations?.hasToken ? 'Saved; type to replace' : ''} hint="Only if Pollinations asks for one. Kept by the PointZero server." />
          )}

          <TextField pzId="settings.images.daily-cap" label="Images a day, at most" type="number" min="1" max="200" value={form.dailyCap} onChange={set('dailyCap')} className="w-32"
            hint="PointZero's own limit, counted per UTC day, so a free allowance is not used up by accident." />
          {quota && <p className="text-body text-ink" role="status" data-pz-id="settings.images.remaining">{quota.remaining} of {quota.cap} images left today. Resets at 00:00 UTC.</p>}

          <div className="flex flex-wrap items-center gap-2">
            <Button pzId="settings.images.save" type="submit" variant="secondary" size="sm" icon={Save} loading={saving}>Save</Button>
            <Button pzId="settings.images.test" variant="tertiary" size="sm" icon={RefreshCw} loading={testing} disabled={unsaved} title={unsaved ? 'Save first; the test uses the saved settings.' : undefined} onClick={test}>Test connection</Button>
          </div>
        </form>
      )}
      {report && (
        <p className="flex items-start gap-2 rounded-md border border-line p-3 text-body text-ink" role="status">
          {report.ok ? <CheckCircle2 size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-build" aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />}
          <span>{report.ok ? 'Working. ' : 'Not working. '}{report.message}</span>
        </p>
      )}
      {saved.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-ink">Saved images</h3>
          <p className="text-caption font-normal text-ink-soft">AI-generated images you saved to Media, newest first. None of them is in a project.</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {saved.slice(0, 24).map((img, i) => <SavedThumb key={img.id} image={img} index={i} total={Math.min(saved.length, 24)} onOpen={() => setViewing(i)} />)}
          </div>
        </div>
      )}
      {viewing != null && (
        <ImageViewer images={saved.slice(0, 24)} index={viewing} onClose={() => setViewing(null)}
          onSaved={(meta) => setSaved((list) => list.map((x) => (x.id === meta.id ? meta : x)))} />
      )}
    </Section>
  )
}

function SavedThumb({ image, index, total, onOpen }) {
  const { url } = useImageUrl(image.id)
  return (
    <button type="button" data-pz-id="settings.images.saved" data-pz-entity-id={image.id} onClick={onOpen}
      aria-label={`Open saved image ${index + 1} of ${total}${image.alt ? `: ${image.alt}` : ''}`}
      className="aspect-square overflow-hidden rounded-sm border border-line bg-subtle hover:border-primary">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null}
    </button>
  )
}
