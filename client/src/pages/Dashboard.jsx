import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CircleCheck,
  UsersRound,
  Video,
} from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import AsyncState from '../components/AsyncState.jsx'

const metricCards = [
  { key: 'totalJobs', label: 'Total jobs', Icon: BriefcaseBusiness, tone: 'violet' },
  { key: 'openJobs', label: 'Open jobs', Icon: BriefcaseBusiness, tone: 'blue' },
  { key: 'totalCandidates', label: 'Candidates', Icon: UsersRound, tone: 'amber' },
  { key: 'interviews', label: 'Interviews', Icon: Video, tone: 'rose' },
  { key: 'hired', label: 'Hired', Icon: CircleCheck, tone: 'green' },
]

function Dashboard() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadStats() {
      setLoading(true)
      setError('')

      try {
        const response = await apiClient.get('/dashboard/stats', {
          signal: controller.signal,
        })
        setStats(response.data.data)
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(getApiErrorMessage(requestError, 'Could not load dashboard statistics.'))
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadStats()
    return () => controller.abort()
  }, [reload])

  const hasActivity = stats && (stats.totalJobs > 0 || stats.totalCandidates > 0)
  const stageCounts = Object.entries(stats?.candidatesByStage ?? {})
  const highestStageCount = Math.max(0, ...stageCounts.map(([, count]) => count))

  return (
    <main className="dashboard app-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">OVERVIEW</p>
          <h1>Your hiring, at a glance.</h1>
          <p className="page-subtitle">A live view of jobs and candidates in your workspace.</p>
        </div>
        <span className="live-data-note">Live workspace data</span>
      </div>

      {error && (
        <div className="inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>
            Retry
          </button>
        </div>
      )}

      {loading && !stats ? (
        <AsyncState type="loading" title="Loading dashboard" message="Fetching the latest hiring data..." />
      ) : !stats ? null : (
        <>
          {!hasActivity && (
            <div className="dashboard-empty-banner">
              <div>
                <strong>Your workspace is ready for its first hire.</strong>
                <p>Create a job or add a candidate to start seeing hiring activity here.</p>
              </div>
              <Link className="button button-primary" to="/jobs">
                Explore jobs <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          )}

          <section className="metrics-grid dashboard-metrics-grid" aria-label="Hiring statistics">
            {metricCards.map(({ key, label, Icon, tone }) => (
              <article className="metric-card" key={key}>
                <div className={`metric-icon ${tone}`}>
                  <Icon size={19} aria-hidden="true" />
                </div>
                <p className="metric-label">{label}</p>
                <div className="metric-value-row">
                  <strong>{stats[key]}</strong>
                </div>
              </article>
            ))}
          </section>

          <section className="panel dashboard-pipeline" aria-labelledby="stage-breakdown-title">
            <div className="panel-heading">
              <div>
                <h2 id="stage-breakdown-title">Candidate stages</h2>
                <p>Current candidate distribution across your hiring pipeline</p>
              </div>
              <Link className="text-button" to="/candidates">
                View candidates <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {stageCounts.length === 0 || highestStageCount === 0 ? (
              <p className="pipeline-empty">Candidate stage counts will appear here as candidates are added.</p>
            ) : (
              <div className="dashboard-stage-list">
                {stageCounts.map(([stage, count]) => (
                  <div className="dashboard-stage-row" key={stage}>
                    <div className="dashboard-stage-label">
                      <span>{stage}</span>
                      <strong>{count}</strong>
                    </div>
                    <div className="progress-track">
                      <span
                        className={`progress-fill stage-fill-${stage.toLowerCase()}`}
                        style={{ width: `${(count / highestStageCount) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}

export default Dashboard
