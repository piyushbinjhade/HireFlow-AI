import mongoose from 'mongoose'
import { parse } from 'csv-parse/sync'
import Candidate from '../models/Candidate.js'
import Job from '../models/Job.js'
import HttpError from '../utils/HttpError.js'

export const MAX_IMPORT_ROWS = 5000

const maxCsvBytes = 2 * 1024 * 1024
const supportedFields = new Set([
  'name',
  'email',
  'phone',
  'skills',
  'experience',
  'currentCompany',
  'noticePeriod',
  'jobId',
])
const supportedFieldNames = new Map(
  [...supportedFields].map((field) => [field.toLowerCase(), field]),
)
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const numberPattern = /^(?:\d+(?:\.\d+)?|\.\d+)$/

function normalizeWhitespace(value) {
  return value.replace(/\s+/g, ' ').trim()
}

function parseCsv(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new HttpError(400, 'The uploaded CSV file is empty')
  }

  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    throw new HttpError(400, 'CSV files must contain valid UTF-8 text')
  }

  let records
  try {
    records = parse(text, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      max_record_size: maxCsvBytes,
    })
  } catch (error) {
    throw new HttpError(400, 'CSV is malformed or contains an invalid record', {
      line: Number.isSafeInteger(error.lines) ? error.lines : null,
    })
  }

  if (records.length === 0) {
    throw new HttpError(400, 'CSV must include a header row')
  }

  const normalizedHeaders = records[0].map((header) => normalizeWhitespace(header).toLowerCase())
  if (normalizedHeaders.some((header) => !header)) {
    throw new HttpError(400, 'CSV headers cannot be empty')
  }
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) {
    throw new HttpError(400, 'CSV headers must not contain duplicates')
  }

  const unsupportedHeaders = normalizedHeaders.filter((header) => !supportedFieldNames.has(header))
  if (unsupportedHeaders.length > 0) {
    throw new HttpError(400, `Unsupported CSV column(s): ${unsupportedHeaders.join(', ')}`)
  }
  const headers = normalizedHeaders.map((header) => supportedFieldNames.get(header))

  for (const requiredHeader of ['name', 'email']) {
    if (!headers.includes(requiredHeader)) {
      throw new HttpError(400, `CSV must include the ${requiredHeader} column`)
    }
  }

  const rows = []
  for (let recordIndex = 1; recordIndex < records.length; recordIndex += 1) {
    const record = records[recordIndex]
    if (record.every((value) => normalizeWhitespace(value) === '')) continue

    const values = {}
    headers.forEach((header, columnIndex) => {
      values[header] = record[columnIndex] ?? ''
    })

    rows.push({
      rowNumber: recordIndex + 1,
      values,
      errors: record.length > headers.length
        ? ['Row contains more values than the header defines']
        : [],
    })

    if (rows.length > MAX_IMPORT_ROWS) {
      throw new HttpError(413, `CSV cannot contain more than ${MAX_IMPORT_ROWS} candidate rows`)
    }
  }

  return rows
}

function readTextField(values, field, errors) {
  const value = values[field]
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') {
    errors.push(`${field} must be a string`)
    return ''
  }

  return normalizeWhitespace(value)
}

function parseNumberField(value, field, { integer = false, defaultValue } = {}) {
  if (value === undefined || value === null || value === '') {
    return { value: defaultValue, isBlank: true }
  }

  let parsedValue
  if (typeof value === 'number') {
    parsedValue = value
  } else if (typeof value === 'string') {
    const normalizedValue = normalizeWhitespace(value)
    if (!normalizedValue) return { value: defaultValue, isBlank: true }
    if (!numberPattern.test(normalizedValue)) {
      return { error: `${field} must be a non-negative ${integer ? 'whole number' : 'number'}` }
    }
    parsedValue = Number(normalizedValue)
  } else {
    return { error: `${field} must be a non-negative ${integer ? 'whole number' : 'number'}` }
  }

  const validNumber = Number.isFinite(parsedValue)
    && parsedValue <= Number.MAX_SAFE_INTEGER
    && parsedValue >= 0
    && (!integer || Number.isSafeInteger(parsedValue))
  if (!validNumber) {
    return { error: `${field} must be a non-negative ${integer ? 'whole number' : 'number'}` }
  }

  return { value: parsedValue, isBlank: false }
}

function normalizeSkills(value, errors) {
  if (value === undefined || value === null || value === '') return []

  if (Array.isArray(value)) {
    if (!value.every((skill) => typeof skill === 'string')) {
      errors.push('skills must be an array of strings')
      return []
    }
    return value.map(normalizeWhitespace).filter(Boolean)
  }

  if (typeof value !== 'string') {
    errors.push('skills must be a string or an array of strings')
    return []
  }

  return value.split(/[,;]/).map(normalizeWhitespace).filter(Boolean)
}

