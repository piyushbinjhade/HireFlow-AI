import { useEffect, useRef, useState } from 'react'
import {
  Bot,
  Check,
  CircleAlert,
  ChevronDown,
  Clock3,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  UserRound,
} from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import './Assistant.css'

const suggestedQuestions = [
  'Who can join within 15 days?',
  'Find candidates with React and Node.js skills',
  'Which jobs are currently open?',
  'How many candidates are in the interview stage?',
]
const candidateStages = ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected']

function isSource(source) {
  if (!source || typeof source !== 'object') return false

  if (source.type === 'document') {
    return typeof source.documentId === 'string'
      && /^[a-f\d]{24}$/i.test(source.documentId)
      && typeof source.filename === 'string'
      && source.filename.trim().length > 0
      && Number.isSafeInteger(source.pageNumber)
      && source.pageNumber > 0
      && typeof source.chunkId === 'string'
      && /^[a-f\d]{24}$/i.test(source.chunkId)
  }

  return (source.type === 'candidate' || source.type === 'job')
    && typeof source.id === 'string'
    && /^[a-f\d]{24}$/i.test(source.id)
    && typeof source.label === 'string'
    && source.label.trim().length > 0
}

function sourceTitle(source) {
  if (source.type === 'document') return source.filename
  const prefix = source.type === 'candidate' ? 'Candidate:' : 'Job:'
  return source.label.startsWith(prefix)
    ? source.label.slice(prefix.length).trim()
    : source.label
}

function actionId(action) {
  return action?._id || action?.actionId
}

function isAction(action) {
  const id = actionId(action)
  const candidateId = typeof action?.candidateId === 'object'
    ? action.candidateId?._id
    : action?.candidateId
  const candidateName = action?.candidateName
    || (typeof action?.candidateId === 'object' ? action.candidateId?.name : '')

  return typeof id === 'string'
    && /^[a-f\d]{24}$/i.test(id)
    && typeof candidateId === 'string'
    && /^[a-f\d]{24}$/i.test(candidateId)
    && typeof candidateName === 'string'
    && candidateName.trim().length > 0
    && candidateStages.includes(action.oldValue)
    && candidateStages.includes(action.newValue)
    && ['pending', 'approved', 'rejected', 'executed', 'failed'].includes(action.status)
}

function normalizeAction(action) {
  if (!action || typeof action !== 'object') return null

  const normalized = {
    ...action,
    _id: action._id || action.actionId,
    oldValue: action.oldValue || action.oldStage,
    newValue: action.newValue || action.newStage,
  }
  return isAction(normalized) ? normalized : null
}

function mergeActions(incoming, current) {
  const actionsById = new Map(
    incoming.map(normalizeAction).filter(Boolean).map((action) => [actionId(action), action]),
  )
  for (const action of current) {
    const normalized = normalizeAction(action)
    if (normalized && !actionsById.has(actionId(normalized))) {
      actionsById.set(actionId(normalized), normalized)
    }
  }
  return [...actionsById.values()].sort(
    (left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0),
  )
}

