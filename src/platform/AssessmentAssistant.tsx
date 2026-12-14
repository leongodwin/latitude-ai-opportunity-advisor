import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, Check, ChevronRight, MessageCircle, Sparkles, X } from 'lucide-react'
import { starters, type AssistantHistory, type AssistantTurn, type MessageMode } from '../../server/lib/assistant'
import { apiRequest } from '../lib/api'
import type { ViewId } from '../types'
import './assessment-assistant.css'

interface Props {
  name: string
  scope: string
  userId: string
  target?: string | null
  onNavigate: (view: ViewId, caseId?: string) => void
}
const ideas = [
  ['Interview me', starters.interview], ['Find gaps', starters.gaps],
  ['Challenge savings', starters.challenge], ['Rank top three', starters.rank],
  ['Prepare decision pack', starters.brief],
]
const failure = (e: unknown) => e instanceof Error ? e.message : 'Please try again.'

function ProposalCard({ turn, busy, resolve, edit }: {
  turn: AssistantTurn
  busy: boolean
  resolve: (action: 'apply' | 'dismiss', selection: number[]) => void
  edit: () => void
}) {
  const proposal = turn.reply.proposal
  const [selection, setSelection] = useState<number[]>(() => proposal?.kind === 'capture' ? proposal.items.map((_, i) => i) : [])
  if (!proposal) return null
  const finance = proposal.kind === 'finance'
  const multiple = !finance && proposal.items.length > 1
  const review = finance ? <>
    {proposal.changes.map(change => <div className="aa-change" key={change.label}>
      <strong>{change.label}</strong>
      <div>{change.before} → <b>{change.after}</b></div>
      {change.quote && <q>{change.quote}</q>}
    </div>)}
    {proposal.warnings.map(w => <p key={w} className="aa-warning">{w}</p>)}
  </> : proposal.items.map((item, i) => <section className="aa-change" key={i}>
    <label>{multiple && !turn.outcome && <input type="checkbox" checked={selection.includes(i)}
      onChange={e => setSelection(e.target.checked ? [...selection, i] : selection.filter(n => n !== i))} />}
      <strong>{item.title}</strong></label>
    <div>{item.detail}</div>
    <details><summary>Original passage</summary><q>{item.quote}</q></details>
  </section>)
  if (turn.outcome) return <details><summary>Original proposal</summary>{review}</details>
  return <>
    {review}
    {proposal.canApply && <p className="aa-note">Applying shares your message as unverified evidence with the assessment team.</p>}
    <div className="aa-links">
      {proposal.canApply && <button type="button" className="aa-primary" disabled={busy || (!finance && !selection.length)}
        onClick={() => resolve('apply', selection)}><Check size={15} />{finance ? 'Apply model changes' : multiple ? 'Apply ' + selection.length + ' selected' : 'Apply suggestion'}</button>}
      <button type="button" disabled={busy} onClick={edit}>Revise</button>
      {proposal.canApply && <button type="button" disabled={busy} onClick={() => resolve('dismiss', [])}>Dismiss</button>}
    </div>
  </>
}

interface Draft { text: string; mode: MessageMode; caseId: string }
function recover(key: string, target?: string | null): Draft {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (saved && typeof saved.text === 'string' && typeof saved.caseId === 'string'
      && ['auto','capture','finance'].includes(saved.mode)) return saved
  } catch { /* Storage may be disabled. Keep the draft in memory. */ }
  return { text: '', mode: 'auto', caseId: target ?? '' }
}

