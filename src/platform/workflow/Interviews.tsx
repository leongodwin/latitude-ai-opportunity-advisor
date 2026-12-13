import { useRemoteRefresh } from '../../hooks/useWorkspaceReads'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { MessagesSquare } from 'lucide-react'
import { useAuth } from '../../auth/authContext'
import { useRecoverableDraft } from '../../hooks/useRecoverableDraft'
import { apiRequest } from '../../lib/api'
import {
  driverLabels,
  interviewRoles,
  type Interview,
  type InterviewChannel,
  type InterviewRole,
} from '../../../server/lib/interviews'
import type { ProductionOpportunity } from '../types'
import { DraftStatus } from './DraftStatus'
import './interviews.css'

type Listing = {
  canManage: boolean
  interviews: Interview[]
  members: Array<{ id: string; name: string; email: string }>
}
type Props = {
  path: string
  opportunities: ProductionOpportunity[]
  onChanged: () => void
  requestRef?: Ref<{ prepare: (opportunityId: string, question: string) => void }>
}
type Suggestion = { questions: string[]; method: string }
const roleNames: Record<InterviewRole, string> = {
  operations: 'Operations',
  finance: 'Finance',
  technology: 'Technology',
  people: 'People and change',
  compliance: 'Risk and compliance',
}
const post = <T,>(url: string, value: object) =>
  apiRequest<T>(url, { method: 'POST', body: JSON.stringify(value) })

function buildLink(path: string, id: string) {
  const [, organisationId, assessmentId] = path.match(/organisations\/([^/]+)\/assessments\/([^/]+)/) ?? []
  const url = new URL(location.pathname, location.origin)
  url.search = new URLSearchParams({
    view: 'decision',
    organisationId,
    assessmentId,
    interview: id,
  }).toString()
  url.hash = 'interviews'
  return url.href
}

export function Interviews(props: Props) {
  const { session } = useAuth()
  return <InterviewPanel key={session.user.id + props.path} {...props} userId={session.user.id} />
}

