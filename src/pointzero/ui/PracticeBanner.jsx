// src/pointzero/ui/PracticeBanner.jsx — the note at the top of a practice
// project, idea or client (core/practice.js, core/practiceClient.js).

import { GraduationCap } from 'lucide-react'

export default function PracticeBanner({ client = false }) {
  return (
    <div role="note" className="border-b border-line bg-subtle">
      <p className="mx-auto flex max-w-[1280px] items-center gap-2 px-6 py-2 text-body text-ink">
        <GraduationCap size={16} strokeWidth={1.5} aria-hidden="true" />
        {client ? 'Practice project with sample data about a made-up client.' : 'Practice project with sample data.'}
        {' '}Try anything here, with or without Agent .0; it is not real work, and you can delete it from Projects.
      </p>
    </div>
  )
}
