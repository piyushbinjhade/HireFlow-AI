import { AlertTriangle } from 'lucide-react'
import Modal from './Modal.jsx'

function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Delete',
  busy = false,
  error,
  onCancel,
  onConfirm,
}) {
  return (
    <Modal title={title} onClose={onCancel} size="small">
      <div className="confirm-content">
        <span className="confirm-icon">
          <AlertTriangle size={20} aria-hidden="true" />
        </span>
        <p>{message}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <footer className="modal-footer">
        <button className="button button-secondary" type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="button button-danger" type="button" onClick={onConfirm} disabled={busy}>
          {busy ? 'Deleting...' : confirmLabel}
        </button>
      </footer>
    </Modal>
  )
}

export default ConfirmDialog
