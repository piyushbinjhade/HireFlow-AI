import mongoose from 'mongoose'
import HttpError from '../utils/HttpError.js'

export function getDocumentAccessFilter(user) {
  if (!user || !mongoose.isObjectIdOrHexString(user.id)) {
    throw new HttpError(401, 'Authenticated user information is unavailable')
  }
  if (user.role === 'admin') return {}
  if (user.role === 'recruiter') return { uploadedBy: user.id }
  throw new HttpError(403, 'You are not authorized to access documents')
}

export function canManageDocument(document, user) {
  if (user?.role === 'admin') return true
  return user?.role === 'recruiter'
    && Boolean(user.id && document?.uploadedBy)
    && String(document.uploadedBy) === String(user.id)
}
