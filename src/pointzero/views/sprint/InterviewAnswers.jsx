// src/pointzero/views/sprint/InterviewAnswers.jsx — a response box under each
// follow-up question, for writing down what the person says during a live
// interview (user, 2026-12-02). Two columns on a wide screen; saved as you
// type. Answers whose question was changed or removed are kept and listed.
// It sits inside Problem definition's "Target user questionnaire" card (user, 2026-12-02).

import { StepNumber } from '../../design/components/StepNumber.jsx'
import { MessageSquare, Trash2 } from 'lucide-react'
import { TextArea } from '../../design/components/Field.jsx'
import Button from '../../design/components/Button.jsx'
import { SubBlock } from './parts.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { originOf } from '../../core/provenance.js'
import DictateButton from '../../ui/DictateButton.jsx'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { interviewView, answerList, setAnswer, splitTopic, removeQuestion } from '../../core/interviewAnswers.js'

export default function InterviewAnswers({ s, actions = null }) {
  const { item } = s
  const v = interviewView(item)
  if (!v.rows.length) return null
  const origin = originOf(item, 'followUpQuestions')
  const write = (question, answer) => s.editField('interviewAnswers', setAnswer(answerList(s.latest.current), question, answer))
  const remove = (n) => {
    const before = s.latest.current.followUpQuestions ?? ''
    s.editField('followUpQuestions', removeQuestion(before, n))
    showToast({
      severity: 'info', title: `Question ${n} removed`, durationMs: 8_000,
      body: v.rows.find((x) => x.n === n)?.answer?.trim() ? 'Its answer is kept below, under the questions that changed.' : undefined,
      actions: [{ label: 'Undo', onClick: (id) => { s.editField('followUpQuestions', before); dismissToast(id) } }],
    })
  }

  return (
    <SubBlock
      title="Answers"
      icon={MessageSquare}   // the same icon as Simulated (user, 2026-12-03)
      description="Ask these questions in a live interview and write what the person says under each one. Saved as you type. Their words are evidence; keep them as close to what was said as you can. One answer is enough to unlock the analysis, which reads them all."
      actions={<>{actions}<span className="font-data text-caption font-normal text-ink-soft" data-pz-id="define.answers.count">{v.answered} of {v.rows.length} answered</span></>}
    >
      <ol className="grid gap-5 pg-md:grid-cols-2 pg-2xl:grid-cols-3" aria-label="Questions and answers">
        {v.rows.map((r) => (
          <li key={r.n} data-pz-id="define.answers.question" data-pz-entity-id={String(r.n)} className="flex flex-col gap-3 rounded-md border border-line bg-page p-4 transition-[border-color,box-shadow] duration-200 ease-out-soft hover:border-primary-soft hover:shadow-raised focus-within:border-primary-soft">
            {/* The card lifts on hover and keeps a teal edge while you type in it (user, 2026-12-03). */}
            {/* The number and topic on one line ("01 Who:"), the question under it in
                semibold; no capitals (user, 2026-12-03). */}
            {(() => {
              const { topic, question } = splitTopic(r.text)
              return (
                <div className="flex flex-col gap-1">
                  <div className="flex items-start gap-2">
                    <p className="flex flex-1 items-baseline gap-2 text-body font-normal text-ink">
                      <StepNumber n={r.n} />
                      {topic && <span>{topic}:</span>}
                    </p>
                    {/* The AI pill when the AI wrote the questions (user, 2026-12-04). */}
                    <OriginChip origin={origin} />
                    {/* Remove this question (user, 2026-12-03); Undo puts it back. */}
                    <Button pzId="define.answers.remove" data-pz-entity-id={String(r.n)} variant="tertiary" size="icon" icon={Trash2}
                      aria-label={`Remove question ${r.n}`} title="Remove this question" className="-mr-2 -mt-1.5" onClick={() => remove(r.n)} />
                  </div>
                  <p className="text-body font-semibold text-heading">{question}</p>
                </div>
              )
            })()}
            <TextArea pzId="define.answers.answer" data-pz-entity-id={String(r.n)} label="Their answer" aria-label={`Answer to question ${r.n}: ${r.text}`}
              rows={4} className="resize-y" value={r.answer} placeholder="What they said, in their words."
              onChange={(e) => write(r.text, e.target.value)}
              // Speak the answer during the interview (user, 2026-12-02); added after what is already there.
              action={<DictateButton pzId="define.answers.dictate" entityId={String(r.n)} name={`Dictate the answer to question ${r.n}`}
                onText={(t) => {
                  const now = interviewView(s.latest.current).rows.find((x) => x.text === r.text)?.answer ?? ''
                  write(r.text, now.trim() ? `${now.trimEnd()} ${t}` : t)
                }} />} />
          </li>
        ))}
      </ol>
      {v.orphans.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-4" data-pz-id="define.answers.orphans">
          <h3 className="text-body font-semibold text-ink">Answers to questions that changed ({v.orphans.length})</h3>
          <p className="text-caption font-normal text-ink-soft">Their question was edited or removed above. They are kept so nothing said is lost.</p>
          <ul className="flex flex-col gap-3">
            {v.orphans.map((a) => (
              <li key={a.question} className="flex flex-col gap-1 rounded-md border border-line px-4 py-3 bg-page">
                <span className="text-caption font-normal text-ink-soft">{a.question}</span>
                <span className="whitespace-pre-wrap text-body text-ink">{a.answer}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SubBlock>
  )
}
