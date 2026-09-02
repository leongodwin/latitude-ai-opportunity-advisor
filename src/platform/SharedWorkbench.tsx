import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import type { AdvisorResult, SharedAssessment } from './types'

interface Comment {
  id: string
  body: string
  status: 'open' | 'resolved'
  authorUserId: string | null
  authorName: string
  resolvedAt: string | null
  createdAt: string
}

interface ActivityEntry {
  id: number
  action: string
  actorName: string
  createdAt: string
}

interface SharedWorkbenchProps {
  organisationId: string
  assessment: SharedAssessment
  userId: string
  canContribute: boolean
  canResolveAll: boolean
}

const formatActivity = (action: string) =>
  action
    .replaceAll('.', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())

export function SharedWorkbench({
  organisationId,
  assessment,
  userId,
  canContribute,
  canResolveAll,
}: SharedWorkbenchProps) {
  const [comments, setComments] = useState<Comment[]>([])
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  const [comment, setComment] = useState('')
  const [question, setQuestion] = useState(
    'Which evidence gaps would most materially change the opportunity recommendation?',
  )
  const [advisor, setAdvisor] = useState<AdvisorResult | null>(null)
  const [advisorModel, setAdvisorModel] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [advising, setAdvising] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const path = `/api/organisations/${organisationId}/assessments/${assessment.id}`

  const loadCollaboration = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const result = await apiRequest<{
        comments: Comment[]
        activity: ActivityEntry[]
      }>(`${path}/collaboration`)
      setComments(result.comments)
      setActivity(result.activity)
      if (!quiet) setError(null)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Collaboration records could not be loaded',
      )
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [path])

  useEffect(() => {
    const initialTimer = window.setTimeout(
      () => void loadCollaboration(),
      0,
    )
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadCollaboration(true)
      }
    }, 15_000)
    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(timer)
    }
  }, [loadCollaboration])

  const addComment = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!comment.trim()) return
    setSubmitting(true)
    try {
      const result = await apiRequest<{ comment: Comment }>(`${path}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: comment }),
      })
      setComments((current) => [result.comment, ...current])
      setComment('')
      setError(null)
      await loadCollaboration(true)
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'The comment could not be added',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const setCommentStatus = async (
    item: Comment,
    status: Comment['status'],
  ) => {
    try {
      const result = await apiRequest<{ comment: Comment }>(
        `${path}/comments/${item.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        },
      )
      setComments((current) =>
        current.map((candidate) =>
          candidate.id === item.id
            ? { ...candidate, ...result.comment }
            : candidate,
        ),
      )
    } catch (statusError) {
      setError(
        statusError instanceof Error
          ? statusError.message
          : 'The comment status could not be changed',
      )
    }
  }

  const askAdvisor = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!question.trim()) return
    setAdvising(true)
    setError(null)
    try {
      const result = await apiRequest<{
        result: AdvisorResult
        model: string
      }>(`${path}/advisor`, {
        method: 'POST',
        body: JSON.stringify({
          question,
          evidence: {
            assessmentVersion: assessment.version,
            assessmentProgress: assessment.progress,
          },
        }),
      })
      setAdvisor(result.result)
      setAdvisorModel(result.model)
      await loadCollaboration(true)
    } catch (advisorError) {
      setError(
        advisorError instanceof ApiError
          ? advisorError.message
          : 'The advisor could not complete the request',
      )
    } finally {
      setAdvising(false)
    }
  }

  return (
    <section className="live-workbench" aria-label="Shared assessment workbench">
      <div className="collaboration-register">
        <header>
          <span>
            <MessageSquare size={16} />
            <strong>Collaboration register</strong>
          </span>
          <button
            type="button"
            onClick={() => void loadCollaboration()}
            aria-label="Refresh collaboration"
          >
            <RefreshCw size={14} className={loading ? 'is-spinning' : ''} />
          </button>
        </header>
        {canContribute && (
          <form onSubmit={addComment}>
            <label htmlFor="shared-comment">Add evidence, a decision, or a question</label>
            <div>
              <input
                id="shared-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Record what the team needs to know"
                maxLength={2000}
              />
              <button
                type="submit"
                disabled={submitting || comment.trim().length < 2}
                aria-label="Add comment"
              >
                <ArrowRight size={16} />
              </button>
            </div>
          </form>
        )}
        <div className="comment-ledger">
          {comments.length ? comments.slice(0, 5).map((item) => (
            <article key={item.id} className={item.status}>
              <span className="comment-state">
                {item.status === 'resolved' ? <Check size={12} /> : <i />}
              </span>
              <div>
                <p>{item.body}</p>
                <small>
                  {item.authorName} · {new Date(item.createdAt).toLocaleString()}
                </small>
              </div>
              {canContribute && (
                <button
                  type="button"
                  onClick={() =>
                    void setCommentStatus(
                      item,
                      item.status === 'open' ? 'resolved' : 'open',
                    )
                  }
                  disabled={!canResolveAll && item.authorUserId !== userId}
                >
                  {item.status === 'open' ? 'Resolve' : 'Reopen'}
                </button>
              )}
            </article>
          )) : (
            <p className="workbench-empty">
              No shared notes yet. Record the first material decision.
            </p>
          )}
        </div>
      </div>

      <div className="openrouter-workbench">
        <header>
          <span><Sparkles size={16} /></span>
          <div>
            <strong>OpenRouter evidence advisor</strong>
            <small>
              {advisorModel
                ? `Last response · ${advisorModel}`
                : 'Organisation knowledge + shared evidence'}
            </small>
          </div>
        </header>
        <form onSubmit={askAdvisor}>
          <label htmlFor="advisor-question">Material question</label>
          <textarea
            id="advisor-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={2000}
          />
          <button
            className="primary-button"
            type="submit"
            disabled={advising || question.trim().length < 3 || !canContribute}
          >
            {advising ? 'Analysing evidence…' : 'Ask evidence advisor'}
            <ArrowRight size={15} />
          </button>
        </form>
        {advisor && (
          <div className="advisor-response">
            <p>{advisor.executiveSummary}</p>
            {advisor.recommendations.slice(0, 3).map((item) => (
              <article key={item.title}>
                <span className={`confidence-stamp ${item.confidence}`}>
                  {item.confidence}
                </span>
                <strong>{item.title}</strong>
                <p>{item.rationale}</p>
              </article>
            ))}
          </div>
        )}
        {!advisor && (
          <div className="advisor-guardrail">
            <CircleAlert size={14} />
            Recommendations remain proposals until a person validates the evidence.
          </div>
        )}
      </div>

      <div className="activity-trace">
        <strong>Recent trace</strong>
        {activity.length ? activity.slice(0, 4).map((entry) => (
          <span key={entry.id}>
            <i />
            <small>{formatActivity(entry.action)}</small>
            <em>{entry.actorName}</em>
          </span>
        )) : <small>No recorded changes yet</small>}
      </div>

      {error && (
        <div className="workbench-error" role="alert">
          <CircleAlert size={14} /> {error}
        </div>
      )}
    </section>
  )
}
