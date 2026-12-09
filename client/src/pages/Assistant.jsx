import { useEffect, useRef, useState } from 'react'
import {
  Bot,
  CircleAlert,
  ChevronDown,
  Send,
  ShieldCheck,
  Sparkles,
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

function Assistant() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [failedQuestion, setFailedQuestion] = useState('')
  const messageId = useRef(0)
  const endOfMessages = useRef(null)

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
      const response = await apiClient.post('/ai/chat', { message })
      const result = response.data?.data
      if (typeof result?.answer !== 'string' || !result.answer.trim()) {
        setError('The assistant returned an incomplete response. Please try again.')
        setFailedQuestion(message)
        return
      }

      const sources = Array.isArray(result.sources) ? result.sources.filter(isSource) : []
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
          Read-only workspace data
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
            The assistant can search records but cannot change them.
          </p>
        </aside>
      </div>
    </main>
  )
}

export default Assistant
