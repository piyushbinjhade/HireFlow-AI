import { useState } from 'react'
import Modal from './Modal.jsx'

const employmentTypes = ['Full-time', 'Part-time', 'Contract', 'Internship']

function getInitialForm(job) {
  return {
    title: job?.title ?? '',
    department: job?.department ?? '',
    location: job?.location ?? '',
    employmentType: job?.employmentType ?? '',
    description: job?.description ?? '',
    requirements: Array.isArray(job?.requirements) ? job.requirements.join('\n') : '',
    status: job?.status ?? 'Open',
  }
}

function JobFormModal({ job, error, busy, onClose, onSubmit }) {
  const [form, setForm] = useState(() => getInitialForm(job))
  const [validationError, setValidationError] = useState('')

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  function handleSubmit(event) {
    event.preventDefault()
    const title = form.title.trim()

    if (!title) {
      setValidationError('Job title is required.')
      return
    }

    setValidationError('')
    onSubmit({
      title,
      department: form.department.trim(),
      location: form.location.trim(),
      ...(form.employmentType ? { employmentType: form.employmentType } : {}),
      description: form.description.trim(),
      requirements: form.requirements
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean),
      status: form.status,
    })
  }

  return (
    <Modal title={job ? 'Edit job' : 'Create a job'} onClose={onClose} size="large">
      <form className="modal-form" onSubmit={handleSubmit}>
        {(validationError || error) && (
          <div className="form-error" role="alert">{validationError || error}</div>
        )}
        <div className="form-grid">
          <label className="form-field form-field-wide">
            <span>Job title <b aria-hidden="true">*</b></span>
            <input
              autoFocus
              name="title"
              value={form.title}
              onChange={updateField}
              placeholder="e.g. Product Designer"
              maxLength={120}
              required
            />
          </label>
          <label className="form-field">
            <span>Department</span>
            <input
              name="department"
              value={form.department}
              onChange={updateField}
              placeholder="e.g. Product"
            />
          </label>
          <label className="form-field">
            <span>Location</span>
            <input
              name="location"
              value={form.location}
              onChange={updateField}
              placeholder="e.g. Remote"
            />
          </label>
          <label className="form-field">
            <span>Employment type</span>
            <select name="employmentType" value={form.employmentType} onChange={updateField}>
              <option value="">Not specified</option>
              {employmentTypes.map((type) => <option value={type} key={type}>{type}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Status</span>
            <select name="status" value={form.status} onChange={updateField}>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
          <label className="form-field form-field-wide">
            <span>Description</span>
            <textarea
              name="description"
              value={form.description}
              onChange={updateField}
              placeholder="Describe the role and what the successful candidate will do."
              rows={4}
            />
          </label>
          <label className="form-field form-field-wide">
            <span>Requirements</span>
            <textarea
              name="requirements"
              value={form.requirements}
              onChange={updateField}
              placeholder="Add one requirement per line"
              rows={3}
            />
            <small>Enter each requirement on a separate line.</small>
          </label>
        </div>
        <footer className="modal-footer">
          <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Saving...' : job ? 'Save changes' : 'Create job'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export default JobFormModal
