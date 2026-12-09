import { beforeEach, describe, expect, jest, test } from '@jest/globals'
import request from 'supertest'
import { createPdf } from './pdfFixture.js'
import User from '../src/models/User.js'
import { mockAuthenticatedUser, testJwtSecret, withAuth } from './authTestUtils.js'

const DOCUMENT_ID = '507f1f77bcf86cd799439011'

class MockDocument {
  constructor(fields) {
    this._id = DOCUMENT_ID
    Object.assign(this, fields)
  }

  async save() {
    return this
  }

  async deleteOne() {}

  static find = jest.fn()
  static findById = jest.fn()
  static countDocuments = jest.fn()
}

class MockDocumentChunk {
  static insertMany = jest.fn()
  static deleteMany = jest.fn()
}

await jest.unstable_mockModule('../src/models/Document.js', () => ({
  default: MockDocument,
}))
await jest.unstable_mockModule('../src/models/DocumentChunk.js', () => ({
  default: MockDocumentChunk,
}))

const { default: app } = await import('../src/app.js')

function apiRequest(method, path) {
  return withAuth(request(app)[method](path))
}

function makeDocumentQuery(result) {
  const query = {
    select: jest.fn(),
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn(),
  }
  query.select.mockReturnValue(query)
  query.sort.mockReturnValue(query)
  query.skip.mockReturnValue(query)
  query.limit.mockReturnValue(query)
  query.lean.mockResolvedValue(result)
  return query
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
  MockDocument.find.mockReturnValue(makeDocumentQuery([]))
  MockDocument.findById.mockResolvedValue(null)
  MockDocument.countDocuments.mockResolvedValue(0)
  MockDocumentChunk.insertMany.mockResolvedValue([])
  MockDocumentChunk.deleteMany.mockResolvedValue({ deletedCount: 0 })
})

describe('Documents API', () => {
  test('extracts and stores text chunks from a valid PDF upload', async () => {
    const response = await apiRequest('post', '/api/documents/upload')
      .attach('file', createPdf(['React and Node.js experience.', 'Available in two weeks.']), {
        filename: 'candidate-resume.pdf',
        contentType: 'application/pdf',
      })

    expect(response.status).toBe(201)
    expect(response.body).toMatchObject({
      success: true,
      message: 'PDF uploaded and processed successfully',
      data: {
        document: {
          originalName: 'candidate-resume.pdf',
          mimeType: 'application/pdf',
          processingStatus: 'completed',
        },
        chunkCount: 2,
      },
    })
    expect(MockDocumentChunk.insertMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ pageNumber: 1, chunkIndex: 0 }),
        expect.objectContaining({ pageNumber: 2, chunkIndex: 1 }),
      ]),
      { ordered: true },
    )
  })

  test('rejects spoofed, malformed, and textless PDFs', async () => {
    const spoofed = await apiRequest('post', '/api/documents/upload')
      .attach('file', Buffer.from('not a PDF'), {
        filename: 'not-really.pdf',
        contentType: 'application/pdf',
      })
    const malformed = await apiRequest('post', '/api/documents/upload')
      .attach('file', Buffer.from('%PDF-1.4\ninvalid'), {
        filename: 'broken.pdf',
        contentType: 'application/pdf',
      })
    const scanned = await apiRequest('post', '/api/documents/upload')
      .attach('file', createPdf(['']), {
        filename: 'scanned.pdf',
        contentType: 'application/pdf',
      })

    expect(spoofed.status).toBe(400)
    expect(malformed.status).toBe(400)
    expect(scanned.status).toBe(422)
    expect(scanned.body.message).toMatch(/no extractable text/i)
    expect(MockDocumentChunk.insertMany).not.toHaveBeenCalled()
  })

  test('enforces PDF filename, MIME type and the strict 5 MB upload limit', async () => {
    const wrongType = await apiRequest('post', '/api/documents/upload')
      .attach('file', createPdf(['text']), {
        filename: 'resume.txt',
        contentType: 'text/plain',
      })
    const oversized = await apiRequest('post', '/api/documents/upload')
      .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), {
        filename: 'large.pdf',
        contentType: 'application/pdf',
      })

    expect(wrongType.status).toBe(400)
    expect(oversized.status).toBe(413)
    expect(oversized.body.message).toBe('PDF file must be 5 MB or smaller')
  })

  test('lists documents with bounded pagination', async () => {
    const query = makeDocumentQuery([])
    MockDocument.find.mockReturnValue(query)
    MockDocument.countDocuments.mockResolvedValue(51)

    const response = await apiRequest('get', '/api/documents?page=2&limit=25')
    const invalidLimit = await apiRequest('get', '/api/documents?limit=51')

    expect(response.status).toBe(200)
    expect(response.body.data.pagination).toEqual({
      page: 2,
      limit: 25,
      total: 51,
      totalPages: 3,
    })
    expect(query.skip).toHaveBeenCalledWith(25)
    expect(query.limit).toHaveBeenCalledWith(25)
    expect(invalidLimit.status).toBe(400)
  })

  test('deletes associated chunks and rejects invalid or missing IDs', async () => {
    const document = new MockDocument({ originalName: 'resume.pdf' })
    const deleteOne = jest.spyOn(document, 'deleteOne')
    MockDocument.findById.mockResolvedValue(document)
    MockDocumentChunk.deleteMany.mockResolvedValue({ deletedCount: 3 })

    const deleted = await apiRequest('delete', `/api/documents/${DOCUMENT_ID}`)
    const invalid = await apiRequest('delete', '/api/documents/not-an-id')
    MockDocument.findById.mockResolvedValue(null)
    const missing = await apiRequest('delete', `/api/documents/${DOCUMENT_ID}`)

    expect(deleted.status).toBe(200)
    expect(deleted.body.data).toEqual({
      documentId: DOCUMENT_ID,
      deletedChunks: 3,
    })
    expect(MockDocumentChunk.deleteMany).toHaveBeenCalledWith({ documentId: DOCUMENT_ID })
    expect(deleteOne).toHaveBeenCalledTimes(1)
    expect(invalid.status).toBe(400)
    expect(missing.status).toBe(404)
  })
})
