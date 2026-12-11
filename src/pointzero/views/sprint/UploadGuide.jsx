// src/pointzero/views/sprint/UploadGuide.jsx — "What to upload" (user,
// 2026-12-03: "include what the document should consist of; perhaps show the
// document types in a modal"). A button in Upload documents' title bar opens a
// dialog listing the kinds of document that help, and what each should hold.

import { useState } from 'react'
import { HelpCircle, X, MessageSquare, ListChecks, LifeBuoy, BarChart3, Swords, NotebookPen } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'

const KINDS = [
  { icon: MessageSquare, name: 'Interview notes or transcripts', holds: 'What people who have the problem said, in their own words, with the date of each interview.' },
  { icon: ListChecks, name: 'Survey results', holds: 'The questions asked and every answer, as a CSV file or a table.' },
  { icon: LifeBuoy, name: 'Support tickets and complaints', holds: 'The problem as customers describe it when they ask for help or complain.' },
  { icon: BarChart3, name: 'Usage, sales or cost figures', holds: 'Numbers that show how often the problem happens or what it costs, as CSV.' },
  { icon: Swords, name: 'Competitor research', holds: 'What others offer, their prices, and what their customers say about them.' },
  { icon: NotebookPen, name: 'Your own notes', holds: 'Earlier research, a brief or a business plan that explains the problem.' },
]

export default function UploadGuide({ maxSize = '20 MB' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button pzId="define.files.guide" variant="tertiary" size="sm" icon={HelpCircle} onClick={() => setOpen(true)}>What to upload</Button>
      <Dialog open={open} onClose={() => setOpen(false)} pzId="define.files.guide-dialog" width="max-w-2xl"
        title="What to upload"
        description="Documents that show the problem through the eyes of the people who have it make the analysis sharper."
        close={<Button pzId="define.files.guide-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => setOpen(false)} />}>
        <ul className="flex flex-col gap-4">
          {KINDS.map(({ icon: Icon, name, holds }) => (
            <li key={name} className="flex items-start gap-3">
              <Icon size={20} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-primary" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                <p className="text-body font-semibold text-heading">{name}</p>
                <p className="text-body text-ink">{holds}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1 border-t border-line pt-4">
          <p className="text-body font-semibold text-heading">Good to know</p>
          <ul className="list-disc space-y-1 pl-5 text-body text-ink">
            <li>A date in the document tells the analysis how fresh the evidence is.</li>
            <li>Take out names and personal details you do not need.</li>
            <li>PDF, DOCX, PPTX, TXT, Markdown and CSV can be read, up to {maxSize} each. Other files are stored only.</li>
          </ul>
        </div>
      </Dialog>
    </>
  )
}
