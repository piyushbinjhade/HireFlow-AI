import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  FileUp,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import apiClient, { getApiErrorMessage } from '../api/apiClient.js'
import AsyncState from '../components/AsyncState.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import './Documents.css'

const maxFileSize = 5 * 1024 * 1024
const pageSize = 20
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatFileSize(size) {
  if (!Number.isFinite(size) || size < 0) return 'Size unavailable'
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : dateFormatter.format(date)
}

function Documents() {
  const [documents, setDocuments] = useState([])
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 })
  const [page, setPage] = useState(1)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [selectedFile, setSelectedFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [notice, setNotice] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const loadDocuments = useCallback(async (requestedPage, signal) => {
    setListLoading(true)
    setListError('')

    try {
      const response = await apiClient.get('/documents', {
        params: { page: requestedPage, limit: pageSize },
        signal,
      })
      const result = response.data?.data
      if (!Array.isArray(result?.documents)) {
        setListError('The API returned an invalid document list.')
        return
      }

      setDocuments(result.documents)
      setPagination(result.pagination || {
        page: requestedPage,
        limit: pageSize,
        total: result.documents.length,
        totalPages: 1,
      })
    } catch (error) {
      if (!signal?.aborted) {
        setListError(getApiErrorMessage(error, 'Could not load documents.'))
      }
    } finally {
      if (!signal?.aborted) setListLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function refreshDocuments() {
      await loadDocuments(page, controller.signal)
    }

    refreshDocuments()
    return () => controller.abort()
  }, [loadDocuments, page])

  function chooseFile(file) {
    if (!file) return
    setNotice(null)
    setFileError('')

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setSelectedFile(null)
      setFileError('Choose a file with the .pdf extension.')
      return
    }
    if (file.type && file.type.toLowerCase() !== 'application/pdf') {
      setSelectedFile(null)
      setFileError('The selected file must be a PDF.')
      return
    }
    if (file.size > maxFileSize) {
      setSelectedFile(null)
      setFileError('PDF files must be 5 MB or smaller.')
      return
    }

    setSelectedFile(file)
  }

  function handleDrop(event) {
    event.preventDefault()
    setDragging(false)
    if (uploading) return
    if (event.dataTransfer.files.length !== 1) {
      setSelectedFile(null)
      setFileError('Drop one PDF file at a time.')
      return
    }
    chooseFile(event.dataTransfer.files[0])
  }

  async function uploadDocument() {
    if (!selectedFile || uploading) return
    const formData = new FormData()
    formData.append('file', selectedFile)
    setUploading(true)
    setUploadProgress(0)
    setNotice(null)
    setFileError('')

    try {
      const response = await apiClient.post('/documents/upload', formData, {
        timeout: 60000,
        onUploadProgress: (event) => {
          if (event.total) {
            setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
          }
        },
      })
      const result = response.data?.data
      const filename = result?.document?.originalName || selectedFile.name
      const chunkCount = Number.isSafeInteger(result?.chunkCount) ? result.chunkCount : null
      setNotice({
        type: 'success',
        message: chunkCount === null
          ? `${filename} was uploaded and processed successfully.`
          : `${filename} was processed into ${chunkCount} searchable passages.`,
      })
      setSelectedFile(null)
      if (page !== 1) {
        setPage(1)
      } else {
        await loadDocuments(1)
      }
    } catch (error) {
      setNotice({
        type: 'error',
        message: getApiErrorMessage(error, 'Could not upload this PDF.'),
      })
    } finally {
      setUploading(false)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError('')
    setNotice(null)

    try {
      await apiClient.delete(`/documents/${deleteTarget._id}`)
      setNotice({
        type: 'success',
        message: `${deleteTarget.originalName || deleteTarget.filename} and its extracted passages were deleted.`,
      })
      setDeleteTarget(null)
      if (documents.length === 1 && page > 1) {
        setPage((currentPage) => currentPage - 1)
      } else {
        await loadDocuments(page)
      }
    } catch (error) {
      setDeleteError(getApiErrorMessage(error, 'Could not delete this document.'))
    } finally {
      setDeleting(false)
    }
  }

  const busy = listLoading || uploading

  return (
    <main className="dashboard app-page documents-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / KNOWLEDGE</p>
          <h1>Documents</h1>
          <p className="page-subtitle">Upload policy PDFs for searchable, page-cited answers in the AI assistant.</p>
        </div>
        <span className="documents-secure-label">
          <ShieldCheck size={15} aria-hidden="true" />
          PDF content is validated by the API
        </span>
      </div>

      <div className="documents-intro-grid">
        <section className="panel documents-upload-panel" aria-labelledby="documents-upload-title">
          <div className="documents-section-heading">
            <span className="documents-section-icon" aria-hidden="true">
              <Upload size={18} />
            </span>
            <div>
              <h2 id="documents-upload-title">Upload a policy PDF</h2>
              <p>Drop a file here or choose one from your computer.</p>
            </div>
          </div>

          <label
            className={`documents-dropzone${dragging ? ' documents-dropzone-active' : ''}${uploading ? ' documents-dropzone-disabled' : ''}`}
            htmlFor="policy-pdf-file"
            onDragOver={(event) => {
              event.preventDefault()
              if (!uploading) setDragging(true)
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false)
            }}
            onDrop={handleDrop}
          >
            <input
              id="policy-pdf-file"
              className="visually-hidden"
              type="file"
              accept=".pdf,application/pdf"
              aria-label="Choose a policy PDF"
              disabled={uploading}
              onChange={(event) => {
                chooseFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
            <span className="documents-dropzone-icon" aria-hidden="true">
              <FileText size={23} />
            </span>
            <strong>{selectedFile ? selectedFile.name : 'Drop your PDF here'}</strong>
            <span>{selectedFile ? formatFileSize(selectedFile.size) : 'or browse files on your device'}</span>
            <span className="button button-secondary documents-browse-button">Browse files</span>
            <small>PDF only · 5 MB maximum</small>
          </label>

          {fileError && <p className="documents-inline-error" role="alert">{fileError}</p>}

          {uploading && (
            <div className="documents-progress" role="status">
              <div className="documents-progress-label">
                <span>{uploadProgress >= 100 ? 'PDF received; extracting text...' : 'Uploading PDF...'}</span>
                <span>{uploadProgress}%</span>
              </div>
              <div
                className="documents-progress-track"
                role="progressbar"
                aria-label="PDF upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress}
              >
                <span style={{ width: `${uploadProgress}%` }} />
              </div>
            </div>
          )}

          <div className="documents-upload-actions">
            {selectedFile && (
              <button
                className="text-button"
                type="button"
                disabled={uploading}
                onClick={() => {
                  setSelectedFile(null)
                  setFileError('')
                }}
              >
                Clear file
              </button>
            )}
            <button
              className="button button-primary"
              type="button"
              disabled={!selectedFile || uploading}
              onClick={uploadDocument}
            >
              {uploading
                ? <LoaderCircle size={16} className="spin-icon" aria-hidden="true" />
                : <FileUp size={16} aria-hidden="true" />}
              {uploading ? 'Processing PDF...' : 'Upload document'}
            </button>
          </div>
        </section>

        <aside className="panel documents-guidance">
          <div className="documents-section-heading">
            <span className="documents-section-icon documents-guidance-icon" aria-hidden="true">
              <AlertCircle size={18} />
            </span>
            <div>
              <h2>Document requirements</h2>
              <p>Keep uploads safe and useful for grounded answers.</p>
            </div>
          </div>
          <ul>
            <li>One PDF at a time, up to 5 MB.</li>
            <li>PDF must contain extractable text; scanned image-only PDFs are not supported.</li>
            <li>Uploaded PDF bytes are not retained; extracted passages and document details are stored.</li>
          </ul>
          <p className="documents-guidance-note">
            <ShieldCheck size={15} aria-hidden="true" />
            The assistant cites retrieved filename, page, and passage reference.
          </p>
        </aside>
      </div>

      {notice && (
        <div className={`documents-notice documents-notice-${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>
          {notice.type === 'success'
            ? <CheckCircle2 size={17} aria-hidden="true" />
            : <AlertCircle size={17} aria-hidden="true" />}
          <span>{notice.message}</span>
        </div>
      )}

      <section className="panel documents-list-panel" aria-labelledby="documents-list-title">
        <div className="panel-heading documents-list-heading">
          <div>
            <h2 id="documents-list-title">Uploaded documents</h2>
            <p>{pagination.total} {pagination.total === 1 ? 'document' : 'documents'} in your workspace</p>
          </div>
          <button
            className="button button-secondary"
            type="button"
            disabled={listLoading}
            onClick={() => loadDocuments(page)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        </div>

        {listError && documents.length > 0 && (
          <div className="inline-error documents-list-error" role="alert">
            <span>{listError}</span>
            <button className="text-button" type="button" onClick={() => loadDocuments(page)}>
              Try again
            </button>
          </div>
        )}

        {listLoading && documents.length === 0 ? (
          <AsyncState type="loading" title="Loading documents" message="Retrieving uploaded PDF details..." />
        ) : listError && documents.length === 0 ? (
          <AsyncState type="error" title="Could not load documents" message={listError} onRetry={() => loadDocuments(page)} />
        ) : documents.length === 0 ? (
          <AsyncState
            type="empty"
            title="No documents uploaded"
            message="Upload a policy PDF to make its text available to the AI assistant."
          />
        ) : (
          <>
            <div className="table-scroll documents-table-scroll">
              <table className="data-table documents-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Uploaded</th>
                    <th>Processing status</th>
                    <th><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((document) => {
                    const status = ['processing', 'completed', 'failed'].includes(document.processingStatus)
                      ? document.processingStatus
                      : 'unknown'

                    return (
                      <tr key={document._id}>
                        <td>
                          <div className="table-primary-cell documents-primary-cell">
                            <span className="table-icon documents-table-icon" aria-hidden="true">
                              <FileText size={17} />
                            </span>
                            <span>
                              <strong>{document.originalName || document.filename || 'Untitled PDF'}</strong>
                              <small>{formatFileSize(document.size)}</small>
                            </span>
                          </div>
                        </td>
                        <td>{formatDate(document.uploadedAt)}</td>
                        <td>
                          <span className={`documents-status documents-status-${status}`}>
                            <span aria-hidden="true" />
                            {status === 'unknown' ? 'Unknown' : status}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="icon-button action-danger"
                              type="button"
                              aria-label={`Delete ${document.originalName || document.filename || 'document'}`}
                              disabled={busy}
                              onClick={() => {
                                setDeleteTarget(document)
                                setDeleteError('')
                              }}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {pagination.totalPages > 1 && (
              <div className="documents-pagination">
                <span>Page {pagination.page} of {pagination.totalPages}</span>
                <div>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={page <= 1 || listLoading}
                    onClick={() => setPage((currentPage) => currentPage - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={page >= pagination.totalPages || listLoading}
                    onClick={() => setPage((currentPage) => currentPage + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {deleteTarget && (
        <ConfirmDialog
          title="Delete document?"
          message={`Delete ${deleteTarget.originalName || deleteTarget.filename}? Its extracted passages will also be removed.`}
          confirmLabel="Delete document"
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) {
              setDeleteTarget(null)
              setDeleteError('')
            }
          }}
          onConfirm={confirmDelete}
        />
      )}
    </main>
  )
}

export default Documents
