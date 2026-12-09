import { useState } from 'react'
import Modal from './Modal.jsx'

function getInitialForm(candidate) {
  return {
    name: candidate?.name ?? '',
    email: candidate?.email ?? '',
    phone: candidate?.phone ?? '',
    skills: Array.isArray(candidate?.skills) ? candidate.skills.join(', ') : '',
    experience: candidate?.experience ?? 0,
    currentCompany: candidate?.currentCompany ?? '',
    noticePeriod: candidate?.noticePeriod ?? '',
    resumeUrl: candidate?.resumeUrl ?? '',
    jobId: candidate?.jobId ?? '',
  }
}

function CandidateFormModal({ candidate, jobs, error, busy, onClose, onSubmit }) {
  const [form, setForm] = useState(() => getInitialForm(candidate))
  const [validationError, setValidationError] = useState('')

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  function handleSubmit(event) {
    event.preventDefault()
    const name = form.name.trim()
    const email = form.email.trim().toLowerCase()

    if (!name) {
      setValidationError('Candidate name is required.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setValidationError('Enter a valid email address.')
      return
    }

    setValidationError('')
    onSubmit({
      name,
      email,
      phone: form.phone.trim(),
      skills: form.skills.split(',').map((skill) => skill.trim()).filter(Boolean),
      experience: Number(form.experience || 0),
      currentCompany: form.currentCompany.trim(),
      ...(form.noticePeriod === '' ? {} : { noticePeriod: Number(form.noticePeriod) }),
      resumeUrl: form.resumeUrl.trim(),
      jobId: form.jobId || null,
    })
  }

  return (
    <Modal title={candidate ? 'Edit candidate' : 'Add a candidate'} onClose={onClose} size="large">
      <form className="modal-form" onSubmit={handleSubmit}>
        {(validationError || error) && (
          <div className="form-error" role="alert">{validationError || error}</div>
        )}
        <div className="form-grid">
          <label className="form-field">
            <span>Full name <b aria-hidden="true">*</b></span>
            <input
              autoFocus
              name="name"
              value={form.name}
              onChange={updateField}
              placeholder="Candidate name"
              maxLength={120}
              required
            />
          </label>
          <label className="form-field">
            <span>Email <b aria-hidden="true">*</b></span>
            <input
              name="email"
              type="email"
              value={form.email}
              onChange={updateField}
              placeholder="name@example.com"
              required
            />
          </label>
          <label className="form-field">
            <span>Phone</span>
            <input
              name="phone"
              type="tel"
              value={form.phone}
              onChange={updateField}
              placeholder="Phone number"
            />
          </label>
          <label className="form-field">
            <span>Applying for</span>
            <select name="jobId" value={form.jobId} onChange={updateField}>
              <option value="">No job linked</option>
              {jobs.map((job) => (
                <option key={job._id} value={job._id}>{job.title}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Experience (years)</span>
            <input
              name="experience"
              type="number"
              min="0"
              step="0.5"
              value={form.experience}
              onChange={updateField}
            />
          </label>
          <label className="form-field">
            <span>Notice period (days)</span>
            <input
              name="noticePeriod"
              type="number"
              min="0"
              step="1"
              value={form.noticePeriod}
              onChange={updateField}
              placeholder="Optional"
            />
          </label>
          <label className="form-field">
            <span>Current company</span>
            <input
              name="currentCompany"
              value={form.currentCompany}
              onChange={updateField}
              placeholder="Company name"
            />
          </label>
          <label className="form-field">
            <span>Resume URL</span>
            <input
              name="resumeUrl"
              type="url"
              value={form.resumeUrl}
              onChange={updateField}
              placeholder="https://..."
            />
          </label>
          <label className="form-field form-field-wide">
            <span>Skills</span>
            <input
              name="skills"
              value={form.skills}
              onChange={updateField}
              placeholder="React, Node.js, MongoDB"
            />
            <small>Separate skills with commas.</small>
          </label>
        </div>
        <footer className="modal-footer">
          <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Saving...' : candidate ? 'Save changes' : 'Add candidate'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export default CandidateFormModal
