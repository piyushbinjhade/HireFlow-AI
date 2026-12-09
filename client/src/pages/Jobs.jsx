import { useEffect, useState } from 'react'
import { BriefcaseBusiness, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import AsyncState from '../components/AsyncState.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import JobFormModal from '../components/JobFormModal.jsx'
import SearchBar from '../components/SearchBar.jsx'

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function Jobs() {
  const [jobs, setJobs] = useState([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [editingJob, setEditingJob] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingJob, setDeletingJob] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    async function loadJobs() {
      setLoading(true)
      setError('')
      try {
        const response = await apiClient.get('/jobs', {
          params: {
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(status ? { status } : {}),
          },
          signal: controller.signal,
        })
        setJobs(response.data.data)
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(getApiErrorMessage(requestError, 'Could not load jobs.'))
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadJobs()
    return () => controller.abort()
  }, [search, status, reload])

  function openCreateModal() {
    setEditingJob({})
    setFormError('')
  }

  async function saveJob(jobData) {
    setSaving(true)
    setFormError('')

    try {
      if (editingJob?._id) {
        await apiClient.put(`/jobs/${editingJob._id}`, jobData)
      } else {
        await apiClient.post('/jobs', jobData)
      }
      setEditingJob(null)
      setReload((value) => value + 1)
    } catch (requestError) {
      setFormError(getApiErrorMessage(requestError, 'Could not save this job.'))
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    setDeleting(true)
    setDeleteError('')
    try {
      await apiClient.delete(`/jobs/${deletingJob._id}`)
      setDeletingJob(null)
      setReload((value) => value + 1)
    } catch (requestError) {
      setDeleteError(getApiErrorMessage(requestError, 'Could not delete this job.'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main className="dashboard app-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / JOBS</p>
          <h1>Jobs</h1>
          <p className="page-subtitle">Create and manage open roles for your team.</p>
        </div>
        <button className="button button-primary" type="button" onClick={openCreateModal}>
          <Plus size={17} aria-hidden="true" />
          Add job
        </button>
      </div>

      {error && jobs.length > 0 && (
        <div className="inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>
            Retry
          </button>
        </div>
      )}

      <section className="panel listing-panel">
        <div className="listing-toolbar">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search title, department, location..."
            label="Search jobs"
          />
          <label className="filter-field">
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
          <span className="result-count">{jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</span>
        </div>

        {loading && jobs.length === 0 ? (
          <AsyncState type="loading" title="Loading jobs" message="Fetching your job listings..." />
        ) : error && jobs.length === 0 ? (
          <AsyncState
            type="error"
            title="Unable to load jobs"
            message={error}
            onRetry={() => setReload((value) => value + 1)}
          />
        ) : !loading && jobs.length === 0 ? (
          <AsyncState
            type="empty"
            title={search || status ? 'No matching jobs' : 'No jobs yet'}
            message={search || status ? 'Try changing your search or filters.' : 'Add your first role to start building your hiring pipeline.'}
            action={!search && !status && (
              <button className="button button-primary" type="button" onClick={openCreateModal}>
                <Plus size={16} aria-hidden="true" /> Add a job
              </button>
            )}
          />
        ) : (
          <div className="table-scroll" aria-busy={loading}>
            {loading && <p className="refreshing-note">Refreshing jobs...</p>}
            <table className="data-table jobs-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Location</th>
                  <th>Employment</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th><span className="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job._id}>
                    <td>
                      <div className="table-primary-cell">
                        <span className="table-icon"><BriefcaseBusiness size={17} aria-hidden="true" /></span>
                        <span>
                          <strong>{job.title}</strong>
                          <small>{job.department || 'No department'}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="table-secondary-cell">
                        <MapPin size={14} aria-hidden="true" />
                        {job.location || '—'}
                      </span>
                    </td>
                    <td>{job.employmentType || '—'}</td>
                    <td><span className={`job-status job-status-${job.status?.toLowerCase()}`}>{job.status}</span></td>
                    <td>{formatDate(job.updatedAt)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => {
                            setEditingJob(job)
                            setFormError('')
                          }}
                          aria-label={`Edit ${job.title}`}
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          className="icon-button action-danger"
                          type="button"
                          onClick={() => {
                            setDeletingJob(job)
                            setDeleteError('')
                          }}
                          aria-label={`Delete ${job.title}`}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingJob && (
        <JobFormModal
          key={editingJob._id || 'new'}
          job={editingJob._id ? editingJob : null}
          error={formError}
          busy={saving}
          onClose={() => {
            if (!saving) setEditingJob(null)
          }}
          onSubmit={saveJob}
        />
      )}

      {deletingJob && (
        <ConfirmDialog
          title="Delete job?"
          message={`Delete “${deletingJob.title}”? This cannot be undone. Jobs linked to candidates cannot be deleted.`}
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) setDeletingJob(null)
          }}
          onConfirm={confirmDelete}
        />
      )}
    </main>
  )
}

export default Jobs
