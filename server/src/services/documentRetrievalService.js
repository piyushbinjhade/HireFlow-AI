import Document from '../models/Document.js'
import DocumentChunk from '../models/DocumentChunk.js'
import { getDocumentAccessFilter } from './documentAccess.js'
import HttpError from '../utils/HttpError.js'

const maxQueryLength = 500
const maxQueryTerms = 20
const maxCandidateChunks = 500
const defaultResultLimit = 5
const maximumResultLimit = 10
const wordPattern = /[\p{L}\p{N}]+/gu

export function normalizeKeywords(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, 'Search query must be a non-empty string')
  }
  if (value.length > maxQueryLength) {
    throw new HttpError(400, `Search query must be ${maxQueryLength} characters or fewer`)
  }

  const terms = [...new Set(value.normalize('NFKC').toLowerCase().match(wordPattern) || [])]
  if (terms.length > maxQueryTerms) {
    throw new HttpError(400, `Search query cannot contain more than ${maxQueryTerms} keywords`)
  }
  return terms
}

function validateResultLimit(limit) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximumResultLimit) {
    throw new HttpError(400, `Result limit must be an integer from 1 to ${maximumResultLimit}`)
  }
}

export async function retrieveDocumentPassages(query, { limit = defaultResultLimit, user } = {}) {
  validateResultLimit(limit)
  const terms = normalizeKeywords(query)
  const accessFilter = getDocumentAccessFilter(user)
  if (terms.length === 0) return []

  const chunks = await DocumentChunk.find({
    $text: { $search: terms.join(' ') },
    ...accessFilter,
  })
    .sort({ score: { $meta: 'textScore' } })
    .select('documentId pageNumber chunkIndex text')
    .limit(maxCandidateChunks)
    .lean()

  const queryTerms = new Set(terms)
  const rankedChunks = chunks
    .map((chunk) => {
      const chunkTerms = new Set(
        chunk.text.normalize('NFKC').toLowerCase().match(wordPattern) || [],
      )
      const matchingTerms = [...queryTerms].filter((term) => chunkTerms.has(term))
      return {
        chunk,
        score: matchingTerms.length / queryTerms.size,
        matchCount: matchingTerms.length,
      }
    })
    .filter((entry) => entry.matchCount > 0)
    .sort((left, right) => (
      right.score - left.score
      || left.chunk.pageNumber - right.chunk.pageNumber
      || left.chunk.chunkIndex - right.chunk.chunkIndex
    ))
    .slice(0, limit)

  if (rankedChunks.length === 0) return []

  const documentIds = new Map()
  for (const { chunk } of rankedChunks) {
    documentIds.set(String(chunk.documentId), chunk.documentId)
  }
  const documents = await Document.find({
    _id: { $in: [...documentIds.values()] },
    processingStatus: 'completed',
    ...accessFilter,
  })
    .select('filename originalName')
    .lean()
  const documentsById = new Map(documents.map((document) => [String(document._id), document]))

  return rankedChunks.flatMap(({ chunk, score }) => {
    const document = documentsById.get(String(chunk.documentId))
    if (!document) return []

    return [{
      documentId: String(document._id),
      filename: document.originalName || document.filename,
      pageNumber: chunk.pageNumber,
      chunkIndex: chunk.chunkIndex,
      chunkId: String(chunk._id),
      text: chunk.text,
      score,
    }]
  })
}
