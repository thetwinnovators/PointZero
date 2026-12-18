// src/pointzero/views/settings/CompanySettings.jsx — Settings → Your company
// (user, 2026-12-07). Who a client proposal is from: the name, logo, accent
// colour, website, one-line positioning and the person who signs. Every
// proposal draft takes these up when it is opened, so the deck always carries
// your branding. Stored by the PointZero server on this computer.

import { useEffect, useId, useState } from 'react'
import { Building2, Upload, Trash2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Section } from '../sprint/parts.jsx'
import { getProposalSettings, saveProposalSettings } from '../../core/api.js'
import { showToast } from '../../ui/toastStore.js'

const LOGO_MAX = 300_000
/** The app's title teal, as the colour picker's starting point (it needs a #rrggbb value). */
function titleTeal() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--color-title').trim()
  return /^#[0-9a-f]{6}$/i.test(v) ? v : undefined
}
const TYPES = ['image/png', 'image/jpeg', 'image/webp']

export default function CompanySettings() {
  const [c, setC] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fileId = useId()
  const colourId = useId()

  useEffect(() => {
    let live = true
    getProposalSettings().then((s) => { if (live) setC(s.company) }).catch((e) => { if (live) { setError(`${e?.message ?? e}`); setC({}) } })
    return () => { live = false }
  }, [])

  const set = (k) => (e) => setC((x) => ({ ...x, [k]: e.target.value }))
  function pickLogo(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!TYPES.includes(f.type)) { setError('The logo must be a PNG, JPEG or WebP image.'); return }
    if (f.size > LOGO_MAX) { setError('The logo must be under 300 KB.'); return }
    const r = new FileReader()
    r.onload = () => { setError(null); setC((x) => ({ ...x, logo: String(r.result) })) }
    r.readAsDataURL(f)
  }
  async function save() {
    setBusy(true); setError(null)
    try {
      const s = await saveProposalSettings({ company: c })
      setC(s.company)
      showToast({ severity: 'success', title: 'Company details saved', body: 'Proposal drafts use them the next time they are opened.' })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setBusy(false) }
  }

  return (
    <Section id="settings-company" title="Your company" icon={Building2} description="Who your client proposals are from. The name, logo and accent colour brand the cover, every footer and the signature block. Kept on this computer.">
      {!c ? <p role="status" className="text-body text-ink">Loading…</p> : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 pg-md:grid-cols-2">
            <TextField pzId="settings.company.name" label="Company name" value={c.name ?? ''} onChange={set('name')} />
            <TextField pzId="settings.company.website" label="Website" placeholder="example.com" value={c.website ?? ''} onChange={set('website')} />
            <TextField pzId="settings.company.positioning" label="One-line positioning" hint="On the cover and in the executive summary." value={c.positioning ?? ''} onChange={set('positioning')} />
            <TextField pzId="settings.company.contact" label="Who signs (name and role)" value={c.contact ?? ''} onChange={set('contact')} />
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-3">
              <label htmlFor={colourId} className="text-body font-semibold text-heading">Accent colour</label>
              <input id={colourId} type="color" data-pz-id="settings.company.accent" value={c.accent || titleTeal()} onChange={set('accent')}
                className="h-9 w-14 cursor-pointer rounded-xs border border-line-field bg-page" />
              {c.accent ? <span className="text-caption text-ink-soft">{c.accent}</span> : <span className="text-caption text-ink-soft">None set: PointZero teal</span>}
            </div>
            <div className="flex items-center gap-3">
              {c.logo ? <img src={c.logo} alt="Your logo" className="h-10 w-auto max-w-[160px] object-contain" /> : <span className="text-caption text-ink-soft">No logo</span>}
              <input id={fileId} type="file" accept={TYPES.join(',')} data-pz-id="settings.company.logo.file" className="sr-only" onChange={pickLogo} />
              <Button pzId="settings.company.logo" variant="secondary" size="sm" icon={Upload} onClick={() => document.getElementById(fileId)?.click()}>{c.logo ? 'Change logo' : 'Add logo'}</Button>
              {c.logo && <Button pzId="settings.company.logo.remove" variant="tertiary" size="sm" icon={Trash2} onClick={() => setC((x) => ({ ...x, logo: '' }))}>Remove</Button>}
            </div>
          </div>
          {error && <p role="alert" className="text-body text-drop-accent">{error}</p>}
          <Button pzId="settings.company.save" variant="primary" loading={busy} onClick={save} className="self-start">Save company details</Button>
        </div>
      )}
    </Section>
  )
}
