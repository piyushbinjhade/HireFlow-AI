import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'

function AsyncState({ type, title, message, onRetry, action }) {
  const Icon = type === 'loading' ? LoaderCircle : type === 'error' ? AlertCircle : Inbox

  return (
    <div className={`async-state async-state-${type}`} role={type === 'error' ? 'alert' : 'status'}>
      <span className="async-state-icon">
        <Icon size={22} aria-hidden="true" />
      </span>
      <h2>{title}</h2>
      {message && <p>{message}</p>}
      {onRetry && (
        <button className="button button-secondary" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
      {action}
    </div>
  )
}

export default AsyncState
