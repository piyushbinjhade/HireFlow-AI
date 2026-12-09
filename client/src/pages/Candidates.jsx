import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import AsyncState from '../components/AsyncState.jsx'
import CandidateFormModal from '../components/CandidateFormModal.jsx'
import CandidateTable from '../components/CandidateTable.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import SearchBar from '../components/SearchBar.jsx'

const stages = ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected']
const pageSize = 10

function Candidates() {
  const [candidates, setCandidates] = useState([])
  const [jobs, setJobs] = useState([])
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState(null)
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('')
  const [jobId, setJobId] = useState('')
  const [loading, setLoading] = useState(true)
  const [jobsLoading, setJobsLoading] = useState(true)
  const [jobsError, setJobsError] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [editingCandidate, setEditingCandidate] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingCandidate, setDeletingCandidate] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [updatingId, setUpdatingId] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function loadJobs() {
      setJobsLoading(true)
      setJobsError('')
      try {
        const response = await apiClient.get('/jobs', { signal: controller.signal })
        setJobs(response.data.data)
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setJobsError(getApiErrorMessage(requestError, 'Could not load jobs for filtering.'))
        }
      } finally {
        if (!controller.signal.aborted) setJobsLoading(false)
      }
    }

    loadJobs()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function loadCandidates() {
      setLoading(true)
      setError('')
      const params = { page, limit: pageSize }
      if (search.trim()) params.search = search.trim()
      if (stage) params.stage = stage
      if (jobId) params.jobId = jobId

      try {
        const response = await apiClient.get('/candidates', {
          params,
          signal: controller.signal,
        })
        setCandidates(response.data.data.candidates)
        setPagination(response.data.data.pagination)
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(getApiErrorMessage(requestError, 'Could not load candidates.'))
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadCandidates()
    return () => controller.abort()
  }, [page, search, stage, jobId, reload])

  function changeSearch(value) {
    setPage(1)
    setSearch(value)
  }

  function changeStage(value) {
    setPage(1)
    setStage(value)
  }

  function changeJob(value) {
    setPage(1)
    setJobId(value)
  }

  function openCreateModal() {
    setEditingCandidate({})
    setFormError('')
  }

  async function saveCandidate(candidateData) {
    setSaving(true)
    setFormError('')

    try {
      if (editingCandidate?._id) {
        await apiClient.put(`/candidates/${editingCandidate._id}`, candidateData)
      } else {
        await apiClient.post('/candidates', candidateData)
      }
      setEditingCandidate(null)
      setReload((value) => value + 1)
    } catch (requestError) {
      setFormError(getApiErrorMessage(requestError, 'Could not save this candidate.'))
    } finally {
      setSaving(false)
    }
  }

  async function updateStage(candidate, nextStage) {
    setUpdatingId(candidate._id)
    setError('')
    try {
      const response = await apiClient.patch(`/candidates/${candidate._id}/stage`, {
        stage: nextStage,
      })
      const updatedCandidate = response.data.data
      setCandidates((current) =>
        current.map((item) => item._id === updatedCandidate._id ? updatedCandidate : item),
      )
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Could not update the candidate stage.'))
    } finally {
      setUpdatingId(null)
    }
  }

  async function confirmDelete() {
    setDeleting(true)
    setDeleteError('')
    try {
      await apiClient.delete(`/candidates/${deletingCandidate._id}`)
      setDeletingCandidate(null)
      if (candidates.length === 1 && page > 1) {
        setPage((current) => current - 1)
      } else {
        setReload((value) => value + 1)
      }
    } catch (requestError) {
      setDeleteError(getApiErrorMessage(requestError, 'Could not delete this candidate.'))
    } finally {
      setDeleting(false)
    }
  }

  const hasFilters = Boolean(search.trim() || stage || jobId)

  return (
    <main className="dashboard app-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / CANDIDATES</p>
          <h1>Candidates</h1>
          <p className="page-subtitle">Keep track of people moving through your hiring pipeline.</p>
        </div>
        <button className="button button-primary" type="button" onClick={openCreateModal}>
          <Plus size={17} aria-hidden="true" />
          Add candidate
        </button>
      </div>

      {((error && candidates.length > 0) || jobsError) && (
        <div className="inline-error" role="alert">
          <span>{error || jobsError}</span>
          {error && (
            <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>
              Retry
            </button>
          )}
        </div>
      )}

      <section className="panel listing-panel">
        <div className="listing-toolbar candidate-toolbar">
          <SearchBar
            value={search}
            onChange={changeSearch}
            placeholder="Search name, email, skills..."
            label="Search candidates"
          />
          <label className="filter-field">
            <span>Stage</span>
            <select value={stage} onChange={(event) => changeStage(event.target.value)}>
              <option value="">All stages</option>
              {stages.map((candidateStage) => (
                <option value={candidateStage} key={candidateStage}>{candidateStage}</option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Job</span>
            <select value={jobId} onChange={(event) => changeJob(event.target.value)}>
              <option value="">All jobs</option>
              {jobs.map((job) => <option value={job._id} key={job._id}>{job.title}</option>)}
            </select>
          </label>
          <span className="result-count">
            {pagination ? `${pagination.total} ${pagination.total === 1 ? 'candidate' : 'candidates'}` : ''}
          </span>
        </div>

        {loading && candidates.length === 0 ? (
          <AsyncState type="loading" title="Loading candidates" message="Fetching your candidate list..." />
        ) : error && candidates.length === 0 ? (
          <AsyncState
            type="error"
            title="Unable to load candidates"
            message={error}
            onRetry={() => setReload((value) => value + 1)}
          />
        ) : !loading && candidates.length === 0 ? (
          <AsyncState
            type="empty"
            title={hasFilters ? 'No matching candidates' : 'No candidates yet'}
            message={hasFilters ? 'Try changing your search or filters.' : 'Add a candidate to start tracking their progress.'}
            action={!hasFilters && (
              <button className="button button-primary" type="button" onClick={openCreateModal}>
                <Plus size={16} aria-hidden="true" /> Add a candidate
              </button>
            )}
          />
        ) : (
          <>
            {loading && <p className="refreshing-note">Refreshing candidates...</p>}
            <CandidateTable
              candidates={candidates}
              jobs={jobs}
              updatingId={updatingId}
              onEdit={(candidate) => {
                setEditingCandidate(candidate)
                setFormError('')
              }}
              onDelete={(candidate) => {
                setDeletingCandidate(candidate)
                setDeleteError('')
              }}
              onStageChange={updateStage}
            />
            {pagination && (
              <div className="pagination-bar">
                <span>
                  Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
                </span>
                <div className="pagination-actions">
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={page >= pagination.totalPages || loading}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {jobsLoading && <p className="refreshing-note">Loading job filter options...</p>}
      </section>

      {editingCandidate && (
        <CandidateFormModal
          key={editingCandidate._id || 'new'}
          candidate={editingCandidate._id ? editingCandidate : null}
          jobs={jobs}
          error={formError}
          busy={saving}
          onClose={() => {
            if (!saving) setEditingCandidate(null)
          }}
          onSubmit={saveCandidate}
        />
      )}

      {deletingCandidate && (
        <ConfirmDialog
          title="Delete candidate?"
          message={`Delete ${deletingCandidate.name}? This cannot be undone.`}
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) setDeletingCandidate(null)
          }}
          onConfirm={confirmDelete}
        />
      )}
    </main>
  )
}

export default Candidates