function normalizeCandidateRow(row, { rejectUnknownFields = false } = {}) {
  const errors = [...(row.errors || [])]
  const warnings = []
  const values = row.values
  const normalizedData = { skills: [] }

  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return {
      rowNumber: row.rowNumber,
      normalizedData,
      errors: [...errors, 'normalizedData must be an object'],
      warnings,
    }
  }

  if (rejectUnknownFields) {
    for (const field of Object.keys(values)) {
      if (!supportedFields.has(field)) errors.push(`Unsupported field: ${field}`)
    }
  }

  const name = readTextField(values, 'name', errors)
  if (!name) errors.push('name is required')
  else normalizedData.name = name

  const email = readTextField(values, 'email', errors).toLowerCase()
  if (!email) errors.push('email is required')
  else if (!emailPattern.test(email)) errors.push('email must be a valid email address')
  else normalizedData.email = email

  const phone = readTextField(values, 'phone', errors)
  if (phone) {
    const normalizedPhone = phone.replace(/\s/g, '')
    normalizedData.phone = normalizedPhone
    if (normalizedPhone !== phone) warnings.push('Whitespace was removed from phone')
  }

  normalizedData.skills = normalizeSkills(values.skills, errors)

  const experience = parseNumberField(values.experience, 'experience', { defaultValue: 0 })
  if (experience.error) errors.push(experience.error)
  else {
    normalizedData.experience = experience.value
    if (experience.isBlank) warnings.push('experience is blank; 0 will be used')
  }

  const noticePeriod = parseNumberField(values.noticePeriod, 'noticePeriod', { integer: true })
  if (noticePeriod.error) errors.push(noticePeriod.error)
  else if (!noticePeriod.isBlank) normalizedData.noticePeriod = noticePeriod.value

  const currentCompany = readTextField(values, 'currentCompany', errors)
  if (currentCompany) normalizedData.currentCompany = currentCompany

  const jobId = readTextField(values, 'jobId', errors)
  if (jobId) {
    const validJobId = mongoose.isObjectIdOrHexString(jobId)
    normalizedData.jobId = validJobId ? jobId.toLowerCase() : jobId
    if (!validJobId) errors.push('jobId must be a valid MongoDB ObjectId')
  }

  return { rowNumber: row.rowNumber, normalizedData, errors, warnings }
}

function getValidationMessages(error) {
  if (error instanceof mongoose.Error.ValidationError) {
    return Object.values(error.errors).map(({ path, message }) => `${path}: ${message}`)
  }
  if (error instanceof mongoose.Error.CastError) {
    return [`${error.path}: invalid value`]
  }
  return []
}

export async function validateCandidateImportRows(rows, options) {
  const normalizedRows = rows.map((row) => normalizeCandidateRow(row, options))
  const emailRows = new Map()
  const emailSet = new Set()
  const jobIdSet = new Set()

  for (const row of normalizedRows) {
    const { email, jobId } = row.normalizedData
    if (email) {
      const emailRowNumbers = emailRows.get(email) || []
      emailRowNumbers.push(row.rowNumber)
      emailRows.set(email, emailRowNumbers)
      emailSet.add(email)
    }
    if (jobId && mongoose.isObjectIdOrHexString(jobId)) jobIdSet.add(jobId)
  }

  const existingEmails = emailSet.size > 0
    ? new Set((await Candidate.distinct('email', { email: { $in: [...emailSet] } }))
      .map((email) => String(email).toLowerCase()))
    : new Set()
  const existingJobIds = jobIdSet.size > 0
    ? new Set((await Job.distinct('_id', { _id: { $in: [...jobIdSet] } }))
      .map(String))
    : new Set()

  for (const row of normalizedRows) {
    const { email, jobId } = row.normalizedData
    const matchingRows = email ? emailRows.get(email) : null

    if (matchingRows?.length > 1) {
      row.errors.push(`Duplicate email appears in CSV rows ${matchingRows.join(', ')}`)
    }
    if (email && existingEmails.has(email)) {
      row.errors.push('Email already exists in MongoDB')
    }
    if (jobId && mongoose.isObjectIdOrHexString(jobId) && !existingJobIds.has(jobId)) {
      row.errors.push('Referenced job was not found')
    }

    if (row.errors.length === 0) {
      try {
        await new Candidate(row.normalizedData).validate()
      } catch (error) {
        row.errors.push(...getValidationMessages(error))
        if (row.errors.length === 0) throw error
      }
    }
  }

  return normalizedRows
}

export function parseCandidateCsv(buffer) {
  return parseCsv(buffer)
}