export default function AssessmentAssistant({ name, scope, userId, target, onNavigate }: Props) {
  const path = scope + '/assistant'
  const storageKey = 'latitude-assistant:' + userId + scope
  const [draft, setDraft] = useState(() => recover(storageKey, target))
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<AssistantHistory>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [ai, setAI] = useState(false)
  const [reload, setReload] = useState(0)
  const launcher = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const retry = useRef<{ payload: string; id: string } | undefined>(undefined)
  const { text, mode, caseId } = draft
  const turns = data?.turns ?? []
  const last = turns.at(-1)
  const enabled = !!data && !busy
  const update = (change: Partial<Draft>) => setDraft(d => ({ ...d, ...change }))

  useEffect(() => {
    try {
      if (draft.text) sessionStorage.setItem(storageKey, JSON.stringify(draft))
      else sessionStorage.removeItem(storageKey)
    } catch { /* The editor still works without session storage. */ }
  }, [storageKey, draft])

  useEffect(() => {
    if (!open) return
    let active = true
    const refresh = () => {
      void apiRequest<AssistantHistory>(path).then(result => {
        if (!active) return
        setData(result)
        if (!result.aiAvailable) setAI(false)
        setDraft(d => {
          const id = d.text || !target ? d.caseId : target
          const lastTurn = result.turns.at(-1)
          const next = lastTurn?.outcome?.nextQuestion?.includes('?') ? lastTurn.outcome.caseIds[0] : undefined
          const resumeInterview = !d.text && !id && d.mode === 'auto' && (lastTurn?.reply.intent === 'interview' || !!next)
          const choice = id || (resumeInterview ? next || lastTurn?.caseId : '')
          return result.cases.some(c => c.id === choice) ? { ...d, caseId: choice!, mode: resumeInterview ? 'capture' : d.mode }
            : { ...d, caseId: '', mode: id ? 'auto' : resumeInterview ? 'capture' : d.mode }
        })
      }).catch(e => { if (active) setError(failure(e)) })
    }
    refresh()
    const handle = (event: Event) => {
      const url = (event as CustomEvent<string>).detail
      if (url?.startsWith(scope + '/') && (!url.includes('/assistant') || (event.type === 'latitude:external-save' && url.endsWith('/resolve')))) refresh()
    }
    window.addEventListener('latitude:record-saved', handle)
    window.addEventListener('latitude:external-save', handle)
    return () => {
      active = false
      window.removeEventListener('latitude:record-saved', handle)
      window.removeEventListener('latitude:external-save', handle)
    }
  }, [open, path, reload, scope, target])

  useEffect(() => {
    if (!open) return
    if (!busy) input.current?.focus({ preventScroll: true })
    const log = list.current
    if (log) {
      const latest = log.querySelector<HTMLElement>('article:last-of-type')
      log.scrollTop = busy ? log.scrollHeight : (latest?.offsetTop ?? 0)
    }
  }, [open, busy, last?.id, last?.outcome?.status, enabled])

  const close = () => { setOpen(false); launcher.current?.focus() }
  const go = (view: ViewId, id?: string) => { close(); onNavigate(view, id) }
  const focus = () => requestAnimationFrame(() => input.current?.focus())
  async function send(question?: string) {
    const message = (question ?? text).trim()
    if (!enabled || !message) return
    const portfolio = question === starters.rank || question === starters.brief
    const selected = portfolio ? '' : caseId
    const kind = question ? 'auto' : mode
    const payload = { text: message, caseId: selected || undefined, mode: kind, ai }
    const signature = JSON.stringify(payload)
    if (retry.current?.payload !== signature) retry.current = { payload: signature, id: crypto.randomUUID() }
    setError('')
    setBusy(ai && kind === 'auto' ? 'Checking the assessment and requesting AI advice…' : 'Checking saved evidence…')
    try {
      const turn = await apiRequest<AssistantTurn>(path, {
        method: 'POST', body: JSON.stringify({ ...payload, requestId: retry.current.id }),
      })
      retry.current = undefined
      setData(d => d && ({ ...d, turns: [...d.turns.filter(t => t.id !== turn.id), turn].slice(-40) }))
      if (!question || !text.trim()) setDraft({ caseId: selected, text: '', mode: turn.reply.intent === 'interview' ? 'capture' : 'auto' })
    } catch (e) { setError(failure(e)) } finally { setBusy('') }
  }
  async function resolve(turn: AssistantTurn, action: 'apply' | 'dismiss', selection: number[]) {
    if (!enabled) return
    setError('')
    setBusy(action === 'apply' ? 'Saving the reviewed changes…' : 'Dismissing suggestion…')
    try {
      const saved = await apiRequest<AssistantTurn>(path + '/' + turn.id + '/resolve', {
        method: 'POST', body: JSON.stringify({ action, selection }),
      })
      setData(d => d && ({ ...d, turns: d.turns.map(t => t.id === saved.id ? saved : t) }))
      if (saved.outcome?.status === 'applied') {
        window.dispatchEvent(new CustomEvent('latitude:external-save', { detail: path + '/' + turn.id + '/resolve' }))
        if (!text && saved.outcome.caseIds.length === 1) update({ caseId: saved.outcome.caseIds[0], mode: saved.outcome.nextQuestion?.includes('?') ? 'capture' : 'auto' })
      }
    } catch (e) { setError(failure(e)) } finally { setBusy('') }
  }

  return <>
    <button type="button" className="aa-launch" ref={launcher} aria-label="AI Assessment Assistant" title="AI Assessment Assistant"
      aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <Sparkles size={16} aria-hidden="true" /><span>AI assistant</span>
    </button>
    {open && createPortal(<aside className="aa-panel" role="dialog" aria-label="AI Assessment Assistant"
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="aa-head">
        <Sparkles size={21} />
        <div><strong>AI Assessment Assistant</strong><small>{name}</small></div>
        <button type="button" aria-label="Close assistant" onClick={close}><X size={19} /></button>
      </div>
      <div className="aa-tools">
        <select disabled={!enabled} aria-label="Assistant opportunity" value={caseId}
          onChange={e => update({ caseId: e.target.value, mode: !e.target.value && mode === 'finance' ? 'auto' : mode })}>
          <option value="">Whole assessment · new cases</option>
          {data?.cases.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <div className="aa-links">{ideas.map(([label, prompt]) =>
          <button type="button" key={label} disabled={!enabled} onClick={() => void send(prompt)}>{label}</button>)}</div>
      </div>
      <div className="aa-log" ref={list} role="log" aria-label="Consultation history">
        {!data ? <p>Loading saved conversation…</p> : !turns.length ? <div className="aa-welcome">
          <MessageCircle size={26} /><h3>Where should we start?</h3>
          <p>Tell me about a bottleneck or ask me to interview you. I can turn your notes into cases, test the savings and prepare a decision brief.</p>
          <p>Select an opportunity to add evidence or change its financial assumptions. You review every change before it reaches the assessment.</p>
          <button type="button" onClick={() => update({ mode: 'capture' })}>Capture a note or transcript <ChevronRight size={15} /></button>
        </div> : <small>Your last 40 messages in this assessment · only you see this history</small>}
        {turns.map(t => {
          const { reply, outcome } = t
          const id = outcome?.caseIds[0] ?? t.caseId ?? undefined
          return <article key={t.id}>
            <div className="aa-user">
              <small>{reply.caseTitle ?? 'Whole assessment'} · {new Date(t.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
              {t.question.length > 360 ? <details><summary>{t.question.slice(0, 115)}…</summary>{t.question}</details> : t.question}
            </div>
            <div className="aa-reply">
              <small>{reply.model ? 'AI draft · ' + reply.model : reply.proposal ? 'Review proposal' : 'Assessment analysis'}</small>
              {reply.fallback && <p className="aa-warning">AI unavailable or response unverified. Showing the local analysis.</p>}
              <div className="aa-body">{reply.text}</div>
              {!!reply.citations.length && <details>
                <summary>View references ({reply.citations.length})</summary>
                {reply.citations.map((c, i) => <div className="aa-change" key={i}><strong>{c.label}</strong>
                  <div>{c.detail}</div>{c.caseId && <button type="button" onClick={() => go('decision', c.caseId)}>Open case</button>}</div>)}
              </details>}
              {reply.interviewQuestion && <p><strong>Answer to</strong> {reply.interviewQuestion}</p>}
              <ProposalCard turn={t} busy={!!busy} resolve={(action, selected) => void resolve(t, action, selected)}
                edit={() => { setDraft({ caseId: t.caseId ?? '', mode: reply.proposal!.kind, text: t.question }); focus() }} />
              {outcome && <div className="aa-result"><strong>{outcome.summary}</strong>
                {outcome.nextQuestion && <p>{outcome.nextQuestion}</p>}
                {outcome.status === 'applied' && <div className="aa-links">
                  <button type="button" onClick={() => go('decision', id)}>Open Decision Room</button>
                  {id && <button type="button" onClick={() => go('value', id)}>Review value</button>}
                  {t.caseId && reply.intent === 'capture' && /\d/.test(t.question) && <button type="button" disabled={!!text || !!busy}
                    onClick={() => { setDraft({ caseId: id!, text: t.question, mode: 'finance' }); focus() }}>Use answer in model</button>}
                </div>}
              </div>}
              {reply.intent === 'brief' && <button className="aa-primary" type="button" onClick={() => go('report')}>Open executive report <ChevronRight size={14} /></button>}
              {last?.id === t.id && <div className="aa-links">{reply.followUps.map(prompt =>
                <button type="button" key={prompt} disabled={!!busy} onClick={() => void send(prompt)}>{prompt}</button>)}</div>}
            </div>
          </article>
        })}
        {busy && <p role="status">{busy}</p>}
      </div>
      {error && <div role="alert" className="aa-error">{error} <button type="button" onClick={() => { setError(''); setReload(n => n + 1) }}>Refresh</button></div>}
      <div className="aa-compose">
        <div className="aa-modes">
          <select aria-label="Assistant action" value={mode} disabled={!enabled} onChange={e => { update({ mode: e.target.value as MessageMode }); focus() }}>
            <option value="auto">Ask or explore</option>
            <option value="capture">{caseId ? 'Add evidence' : 'Capture new cases'}</option>
            <option value="finance" disabled={!caseId}>Update financial model</option>
          </select>
          {data?.aiAvailable ? <label><input type="checkbox" checked={ai} disabled={!!busy} onChange={e => setAI(e.target.checked)} /> Use AI</label> : <small title="AI advice requires a configured OpenRouter connection enabled in Workspace admin.">Local analysis</small>}
        </div>
        {data?.aiAvailable && ai && <p className="aa-note">AI advice sends your question, recent exchanges and relevant assessment details to OpenRouter. Capture and model previews run locally.</p>}
        <div className="aa-input">
          <textarea ref={input} rows={3} maxLength={6000} aria-label="Message the assessment assistant"
            placeholder={mode === 'finance' ? 'Set adoption to 75% and annual recurring cost to GBP 1,800…' : mode === 'capture' ? 'Paste notes or type your answer for review…' : 'Ask about evidence, savings or delivery…'}
            value={text} disabled={!enabled} onChange={e => update({ text: e.target.value })}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }} />
          <button className="aa-primary" type="button" aria-label="Send message" onClick={() => void send()}
            disabled={!enabled || !text.trim()}><ArrowUp size={17} /></button>
        </div>
        <small>{text.length.toLocaleString('en-GB')} / 6,000 · Shift + Enter for a new line · Check advice before use</small>
      </div>
    </aside>, document.body)}
  </>
}
