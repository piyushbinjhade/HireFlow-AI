import { useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  LoaderCircle,
  Upload,
} from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import AsyncState from '../components/AsyncState.jsx'

const maxFileSize = 2 * 1024 * 1024
const templateCsv = [
  'name,email,phone,skills,experience,currentCompany,noticePeriod,jobId',
  '"  Maya   Chen  ",maya.chen@example.com,"+1 (555) 010-2040"," React, Node.js ; MongoDB ",2," Northstar   Labs ",14,',
  '  Jordan Rivera  ,jordan.rivera@example.com,555-010-2041," TypeScript ; React ",,Brightside   Studio,,',
].join('\r\n')

function downloadTemplate() {
  const blob = new Blob([templateCsv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'hireflow-candidates-sample.csv'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function displayValue(value) {
  return value === undefined || value === null || value === '' ? '—' : value
}

function CandidateImport() {
  const [selectedFile, setSelectedFile] = useState(null)
  const [fileError, setFileError] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const [importResult, setImportResult] = useState(null)
  const [dragging, setDragging] = useState(false)

  function chooseFile(file) {
    if (!file) return
    setPreview(null)
    setImportResult(null)
    setPreviewError('')
    setImportError('')

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setSelectedFile(null)
      setFileError('Choose a file with the .csv extension.')
      return
    }
    if (file.size > maxFileSize) {
      setSelectedFile(null)
      setFileError('CSV files must be 2 MB or smaller.')
      return
    }

    setSelectedFile(file)
    setFileError('')
  }

  function handleFileChange(event) {
    chooseFile(event.target.files?.[0])
    event.target.value = ''
  }

  function handleDrop(event) {
    event.preventDefault()
    setDragging(false)
    if (importing || previewLoading) return
    if (event.dataTransfer.files.length !== 1) {
      setFileError('Drop one CSV file at a time.')
      return
    }
    chooseFile(event.dataTransfer.files[0])
  }

  async function reviewFile() {
    if (!selectedFile) return
    setPreviewLoading(true)
    setPreview(null)
    setPreviewError('')
    setImportResult(null)
    setImportError('')
    const formData = new FormData()
    formData.append('file', selectedFile)

    try {
      const response = await apiClient.post('/candidates/import/preview', formData)
      setPreview(response.data.data)
    } catch (error) {
      setPreviewError(getApiErrorMessage(error, 'Could not preview this CSV file.'))
    } finally {
      setPreviewLoading(false)
    }
  }

  async function confirmImport() {
    if (!preview || !preview.rows || importing || importResult) return
    const records = preview.rows
      .filter((row) => row.errors.length === 0)
      .map(({ rowNumber, normalizedData }) => ({ rowNumber, normalizedData }))
    if (records.length === 0) return

    setImporting(true)
    setImportError('')
    try {
      const response = await apiClient.post('/candidates/import/confirm', { records })
      setImportResult(response.data.data)
    } catch (error) {
      const partialResult = error.response?.data?.data
      if (partialResult?.rows) setImportResult(partialResult)
      setImportError(getApiErrorMessage(error, 'Could not complete the candidate import.'))
    } finally {
      setImporting(false)
    }
  }

  const validCount = preview?.validRows ?? 0
  const rowResults = new Map((importResult?.rows ?? []).map((row) => [row.rowNumber, row]))
  const busy = previewLoading || importing

  return (
    <main className="dashboard app-page import-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / CANDIDATES</p>
          <h1>Import candidates</h1>
          <p className="page-subtitle">Review a CSV file and validate every row before adding candidates.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={downloadTemplate}>
          <Download size={16} aria-hidden="true" />
          Download sample CSV
        </button>
      </div>

      <div className="import-intro-grid">
        <section className="panel import-upload-panel" aria-labelledby="upload-csv-title">
          <div className="import-section-heading">
            <div className="import-section-icon"><Upload size={18} aria-hidden="true" /></div>
            <div>
              <h2 id="upload-csv-title">Upload a CSV file</h2>
              <p>Files are checked by the API and are not stored.</p>
            </div>
          </div>

          <label
            className={`csv-dropzone${dragging ? ' csv-dropzone-active' : ''}${busy ? ' csv-dropzone-disabled' : ''}`}
            htmlFor="candidate-csv-file"
            aria-disabled={busy}
            onDragOver={(event) => {
              event.preventDefault()
              if (!busy) setDragging(true)
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false)
            }}
            onDrop={handleDrop}
          >
            <input
              id="candidate-csv-file"
              className="visually-hidden"
              type="file"
              accept=".csv,text/csv"
              aria-label="Choose a candidate CSV file"
              disabled={busy}
              onChange={handleFileChange}
            />
            <span className="csv-dropzone-icon">
              <FileSpreadsheet size={22} aria-hidden="true" />
            </span>
            <strong>{selectedFile ? selectedFile.name : 'Drop your CSV file here'}</strong>
            <span>{selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB` : 'or choose a file from your computer'}</span>
            <span className="button button-secondary csv-browse-label">
              Browse files
            </span>
            <small>CSV only · 2 MB maximum</small>
          </label>

          {fileError && <p className="import-inline-error" role="alert">{fileError}</p>}

          <div className="import-upload-actions">
            {selectedFile && (
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedFile(null)
                  setPreview(null)
                  setPreviewError('')
                  setImportResult(null)
                  setImportError('')
                }}
              >
                Clear file
              </button>
            )}
            <button
              className="button button-primary"
              type="button"
              disabled={!selectedFile || busy}
              onClick={reviewFile}
            >
              {previewLoading ? <LoaderCircle size={16} className="spin-icon" aria-hidden="true" /> : <FileUp size={16} aria-hidden="true" />}
              {previewLoading ? 'Checking file...' : 'Preview CSV'}
            </button>
          </div>
        </section>

        <aside className="panel import-guidance">
          <div className="import-section-heading">
            <div className="import-section-icon import-guidance-icon"><AlertCircle size={18} aria-hidden="true" /></div>
            <div>
              <h2>Before you import</h2>
              <p>Use the supported columns so the API can validate each candidate.</p>
            </div>
          </div>
          <ul>
            <li><strong>Required:</strong> name and email</li>
            <li><strong>Optional:</strong> phone, skills, experience, currentCompany, noticePeriod, jobId</li>
            <li>jobId is optional; candidates can be imported without assigning them to a job. If supplied, it must belong to an existing job.</li>
            <li>Separate multiple skills with commas or semicolons.</li>
            <li>Review validation errors and warnings before importing.</li>
          </ul>
          <p className="import-review-note">
            <CheckCircle2 size={15} aria-hidden="true" />
            Nothing is added until you confirm the reviewed rows.
          </p>
        </aside>
      </div>

      {importError && (
        <div className="inline-error import-operation-error" role="alert">
          <span>{importError}</span>
        </div>
      )}

      <section className="panel import-preview-panel" aria-labelledby="preview-title">
        <div className="panel-heading import-preview-heading">
          <div>
            <h2 id="preview-title">Review candidate rows</h2>
            <p>Only rows marked valid will be sent for import.</p>
          </div>
          {preview && preview.rows.length > 0 && (
            <div className="import-preview-actions">
              <span className="import-valid-count">
                <CheckCircle2 size={15} aria-hidden="true" />
                {validCount} valid
              </span>
              <button
                className="button button-primary"
                type="button"
                disabled={validCount === 0 || busy || Boolean(importResult)}
                onClick={confirmImport}
              >
                {importing ? 'Importing...' : importResult ? 'Import complete' : `Import ${validCount} valid ${validCount === 1 ? 'candidate' : 'candidates'}`}
              </button>
            </div>
          )}
        </div>

        {previewLoading ? (
          <AsyncState type="loading" title="Checking your CSV" message="Validating rows and checking existing candidates..." />
        ) : previewError && !preview ? (
          <AsyncState
            type="error"
            title="Could not preview this file"
            message={previewError}
            onRetry={selectedFile ? reviewFile : undefined}
          />
        ) : !preview ? (
          <AsyncState
            type="empty"
            title="No preview yet"
            message="Select a CSV file, then choose Preview CSV to review its rows."
          />
        ) : preview.rows.length === 0 ? (
          <AsyncState
            type="empty"
            title="No candidate rows found"
            message="This file has a valid header but no candidate records to review."
          />
        ) : (
          <>
            <div className="import-summary" aria-live="polite">
              <span><strong>{preview.totalRows}</strong> total rows</span>
              <span className="summary-valid"><strong>{preview.validRows}</strong> valid</span>
              <span className="summary-invalid"><strong>{preview.invalidRows}</strong> invalid</span>
            </div>

            {importResult && (
              <div className={`import-result-banner${importError ? ' import-result-warning' : ''}`} role="status">
                <CheckCircle2 size={19} aria-hidden="true" />
                <div>
                  <strong>
                    {importResult.importedRows} imported
                    {importResult.invalidRows > 0 && ` · ${importResult.invalidRows} invalid`}
                    {importResult.failedRows > 0 && ` · ${importResult.failedRows} failed`}
                  </strong>
                  <p>
                    {importError
                      ? 'Some rows could not be saved. Review row-level feedback below.'
                      : 'Import processing is complete. Review any rows that were not imported.'}
                  </p>
                </div>
              </div>
            )}

            <div className="table-scroll import-table-scroll">
              <table className="data-table import-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Candidate name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Skills</th>
                    <th>Experience</th>
                    <th>Notice</th>
                    <th>Job ID</th>
                    <th>Validation status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => {
                    const rowResult = rowResults.get(row.rowNumber)
                    const status = rowResult?.status
                      || (row.errors.length > 0 ? 'invalid' : 'valid')
                    const rowErrors = rowResult?.errors?.length ? rowResult.errors : row.errors
                    const rowWarnings = rowResult?.warnings?.length ? rowResult.warnings : row.warnings
                    const candidateName = displayValue(row.normalizedData.name)
                    const candidateEmail = displayValue(row.normalizedData.email)

                    return (
                      <tr className={status === 'invalid' || status === 'failed' ? 'import-row-invalid' : ''} key={row.rowNumber}>
                        <td className="import-row-number">{row.rowNumber}</td>
                        <td className="import-name-cell">{candidateName}</td>
                        <td className="import-email-cell">{candidateEmail}</td>
                        <td>{displayValue(row.normalizedData.phone)}</td>
                        <td className="import-skills-cell">
                          {row.normalizedData.skills?.length ? row.normalizedData.skills.join(', ') : '—'}
                        </td>
                        <td>{displayValue(row.normalizedData.experience)}</td>
                        <td>
                          {row.normalizedData.noticePeriod === undefined
                            ? '—'
                            : `${row.normalizedData.noticePeriod} days`}
                        </td>
                        <td>{displayValue(row.normalizedData.jobId)}</td>
                        <td>
                          <div className={`import-status import-status-${status}`}>
                            {status === 'valid' || status === 'imported'
                              ? <CheckCircle2 size={14} aria-hidden="true" />
                              : <AlertCircle size={14} aria-hidden="true" />}
                            <span>{status === 'valid' ? 'Valid' : status === 'imported' ? 'Imported' : status}</span>
                          </div>
                          {(rowErrors.length > 0 || rowWarnings.length > 0) && (
                            <ul className="import-row-feedback">
                              {rowErrors.map((message, index) => (
                                <li className="feedback-error" key={`error-${index}`}>{message}</li>
                              ))}
                              {rowWarnings.map((message, index) => (
                                <li className="feedback-warning" key={`warning-${index}`}>{message}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  )
}

export default CandidateImport