function InterviewPanel({ path, opportunities, userId, onChanged, requestRef }: Props & { userId: string }) {
  const base = path + '/interviews'
  const remoteChanges = useRemoteRefresh(path, 'interviews')
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('interview') ?? '')
  const [open, setOpen] = useState(Boolean(selected))
  const [listing, setListing] = useState<Listing | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const draft = useRecoverableDraft('latitude-interview:' + userId + path, {
    opportunityId: '',
    role: 'operations' as InterviewRole,
    assigneeId: '',
    question: '',
  })
  const { value: form, setValue: setForm } = draft
  const active = listing?.interviews.find((item) => item.id === selected)
  const assigned = listing?.interviews.filter((item) => item.status === 'awaiting_reply') ?? []
  const reply = useRef<{ dirty: boolean }>(null)
  const questionField = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDetailsElement>(null)
  const [focusRequest, setFocusRequest] = useState(0)

  useImperativeHandle(requestRef, () => ({
    prepare(opportunityId, question) {
      setOpen(true)
      setFocusRequest(value => value + 1)
      setNotice('')
      if (busy || !listing) {
        setNotice('Please retry once the interview list has loaded and any changes have finished saving.')
        return
      }
      if (!listing.canManage || !opportunities.some(o => o.id === opportunityId && !['archived', 'rejected'].includes(o.status))) {
        setError('You cannot prepare a question for this case.')
        return
      }
      if (reply.current?.dirty) {
        setNotice('Your unsaved reply is still here. Finish or discard it before preparing a new question.')
        return
      }
      setSelected('')
      setError('')
      if (draft.dirty) {
        setNotice('Your current question has been kept. Finish or discard this draft before preparing a new question.')
        return
      }
      setSuggestion(null)
      setForm({ opportunityId, role: 'finance', assigneeId: '', question })
      setNotice('Review the draft and choose a respondent. No question has been assigned or sent.')
    },
  }))

  useEffect(() => {
    if (!focusRequest || !open) return
    const target = questionField.current ?? panel.current?.querySelector('summary')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }, [focusRequest, open])

  useEffect(() => {
    let current = true
    apiRequest<Listing>(base)
      .then((result) => {
        if (!current) return
        setListing(result)
        const linked = new URLSearchParams(location.search).get('interview')
        if (remoteChanges > 0) return
        if (linked) document.getElementById('interviews')?.scrollIntoView({ block: 'start' })
        if (!linked && !result.canManage && result.interviews.length) {
          setSelected(
            result.interviews.find((item) => item.status === 'awaiting_reply')?.id ?? result.interviews[0].id,
          )
          setOpen(true)
        }
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
    return () => {
      current = false
    }
  }, [base, remoteChanges])

  const act = async (operation: () => Promise<void>) => {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await operation()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please retry.')
    } finally {
      setBusy(false)
    }
  }
  const remember = (interview: Interview) => {
    setListing(
      (previous) =>
        previous && {
          ...previous,
          interviews: [interview, ...previous.interviews.filter((item) => item.id !== interview.id)],
        },
    )
    setSelected(interview.id)
  }
  const suggest = (ai: boolean) =>
    act(async () => {
      const result = await post<Suggestion>(base + '/suggest', {
        opportunityId: form.opportunityId,
        role: form.role,
        ai,
      })
      setSuggestion(result)
      if (!form.question && result.questions.length) setForm({ ...form, question: result.questions[0] })
    })
  const assign = () =>
    act(async () => {
      const result = await post<{ interview: Interview }>(base, form)
      remember(result.interview)
      setNotice('Question assigned. Share the prepared message with the stakeholder when ready.')
      draft.discard()
      setSuggestion(null)
    })
  const refresh = () =>
    act(async () => {
      setListing(await apiRequest<Listing>(base))
      setNotice('Interviews refreshed.')
    })
  return (
    <details
      ref={panel}
      id="interviews"
      className="latitude-interviews"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <MessagesSquare size={18} /> Stakeholder interviews
        <small>
          {listing ? assigned.length + ' awaiting a reply' : error ? 'Unable to load' : 'Loading…'}
        </small>
      </summary>
      <fieldset disabled={busy} aria-busy={busy}>
        <div className="interview-actions">
          <button className="secondary-button" onClick={refresh}>
            Refresh replies
          </button>
          {listing?.canManage && (
            <button
              className="primary-button"
              onClick={() => {
                setSelected('')
                setNotice('')
              }}
            >
              New question
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!!listing?.interviews.length && (
          <label>
            Interview
            <select
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value)
                setNotice('')
                setError('')
              }}
            >
              <option value="">{listing.canManage ? 'Prepare a question' : 'Select a conversation'}</option>
              {listing.interviews.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.status === 'answered' ? 'Answered' : 'Awaiting reply'} · {item.assignee} ·{' '}
                  {item.title} · {item.question.slice(0, 64)}
                </option>
              ))}
            </select>
          </label>
        )}
        {selected && listing && !active && (
          <p role="alert">This interview is unavailable or assigned to another account.</p>
        )}
        {listing && !listing.canManage && !listing.interviews.length && !selected && (
          <p>No interview is assigned to you.</p>
        )}
        {listing?.canManage && !selected && (
          <>
            <p>
              Choose a stakeholder and case. Suggested questions focus on unresolved evidence. You can also
              ask your own question.
            </p>
            <DraftStatus {...draft} />
            <div className="interview-fields">
              <label>
                Opportunity
                <select
                  value={form.opportunityId}
                  onChange={(e) => {
                    setForm({ ...form, opportunityId: e.target.value, question: '' })
                    setSuggestion(null)
                  }}
                >
                  <option value="">Choose a case</option>
                  {opportunities
                    .filter((o) => !['rejected', 'archived'].includes(o.status))
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Perspective
                <select
                  value={form.role}
                  onChange={(e) => {
                    setForm({ ...form, role: e.target.value as InterviewRole, question: '' })
                    setSuggestion(null)
                  }}
                >
                  {interviewRoles.map((role) => (
                    <option key={role} value={role}>
                      {roleNames[role]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Respondent
                <select
                  value={form.assigneeId}
                  onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}
                >
                  <option value="">Choose a workspace member</option>
                  {listing.members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name} · {member.email}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="interview-actions">
              <button
                className="secondary-button"
                disabled={!form.opportunityId}
                onClick={() => suggest(false)}
              >
                Find unanswered questions
              </button>
              <button
                className="secondary-button"
                disabled={!form.opportunityId}
                onClick={() => suggest(true)}
              >
                Ask AI for questions
              </button>
            </div>
            <small>
              AI suggestions share the case summary and recent evidence excerpts with your enabled workspace
              provider.
            </small>
            {suggestion && (
              <div className="interview-choices">
                <small>
                  {suggestion.method} ·{' '}
                  {suggestion.questions.length ? 'Choose a question to edit' : 'No more questions identified'}
                </small>
                {suggestion.questions.map((q, i) => (
                  <button className="text-button" key={i} onClick={() => setForm({ ...form, question: q })}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            <label>
              Question
              <textarea
                ref={questionField}
                rows={3}
                maxLength={1000}
                value={form.question}
                onChange={(e) => setForm({ ...form, question: e.target.value })}
              />
            </label>
            <div>
              <button
                className="primary-button"
                disabled={!form.assigneeId || !form.opportunityId || form.question.trim().length < 2 || form.question.length > 1000}
                onClick={assign}
              >
                Assign question
              </button>
            </div>
          </>
        )}
        {listing && active && (
          <Conversation
            key={active.id}
            draftRef={reply}
            {...{ active, path, userId, act }}
            canManage={listing.canManage}
            onUpdate={(item) => {
              remember(item)
              if (item.status === 'answered') {
                setNotice('Reply recorded as open evidence for consultant review.')
                onChanged()
              }
            }}
            onNotice={setNotice}
          />
        )}
      </fieldset>
    </details>
  )
}

function Conversation({
  draftRef,
  active,
  path,
  userId,
  act,
  canManage,
  onUpdate,
  onNotice,
}: {
  draftRef: Ref<{ dirty: boolean }>
  active: Interview
  path: string
  userId: string
  canManage: boolean
  act: (operation: () => Promise<void>) => Promise<void>
  onUpdate: (item: Interview) => void
  onNotice: (message: string) => void
}) {
  const url = path + '/interviews/' + active.id
  const latest = active.history.at(-1)
  const pending = active.status === 'awaiting_reply'
  const self = userId === active.assigneeId
  const draft = useRecoverableDraft(
    'latitude-answer:' + userId + url,
    {
      response: '',
      channel: (self ? 'browser' : 'email') as InterviewChannel,
      next: latest?.followUp ?? '',
    },
    active.version,
  )
  useImperativeHandle(draftRef, () => ({ dirty: draft.dirty }), [draft.dirty])
  const form = draft.value
  const message = [
    'Hello ' + active.assignee + ',',
    'Could you help us assess ' + active.title + '?',
    active.question,
    'Please reply here or sign in to Latitude to answer directly.',
    buildLink(path, active.id),
  ].join('\n\n')
  const copy = () =>
    act(async () => {
      try {
        await navigator.clipboard.writeText(message)
        onNotice('Message copied. No message has been sent.')
      } catch {
        onNotice('Select the prepared text and copy it manually.')
      }
    })
  const send = () =>
    act(async () => {
      const body = pending ? { answer: form.response, channel: form.channel } : { question: form.next }
      const result = await post<{ interview: Interview }>(url + (pending ? '/answer' : '/follow-up'), {
        ...body,
        expectedVersion: active.version,
      })
      draft.discard()
      onUpdate(result.interview)
    })
  return (
    <article>
      <strong>
        {active.title} · {roleNames[active.role]} · {active.assignee}
      </strong>
      {active.history.map((entry) => (
        <section key={entry.validationId}>
          <p>{entry.question}</p>
          <blockquote>{entry.answer}</blockquote>
          <small>
            {entry.contributor} · {new Date(entry.recordedAt).toLocaleString('en-GB')} ·{' '}
            {entry.channel === 'browser' ? 'Direct reply' : 'Recorded from ' + entry.channel}
          </small>
          {entry.drivers.length > 0 && (
            <p>
              Suggested inputs for review ·{' '}
              {entry.drivers
                .map(
                  (d) =>
                    driverLabels[d.key] +
                    ' ' +
                    (d.unit === 'fraction'
                      ? Number((d.value * 100).toFixed(4)) + '%'
                      : d.value.toLocaleString('en-GB') + ' ' + d.unit),
                )
                .join(' · ')}
            </p>
          )}
          {entry.conflicts.length > 0 && (
            <p className="interview-warning">
              Conflicting figures at capture · {entry.conflicts.map((key) => driverLabels[key]).join(', ')}
            </p>
          )}
        </section>
      ))}
      <DraftStatus {...draft} />
      {draft.conflict && (
        <p className="interview-warning">
          Review the updated conversation before reusing your draft. {form.response}
        </p>
      )}
      {pending ? (
        <>
          <p className="interview-question">{active.question}</p>
          {canManage && (
            <details>
              <summary>Prepare an email or Teams message</summary>
              <textarea
                aria-label="Message to share"
                readOnly
                rows={7}
                value={message}
                onFocus={(e) => e.target.select()}
              />
              <button className="secondary-button" onClick={copy}>
                Copy message and sign-in link
              </button>
            </details>
          )}
          {canManage && (
            <label>
              Reply source
              <select
                value={form.channel}
                onChange={(e) => draft.setValue({ ...form, channel: e.target.value as InterviewChannel })}
              >
                {self && <option value="browser">My direct reply</option>}
                <option value="email">Email from respondent</option>
                <option value="teams">Teams reply from respondent</option>
              </select>
            </label>
          )}
          <label>
            {form.channel === 'browser' ? 'Your answer' : 'Paste the original reply'}
            <textarea
              rows={4}
              maxLength={6000}
              value={form.response}
              onChange={(e) => draft.setValue({ ...form, response: e.target.value })}
            />
          </label>
          <small>Answers become attributed evidence for this assessment. Unknowns are welcome.</small>
          <div>
            <button
              className="primary-button"
              disabled={draft.conflict || form.response.trim().length < 2}
              onClick={send}
            >
              Record reply
            </button>
          </div>
        </>
      ) : (
        <>
          {canManage ? (
            <label>
              Suggested follow-up
              <textarea
                rows={2}
                maxLength={1000}
                value={form.next}
                onChange={(e) => draft.setValue({ ...form, next: e.target.value })}
              />
            </label>
          ) : (
            latest?.followUp && <p>{latest.followUp}</p>
          )}
          {(canManage || latest?.followUp) && (
            <div>
              <button
                className="secondary-button"
                disabled={draft.conflict || form.next.trim().length < 2}
                onClick={send}
              >
                {canManage ? 'Assign follow-up' : 'Continue interview'}
              </button>
            </div>
          )}
        </>
      )}
    </article>
  )
}