function Assistant() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [failedQuestion, setFailedQuestion] = useState('')
  const [actions, setActions] = useState([])
  const [actionsLoading, setActionsLoading] = useState(true)
  const [actionError, setActionError] = useState('')
  const [actionFeedback, setActionFeedback] = useState('')
  const [processingActionId, setProcessingActionId] = useState('')
  const messageId = useRef(0)
  const endOfMessages = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    async function loadPendingActions() {
      setActionsLoading(true)
      setActionError('')
      try {
        const response = await apiClient.get('/actions/pending', {
          signal: controller.signal,
        })
        if (!controller.signal.aborted) {
          setActions((current) => mergeActions(response.data?.data || [], current))
        }
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setActionError(getApiErrorMessage(requestError, 'Could not load pending proposals.'))
        }
      } finally {
        if (!controller.signal.aborted) setActionsLoading(false)
      }
    }

    loadPendingActions()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, sending])

  async function sendMessage(value, { retry = false } = {}) {
    const message = value.trim()
    if (!message || sending) return

    if (!retry) {
      messageId.current += 1
      setMessages((currentMessages) => [
        ...currentMessages,
        { id: messageId.current, role: 'user', text: message },
      ])
      setInput('')
    }

    setError('')
    setSending(true)

    try {
      const response = await apiClient.post('/ai/chat', { message }, { timeout: 180_000 })
      const result = response.data?.data
      if (typeof result?.answer !== 'string' || !result.answer.trim()) {
        setError('The assistant returned an incomplete response. Please try again.')
        setFailedQuestion(message)
        return
      }

      const sources = Array.isArray(result.sources) ? result.sources.filter(isSource) : []
      const proposals = Array.isArray(result.proposals)
        ? result.proposals.map(normalizeAction).filter(Boolean)
        : []
      if (proposals.length > 0) {
        setActions((current) => mergeActions(proposals, current))
        setActionFeedback('A stage-change proposal is pending your review. No candidate stage has changed.')
      }
      messageId.current += 1
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          id: messageId.current,
          role: 'assistant',
          text: result.answer,
          sources,
        },
      ])
      setFailedQuestion('')
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Could not reach the AI assistant. Please try again.'))
      setFailedQuestion(message)
    } finally {
      setSending(false)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    sendMessage(input)
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage(input)
    }
  }

  async function reviewAction(action, decision) {
    const id = actionId(action)
    if (!id || processingActionId) return

    setProcessingActionId(id)
    setActionError('')
    setActionFeedback('')
    try {
      const response = await apiClient.post(`/actions/${id}/${decision}`)
      const result = response.data?.data
      let updatedAction = decision === 'approve' ? result?.action : result
      let updatedCandidate = result?.candidate
      let refreshedDashboard

      if (decision === 'approve' && updatedCandidate?.id) {
        const [candidateRefresh, dashboardRefresh] = await Promise.allSettled([
          apiClient.get(`/candidates/${updatedCandidate.id}`),
          apiClient.get('/dashboard/stats'),
        ])
        if (candidateRefresh.status === 'fulfilled') {
          updatedCandidate = candidateRefresh.value.data?.data || updatedCandidate
        }
        if (dashboardRefresh.status === 'fulfilled') {
          refreshedDashboard = dashboardRefresh.value.data?.data
        }
      }

      const candidate = typeof action.candidateId === 'object' ? action.candidateId : {}
      const finalStatus = decision === 'approve' ? 'executed' : 'rejected'
      const reviewedAction = {
        ...action,
        ...(updatedAction || {}),
        status: updatedAction?.status || finalStatus,
        candidateId: {
          ...candidate,
          _id: candidate._id || (typeof action.candidateId === 'string' ? action.candidateId : ''),
          name: candidate.name || action.candidateName,
          stage: updatedCandidate?.stage || candidate.stage || action.oldValue,
        },
        candidateName: action.candidateName || candidate.name,
      }
      setActions((current) => current.map((item) =>
        actionId(item) === id ? reviewedAction : item,
      ))

      if (decision === 'approve') {
        const stage = updatedCandidate?.stage || action.newValue
        const candidateCount = Number.isSafeInteger(refreshedDashboard?.totalCandidates)
          ? ` Dashboard refreshed (${refreshedDashboard.totalCandidates} candidates).`
          : ' Dashboard data will refresh when you open it.'
        setActionFeedback(`${action.candidateName} moved to ${stage}.${candidateCount}`)
      } else {
        setActionFeedback(`Proposal for ${action.candidateName} was rejected. The candidate was not changed.`)
      }

      try {
        const pendingResponse = await apiClient.get('/actions/pending')
        setActions((current) => mergeActions(pendingResponse.data?.data || [], current))
      } catch (refreshError) {
        setActionError(getApiErrorMessage(
          refreshError,
          'The review was saved, but the proposal list could not be refreshed.',
        ))
      }
    } catch (requestError) {
      const message = getApiErrorMessage(requestError, 'Could not review this proposal.')
      setActionError(message)
      if (
        decision === 'approve'
        && requestError.response?.status === 409
        && /candidate stage changed/i.test(message)
      ) {
        setActions((current) => current.map((item) => actionId(item) === id
          ? { ...item, status: 'failed', failureReason: message }
          : item))
      }

      try {
        const pendingResponse = await apiClient.get('/actions/pending')
        setActions((current) => mergeActions(pendingResponse.data?.data || [], current))
      } catch (refreshError) {
        setActionError((current) => current || getApiErrorMessage(
          refreshError,
          'Could not refresh the pending proposals.',
        ))
      }
    } finally {
      setProcessingActionId('')
    }
  }

  return (
    <main className="dashboard app-page assistant-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / AI ASSISTANT</p>
          <h1>Recruitment assistant</h1>
          <p className="page-subtitle">Ask about candidates, open roles, your hiring pipeline, and uploaded policies.</p>
        </div>
        <span className="assistant-mode-label">
          <ShieldCheck size={15} aria-hidden="true" />
          Human-approved actions only
        </span>
      </div>

      <div className="assistant-layout">
        <section className="panel assistant-chat" aria-label="AI assistant conversation">
          <header className="assistant-chat-header">
            <span className="assistant-avatar" aria-hidden="true">
              <Bot size={19} />
            </span>
            <div>
              <h2>HireFlow AI</h2>
              <p>Answers are grounded in retrieved workspace data.</p>
            </div>
          </header>

          <div className="assistant-thread" aria-live="polite">
            {messages.length === 0 ? (
              <div className="assistant-welcome">
                <span className="assistant-welcome-icon" aria-hidden="true">
                  <Sparkles size={20} />
                </span>
                <h2>What would you like to know?</h2>
                <p>Ask a question or choose one of the suggestions to get started.</p>
              </div>
            ) : (
              messages.map((message) => (
                <article
                  className={`assistant-message-row assistant-message-${message.role}`}
                  key={message.id}
                >
                  <span className={`assistant-message-avatar assistant-message-avatar-${message.role}`} aria-hidden="true">
                    {message.role === 'assistant'
                      ? <Bot size={16} />
                      : <UserRound size={15} />}
                  </span>
                  <div className={`assistant-message-content assistant-message-content-${message.role}`}>
                    <div className="assistant-bubble">
                      <p>{message.text}</p>
                    </div>
                    {message.role === 'assistant' && (
                      <details className="assistant-sources">
                        <summary>
                          Sources
                          <span>{message.sources.length}</span>
                          <ChevronDown size={15} aria-hidden="true" />
                        </summary>
                        {message.sources.length > 0 ? (
                          <ul>
                            {message.sources.map((source) => (
                              <li key={`${source.type}:${source.type === 'document' ? source.chunkId : source.id}`}>
                                <span className={`assistant-source-kind assistant-source-kind-${source.type}`}>
                                  {source.type === 'document' ? 'Policy PDF' : source.type}
                                </span>
                                <strong>{sourceTitle(source)}</strong>
                                {source.type === 'document' ? (
                                  <>
                                    <span className="assistant-source-document-details">
                                      Page {source.pageNumber} · Chunk <code>{source.chunkId}</code>
                                    </span>
                                    <code>Document ID: {source.documentId}</code>
                                  </>
                                ) : (
                                  <code>{source.id}</code>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="assistant-no-sources">
                            No candidate, job, or policy document sources were returned for this answer.
                          </p>
                        )}
                      </details>
                    )}
                  </div>
                </article>
              ))
            )}

            {sending && (
              <div className="assistant-message-row assistant-message-assistant" role="status">
                <span className="assistant-message-avatar assistant-message-avatar-assistant" aria-hidden="true">
                  <Bot size={16} />
                </span>
                <div className="assistant-typing">
                  <span className="assistant-typing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>Searching your workspace...</span>
                </div>
              </div>
            )}

            {error && (
              <div className="assistant-error" role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                <p>{error}</p>
                {failedQuestion && (
                  <button
                    className="assistant-retry"
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage(failedQuestion, { retry: true })}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
            {(actionsLoading || actions.length > 0 || actionError || actionFeedback) && (
              <section className="assistant-proposals" aria-labelledby="assistant-proposals-title">
                <div className="assistant-proposals-heading">
                  <div>
                    <h2 id="assistant-proposals-title">Candidate stage proposals</h2>
                    <p>Changes take effect only after an authorized recruiter or admin approves.</p>
                  </div>
                  {actionsLoading && <Clock3 size={16} aria-label="Loading proposals" />}
                </div>
                {actionFeedback && <p className="assistant-action-feedback" role="status">{actionFeedback}</p>}
                {actionError && <p className="assistant-action-error" role="alert">{actionError}</p>}
                {actions.map((action) => {
                  const id = actionId(action)
                  const candidate = typeof action.candidateId === 'object' ? action.candidateId : {}
                  const currentStage = candidate.stage || action.oldValue
                  const stale = action.status === 'pending' && currentStage !== action.oldValue

                  return (
                    <article className="assistant-proposal-card" key={id}>
                      <div className="assistant-proposal-topline">
                        <strong>{action.candidateName || candidate.name}</strong>
                        <span className={`assistant-proposal-status assistant-proposal-status-${action.status}`}>
                          {action.status}
                        </span>
                      </div>
                      <p>
                        Current stage: <strong>{currentStage}</strong>
                        <span aria-hidden="true"> → </span>
                        Proposed stage: <strong>{action.newValue}</strong>
                      </p>
                      {stale && (
                        <p className="assistant-proposal-stale" role="alert">
                          The candidate stage changed after this proposal was created. Approval will be rejected as stale.
                        </p>
                      )}
                      {action.status === 'failed' && action.failureReason && (
                        <p className="assistant-proposal-stale">{action.failureReason}</p>
                      )}
                      {action.status === 'pending' && (
                        <div className="assistant-proposal-actions">
                          <button
                            className="button button-primary"
                            type="button"
                            disabled={Boolean(processingActionId)}
                            onClick={() => reviewAction(action, 'approve')}
                          >
                            <Check size={15} aria-hidden="true" />
                            {processingActionId === id ? 'Processing…' : 'Approve'}
                          </button>
                          <button
                            className="button button-secondary"
                            type="button"
                            disabled={Boolean(processingActionId)}
                            onClick={() => reviewAction(action, 'reject')}
                          >
                            <X size={15} aria-hidden="true" />
                            Reject
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </section>
            )}
            <div ref={endOfMessages} />
          </div>

          <form className="assistant-composer" onSubmit={handleSubmit}>
            <label className="visually-hidden" htmlFor="assistant-message">
              Ask HireFlow AI
            </label>
            <textarea
              id="assistant-message"
              value={input}
              maxLength={4000}
              rows={2}
              placeholder="Ask about candidates, jobs, or hiring stats..."
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
            />
            <div className="assistant-composer-footer">
              <span>Enter to send · Shift + Enter for a new line</span>
              <button
                className="button button-primary assistant-send"
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
              >
                <Send size={15} aria-hidden="true" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </section>

        <aside className="panel assistant-suggestions" aria-labelledby="suggested-questions-title">
          <div className="assistant-suggestions-heading">
            <span className="assistant-suggestion-icon" aria-hidden="true">
              <Sparkles size={16} />
            </span>
            <div>
              <h2 id="suggested-questions-title">Suggested questions</h2>
              <p>Start with a quick question</p>
            </div>
          </div>
          <div className="assistant-suggestion-list">
            {suggestedQuestions.map((question) => (
              <button
                type="button"
                key={question}
                disabled={sending}
                onClick={() => sendMessage(question)}
              >
                <span>{question}</span>
                <Send size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
          <p className="assistant-privacy-note">
            <ShieldCheck size={15} aria-hidden="true" />
            The assistant can propose changes; a recruiter or admin must approve them.
          </p>
        </aside>
      </div>
    </main>
  )
}

export default Assistant
