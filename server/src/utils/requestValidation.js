import mongoose from 'mongoose'
import HttpError from './HttpError.js'

export function selectAllowedFields(body, allowedFields, { requireNonEmpty = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object')
  }

  const unexpectedFields = Object.keys(body).filter((field) => !allowedFields.includes(field))

  if (unexpectedFields.length > 0) {
    throw new HttpError(400, `Unexpected field(s): ${unexpectedFields.join(', ')}`)
  }

  if (requireNonEmpty && Object.keys(body).length === 0) {
    throw new HttpError(400, 'At least one field must be provided')
  }

  return body
}

export function validateObjectId(value, field = 'id') {
  if (!mongoose.isObjectIdOrHexString(value)) {
    throw new HttpError(400, `${field} must be a valid MongoDB ObjectId`)
  }

  return value
}

export function parseSearch(value) {
  if (value === undefined) return null
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Search must be a single string')
  }

  const term = value.trim()
  if (!term) return null
  if (term.length > 100) {
    throw new HttpError(400, 'Search must be 100 characters or fewer')
  }

  const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(escapedTerm, 'i')
}

export function parseEnumFilter(value, allowedValues, field) {
  if (value === undefined) return null
  if (typeof value !== 'string' || !allowedValues.includes(value)) {
    throw new HttpError(400, `${field} must be one of: ${allowedValues.join(', ')}`)
  }

  return value
}

export function validateEnumFields(data, enumFields) {
  for (const [field, allowedValues] of Object.entries(enumFields)) {
    if (Object.hasOwn(data, field) && !allowedValues.includes(data[field])) {
      throw new HttpError(400, `${field} must be one of: ${allowedValues.join(', ')}`)
    }
  }
}

function parsePositiveInteger(value, defaultValue, field) {
  if (value === undefined) return defaultValue

  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${field} must be a positive integer`)
  }

  const parsedValue = Number(value)
  if (!Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    throw new HttpError(400, `${field} must be a positive integer`)
  }

  return parsedValue
}

export function parsePagination(query) {
  const page = parsePositiveInteger(query.page, 1, 'page')
  const limit = parsePositiveInteger(query.limit, 20, 'limit')

  if (limit > 100) {
    throw new HttpError(400, 'limit cannot be greater than 100')
  }

  const skip = (page - 1) * limit
  if (!Number.isSafeInteger(skip)) {
    throw new HttpError(400, 'page is too large')
  }

  return { page, limit, skip }
}
