// src/pointzero/views/sprint/FilesPage.jsx — Upload documents as its own
// sub-tab of Brief & files (user, 2026-12-09: "Place upload documents in it's
// own tab"), in both project types. Define keeps the brief; this page keeps
// the files.

import PhaseHeader from './PhaseHeader.jsx'
import AttachmentsPanel from './AttachmentsPanel.jsx'
import { SectionLook } from './sectionLook.js'

export default function FilesPage({ s }) {
  return (
    <SectionLook.Provider value="panel">
      <div className="flex min-w-0 flex-col gap-8">
        <PhaseHeader title="Upload documents"
          description="Briefs, notes, figures and research for this project. For each file you choose whether .0 may read it." />
        <AttachmentsPanel s={s} title="Files" />
      </div>
    </SectionLook.Provider>
  )
}
