import { randomUUID } from 'node:crypto'
import asyncHandler from '../middleware/asyncHandler.js'
import Document from '../models/Document.js'
import DocumentChunk from '../models/DocumentChunk.js'
import { chunkPdfPages, extractPdfPages } from '../services/pdfDocumentService.js'
import HttpError from '../utils/HttpError.js'
import { parsePagination, validateObjectId } from '../utils/requestValidation.js'

const maxPageSize = 50

function getOriginalName(value) {
  const filename = (value || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
  return filename || 'uploaded.pdf'
}

export const uploadDocument = asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'A PDF file is required in the file field')

  const pages = await extractPdfPages(req.file.buffer)
  if (!pages.some((page) => page.text.trim())) {
    throw new HttpError(422, 'PDF contains no extractable text; scanned PDFs are not supported')
  }

  const document = new Document({
    filename: `${randomUUID()}.pdf`,
    originalName: getOriginalName(req.file.originalname),
    mimeType: 'application/pdf',
    size: req.file.size,
    processingStatus: 'processing',
  })
  await document.save()

  const chunks = chunkPdfPages(pages, document._id)
  try {
    await DocumentChunk.insertMany(chunks, { ordered: true })
    document.processingStatus = 'completed'
    await document.save()
  } catch (error) {
    try {
      await DocumentChunk.deleteMany({ documentId: document._id })
      document.processingStatus = 'failed'
      await document.save()
    } catch (cleanupError) {
      console.error('Document upload cleanup failed:', cleanupError)
    }
    throw error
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

  const [documents, total] = await Promise.all([
    Document.find()
      .select('filename originalName mimeType size uploadedAt processingStatus createdAt updatedAt')
      .sort({ uploadedAt: -1, _id: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .lean(),
    Document.countDocuments(),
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

export const deleteDocument = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const document = await Document.findById(id)
  if (!document) throw new HttpError(404, 'Document not found')

  const deletion = await DocumentChunk.deleteMany({ documentId: document._id })
  await document.deleteOne()

  res.status(200).json({
    success: true,
    message: 'Document and its chunks deleted successfully',
    data: {
      documentId: String(document._id),
      deletedChunks: deletion.deletedCount,
    },
  })
})
