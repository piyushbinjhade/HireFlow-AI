import { Pencil, Trash2 } from 'lucide-react'
import StageBadge from './StageBadge.jsx'

const stages = ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected']

function formatExperience(value) {
  if (value === 0) return 'Entry level'
  if (value === undefined || value === null) return '—'
  return `${value} ${value === 1 ? 'year' : 'years'}`
}

function CandidateTable({
  candidates,
  jobs,
  updatingId,
  onEdit,
  onDelete,
  onStageChange,
}) {
  const jobTitles = new Map(jobs.map((job) => [job._id, job.title]))

  return (
    <div className="table-scroll">
      <table className="data-table candidates-table">
        <thead>
          <tr>
            <th>Candidate</th>
            <th>Job</th>
            <th>Experience</th>
            <th>Skills</th>
            <th>Stage</th>
            <th><span className="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => (
            <tr key={candidate._id}>
              <td>
                <div className="candidate-cell">
                  <span className="candidate-avatar" aria-hidden="true">
                    {candidate.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                  </span>
                  <span className="candidate-cell-copy">
                    <strong>{candidate.name}</strong>
                    <small>{candidate.email}</small>
                  </span>
                </div>
              </td>
              <td>{jobTitles.get(candidate.jobId) || 'Unassigned'}</td>
              <td>{formatExperience(candidate.experience)}</td>
              <td>
                <div className="skill-list">
                  {(candidate.skills || []).slice(0, 3).map((skill) => (
                    <span className="skill-chip" key={skill}>{skill}</span>
                  ))}
                  {(candidate.skills || []).length === 0 && <span className="table-muted">—</span>}
                  {(candidate.skills || []).length > 3 && (
                    <span className="skill-overflow">+{candidate.skills.length - 3}</span>
                  )}
                </div>
              </td>
              <td>
                <div className="candidate-stage-control">
                  <StageBadge stage={candidate.stage} />
                  <select
                    className="stage-select"
                    aria-label={`Change ${candidate.name}'s stage`}
                    value={candidate.stage}
                    disabled={updatingId === candidate._id}
                    onChange={(event) => onStageChange(candidate, event.target.value)}
                  >
                    {stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
                  </select>
                </div>
              </td>
              <td>
                <div className="row-actions">
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`Edit ${candidate.name}`}
                    onClick={() => onEdit(candidate)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    className="icon-button action-danger"
                    type="button"
                    aria-label={`Delete ${candidate.name}`}
                    onClick={() => onDelete(candidate)}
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
  )
}

export default CandidateTable
