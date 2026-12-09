import Candidate from '../models/Candidate.js'
import asyncHandler from '../middleware/asyncHandler.js'
import HttpError from '../utils/HttpError.js'
import {
  MAX_IMPORT_ROWS,
  parseCandidateCsv,
  validateCandidateImportRows,
} from '../services/candidateImportService.js'

const saveConcurrency = 10

export const previewCandidateImport = asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'A CSV file is required in the file field')

  const rows = await validateCandidateImportRows(parseCandidateCsv(req.file.buffer))
  const validRows = rows.filter((row) => row.errors.length === 0).length

  res.status(200).json({
    success: true,
    message: 'Candidate CSV preview generated',
    data: {
      totalRows: rows.length,
      validRows,
      invalidRows: rows.length - validRows,
      rows,
    },
  })
})

function getSubmittedRows(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object')
  }
  if (!Array.isArray(body.records) || body.records.length === 0) {
    throw new HttpError(400, 'records must be a non-empty array')
  }
  if (body.records.length > MAX_IMPORT_ROWS) {
    throw new HttpError(413, `Cannot import more than ${MAX_IMPORT_ROWS} candidate rows`)
  }

  return body.records.map((record, index) => {
    const fallbackRowNumber = index + 2
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return {
        rowNumber: fallbackRowNumber,
        values: null,
        errors: ['Each record must contain normalizedData'],
      }
    }

    const rowNumber = Number.isSafeInteger(record.rowNumber) && record.rowNumber > 1
      ? record.rowNumber
      : fallbackRowNumber

    return {
      rowNumber,
      values: record.normalizedData,
      errors: record.rowNumber === undefined
        || (Number.isSafeInteger(record.rowNumber) && record.rowNumber > 1)
        ? []
        : ['rowNumber must be a positive CSV row number'],
    }
  })
}

function validationMessages(error) {
  if (error?.name === 'ValidationError') {
    return Object.values(error.errors || {}).map(({ path, message }) => `${path}: ${message}`)
  }
  if (error?.name === 'CastError') return [`${error.path}: invalid value`]
  return []
}

function isDuplicateEmailError(error) {
  return error?.code === 11000
    && (error.keyPattern?.email !== undefined || error.keyValue?.email !== undefined)
}

async function saveImportRows(rows) {
  const results = rows.map((row) => ({
    rowNumber: row.rowNumber,
    status: row.errors.length === 0 ? 'pending' : 'invalid',
    candidateId: null,
    errors: [...row.errors],
    warnings: [...row.warnings],
  }))
  const pendingIndexes = results
    .map((result, index) => result.status === 'pending' ? index : -1)
    .filter((index) => index >= 0)
  let nextIndex = 0

  async function saveNext() {
    while (nextIndex < pendingIndexes.length) {
      const resultIndex = pendingIndexes[nextIndex]
      nextIndex += 1
      const result = results[resultIndex]

      try {
        const candidate = new Candidate(rows[resultIndex].normalizedData)
        const savedCandidate = await candidate.save()
        result.status = 'imported'
        result.candidateId = String(savedCandidate._id)
      } catch (error) {
        const messages = validationMessages(error)
        if (messages.length > 0) {
          result.status = 'invalid'
          result.errors.push(...messages)
        } else if (isDuplicateEmailError(error)) {
          result.status = 'invalid'
          result.errors.push('Email already exists in MongoDB')
        } else {
          console.error('Candidate CSV import save failed', {
            rowNumber: result.rowNumber,
            errorName: typeof error?.name === 'string' ? error.name : 'Error',
            errorCode: typeof error?.code === 'string' || typeof error?.code === 'number'
              ? error.code
              : undefined,
          })
          result.status = 'failed'
          result.errors.push('Could not save this candidate because of a server error')
        }
      }
    }
  }

  const workerCount = Math.min(saveConcurrency, pendingIndexes.length)
  await Promise.all(Array.from({ length: workerCount }, () => saveNext()))
  return results
}

export const confirmCandidateImport = asyncHandler(async (req, res) => {
  const rows = await validateCandidateImportRows(getSubmittedRows(req.body), {
    rejectUnknownFields: true,
  })
  const results = await saveImportRows(rows)
  const importedRows = results.filter((row) => row.status === 'imported').length
  const invalidRows = results.filter((row) => row.status === 'invalid').length
  const failedRows = results.filter((row) => row.status === 'failed').length
  const hasServerFailures = failedRows > 0

  res.status(hasServerFailures ? 500 : 200).json({
    success: !hasServerFailures,
    message: hasServerFailures
      ? 'Candidate import completed with server errors'
      : 'Candidate import processed',
    data: {
      totalRows: rows.length,
      importedRows,
      invalidRows,
      failedRows,
      rows: results,
    },
  })
})
