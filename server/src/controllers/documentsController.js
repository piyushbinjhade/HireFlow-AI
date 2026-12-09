import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import asyncHandler from '../middleware/asyncHandler.js'
import Document from '../models/Document.js'
import DocumentChunk from '../models/DocumentChunk.js'
import { chunkPdfPages, extractPdfPages } from '../services/pdfDocumentService.js'
import { canManageDocument, getDocumentAccessFilter } from '../services/documentAccess.js'
import { retrieveDocumentPassages } from '../services/documentRetrievalService.js'
import HttpError from '../utils/HttpError.js'
import {
  parsePagination,
  selectAllowedFields,
  validateObjectId,
} from '../utils/requestValidation.js'

const maxPageSize = 50
const defaultSearchLimit = 5
const maxSearchLimit = 10
const transactionTopologyTypes = new Set([
  'ReplicaSetWithPrimary',
  'ReplicaSetNoPrimary',
  'Sharded',
  'LoadBalanced',
])

function supportsTransactions() {
  if (mongoose.connection.readyState !== 1) return false
  const topologyType = mongoose.connection.getClient().topology?.description?.type
  return transactionTopologyTypes.has(topologyType)
}

async function withDocumentTransaction(operation) {
  const session = await mongoose.startSession()
  try {
    return await session.withTransaction(() => operation(session))
  } finally {
    await session.endSession()
  }
}

function getOriginalName(value) {
  const filename = (value || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
  return filename || 'uploaded.pdf'
}

async function markDocumentFailed(documentId, operation, error) {
  try {
    await Document.updateOne(
      { _id: documentId },
      { $set: { processingStatus: 'failed' } },
    )
  } catch (statusError) {
    console.error(`${operation} could not update document status`, {
      documentId: String(documentId),
      errorName: statusError?.name,
      errorCode: statusError?.code,
    })
  }
  console.error(`${operation} failed`, {
    documentId: String(documentId),
    errorName: error?.name,
    errorCode: error?.code,
  })
}

export const uploadDocument = asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'A PDF file is required in the file field')
  if (req.file.size === 0) throw new HttpError(400, 'The uploaded PDF file is empty')

  const pages = await extractPdfPages(req.file.buffer)
  if (!pages.some((page) => page.text.trim())) {
    throw new HttpError(422, 'PDF contains no extractable text; scanned PDFs are not supported')
  }

  const uploadedBy = validateObjectId(req.user.id, 'authenticated user ID')
  const document = new Document({
    filename: `${randomUUID()}.pdf`,
    originalName: getOriginalName(req.file.originalname),
    mimeType: 'application/pdf',
    size: req.file.size,
    pageCount: pages.length,
    uploadedBy,
    processingStatus: 'processing',
  })
  const chunks = chunkPdfPages(pages, document._id, uploadedBy)

  if (supportsTransactions()) {
    await withDocumentTransaction(async (session) => {
      document.processingStatus = 'processing'
      await document.save({ session })
      await DocumentChunk.insertMany(chunks, { ordered: true, session })
      document.processingStatus = 'completed'
      await document.save({ session })
    })
  } else {
    await document.save()
    try {
      await DocumentChunk.insertMany(chunks, { ordered: true })
      document.processingStatus = 'completed'
      await document.save()
    } catch (error) {
      try {
        await DocumentChunk.deleteMany({ documentId: document._id })
        await document.deleteOne()
      } catch (cleanupError) {
        await markDocumentFailed(document._id, 'Document upload rollback', cleanupError)
      }
      throw error
    }
  }

  res.status(201).json({
    success: true,
    message: 'PDF uploaded and processed successfully',
    data: {
      document,
      chunkCount: chunks.length,
    },
  })
})

export const getDocuments = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query)
  if (pagination.limit > maxPageSize) {
    throw new HttpError(400, `limit cannot be greater than ${maxPageSize}`)
  }

  const accessFilter = getDocumentAccessFilter(req.user)
  const [documents, total] = await Promise.all([
    Document.find(accessFilter)
      .select('filename originalName mimeType size pageCount uploadedAt processingStatus createdAt updatedAt')
      .sort({ uploadedAt: -1, _id: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .lean(),
    Document.countDocuments(accessFilter),
  ])

  res.status(200).json({
    success: true,
    message: 'Documents retrieved successfully',
    data: {
      documents,
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.ceil(total / pagination.limit),
      },
    },
  })
})

export const searchDocuments = asyncHandler(async (req, res) => {
  const body = selectAllowedFields(req.body, ['query', 'limit'], {
    requireNonEmpty: true,
  })
  if (typeof body.query !== 'string') {
    throw new HttpError(400, 'query must be a string')
  }

  const limit = body.limit === undefined ? defaultSearchLimit : body.limit
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxSearchLimit) {
    throw new HttpError(400, `limit must be an integer from 1 to ${maxSearchLimit}`)
  }

  const results = await retrieveDocumentPassages(body.query, {
    limit,
    user: req.user,
  })
  res.status(200).json({
    success: true,
    message: 'Document passages retrieved successfully',
    data: {
      results: results.map((result) => ({
        text: result.text,
        score: result.score,
        source: {
          documentId: result.documentId,
          filename: result.filename,
          pageNumber: result.pageNumber,
          chunkIndex: result.chunkIndex,
          chunkId: result.chunkId,
        },
      })),
    },
  })
})

export const deleteDocument = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  let document
  let deletion

  if (supportsTransactions()) {
    await withDocumentTransaction(async (session) => {
      document = await Document.findById(id).session(session)
      if (!document) throw new HttpError(404, 'Document not found')
      if (!canManageDocument(document, req.user)) {
        throw new HttpError(403, 'You are not authorized to delete this document')
      }

      deletion = await DocumentChunk.deleteMany(
        { documentId: document._id },
        { session },
      )
      await document.deleteOne({ session })
    })
  } else {
    document = await Document.findById(id)
    if (!document) throw new HttpError(404, 'Document not found')
    if (!canManageDocument(document, req.user)) {
      throw new HttpError(403, 'You are not authorized to delete this document')
    }

    try {
      deletion = await DocumentChunk.deleteMany({ documentId: document._id })
      await document.deleteOne()
    } catch (error) {
      await markDocumentFailed(document._id, 'Document deletion cleanup', error)
      throw error
    }
  }

  res.status(200).json({
    success: true,
    message: 'Document and its chunks deleted successfully',
    data: {
      documentId: String(document._id),
      deletedChunks: deletion.deletedCount,
    },
  })
})
