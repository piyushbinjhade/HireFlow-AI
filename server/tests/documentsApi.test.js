import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import request from 'supertest'
import { createPdf } from './pdfFixture.js'
import User from '../src/models/User.js'
import {
  mockAuthenticatedUser,
  testJwtSecret,
  testUserId,
  withAuth,
} from './authTestUtils.js'

const DOCUMENT_ID = '507f1f77bcf86cd799439011'
const ADMIN_ID = '507f1f77bcf86cd799439088'
const OTHER_USER_ID = '507f1f77bcf86cd799439077'

class MockDocument {
  static instances = []

  constructor(fields) {
    this._id = DOCUMENT_ID
    Object.assign(this, fields)
    MockDocument.instances.push(this)
  }

  async save() {
    return this
  }

  deleteOne = jest.fn().mockResolvedValue(undefined)

  static find = jest.fn()
  static findById = jest.fn()
  static countDocuments = jest.fn()
}

class MockDocumentChunk {
  static find = jest.fn()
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

function apiRequest(method, path, options = {}) {
  return withAuth(request(app)[method](path), options)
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
  MockDocument.instances.length = 0
  MockDocument.find.mockReturnValue(makeDocumentQuery([]))
  MockDocument.findById.mockResolvedValue(null)
  MockDocument.countDocuments.mockResolvedValue(0)
  MockDocumentChunk.insertMany.mockResolvedValue([])
  MockDocumentChunk.deleteMany.mockResolvedValue({ deletedCount: 0 })
  MockDocumentChunk.find.mockReturnValue(makeDocumentQuery([]))
})

afterEach(() => {
  jest.restoreAllMocks()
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
    expect(MockDocument.instances[0].uploadedBy).toBe(testUserId)
    expect(MockDocument.instances[0].pageCount).toBe(2)
    expect(MockDocumentChunk.insertMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          uploadedBy: testUserId,
          pageNumber: 1,
          chunkIndex: 0,
        }),
        expect.objectContaining({
          uploadedBy: testUserId,
          pageNumber: 2,
          chunkIndex: 1,
        }),
      ]),
      { ordered: true },
    )
  })

  test('rejects unauthenticated uploads and removes partial records after chunk insertion fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const unauthenticated = await request(app).post('/api/documents/upload')
      .attach('file', createPdf(['Policy text']), {
        filename: 'policy.pdf',
        contentType: 'application/pdf',
      })
    expect(unauthenticated.status).toBe(401)
    expect(MockDocument.instances).toHaveLength(0)

    MockDocumentChunk.insertMany.mockRejectedValueOnce(new Error('database write failed'))
    const failed = await apiRequest('post', '/api/documents/upload')
      .attach('file', createPdf(['Policy text']), {
        filename: 'policy.pdf',
        contentType: 'application/pdf',
      })

    expect(failed.status).toBe(500)
    expect(MockDocumentChunk.deleteMany).toHaveBeenCalledWith({ documentId: DOCUMENT_ID })
    expect(MockDocument.instances[0].deleteOne).toHaveBeenCalled()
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

  test('rejects a missing or empty file', async () => {
    const missing = await apiRequest('post', '/api/documents/upload')
    const empty = await apiRequest('post', '/api/documents/upload')
      .attach('file', Buffer.alloc(0), {
        filename: 'empty.pdf',
        contentType: 'application/pdf',
      })

    expect(missing.status).toBe(400)
    expect(empty.status).toBe(400)
    expect(MockDocument.instances).toHaveLength(0)
  })

  test('does not accept multipart ownership fields from the caller', async () => {
    const response = await apiRequest('post', '/api/documents/upload')
      .field('uploadedBy', OTHER_USER_ID)
      .attach('file', createPdf(['Policy text']), {
        filename: 'policy.pdf',
        contentType: 'application/pdf',
      })

    expect(response.status).toBe(400)
    expect(MockDocument.instances).toHaveLength(0)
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

  test('lists only recruiter-owned documents and applies bounded pagination', async () => {
    const query = makeDocumentQuery([])
    MockDocument.find.mockReturnValue(query)
    MockDocument.countDocuments.mockResolvedValue(51)

    const response = await apiRequest(
      'get',
      `/api/documents?page=2&limit=25&uploadedBy=${OTHER_USER_ID}&role=admin`,
    )
    const invalidLimit = await apiRequest('get', '/api/documents?limit=51')

    expect(response.status).toBe(200)
    expect(MockDocument.find).toHaveBeenCalledWith({ uploadedBy: testUserId })
    expect(MockDocument.countDocuments).toHaveBeenCalledWith({ uploadedBy: testUserId })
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

  test('allows admins to list documents across all recruiters', async () => {
    mockAuthenticatedUser(User, { _id: ADMIN_ID, role: 'admin' })
    const response = await apiRequest('get', '/api/documents', { subject: ADMIN_ID })

    expect(response.status).toBe(200)
    expect(MockDocument.find).toHaveBeenCalledWith({})
    expect(MockDocument.countDocuments).toHaveBeenCalledWith({})
  })

  test('requires authentication to list or delete documents', async () => {
    const unauthenticatedList = await request(app).get('/api/documents')
    const unauthenticatedDelete = await request(app)
      .delete(`/api/documents/${DOCUMENT_ID}`)

    expect(unauthenticatedList.status).toBe(401)
    expect(unauthenticatedDelete.status).toBe(401)
  })

  test('searches relevant passages only within the authenticated recruiter scope', async () => {
    const document = {
      _id: DOCUMENT_ID,
      filename: 'policy.pdf',
      originalName: 'Recruitment Policy.pdf',
      uploadedBy: testUserId,
    }
    const chunk = {
      _id: '507f1f77bcf86cd799439012',
      documentId: DOCUMENT_ID,
      uploadedBy: testUserId,
      pageNumber: 3,
      chunkIndex: 1,
      text: 'Notice period policy allows thirty days.',
    }
    MockDocumentChunk.find.mockReturnValue(makeDocumentQuery([chunk]))
    MockDocument.find.mockReturnValue(makeDocumentQuery([document]))

    const response = await apiRequest('post', '/api/documents/search')
      .send({ query: 'notice period' })

    expect(response.status).toBe(200)
    expect(response.body.data.results[0]).toMatchObject({
      text: chunk.text,
      score: 1,
      source: {
        documentId: DOCUMENT_ID,
        filename: 'Recruitment Policy.pdf',
        pageNumber: 3,
        chunkIndex: 1,
        chunkId: chunk._id,
      },
    })
    expect(MockDocumentChunk.find).toHaveBeenCalledWith({
      $text: { $search: 'notice period' },
      uploadedBy: testUserId,
    })
    expect(MockDocument.find).toHaveBeenCalledWith({
      _id: { $in: [DOCUMENT_ID] },
      processingStatus: 'completed',
      uploadedBy: testUserId,
    })
  })

  test('rejects empty or oversized document search requests', async () => {
    const empty = await apiRequest('post', '/api/documents/search').send({ query: ' ' })
    const tooManyResults = await apiRequest('post', '/api/documents/search')
      .send({ query: 'policy', limit: 11 })

    expect(empty.status).toBe(400)
    expect(tooManyResults.status).toBe(400)
    expect(MockDocumentChunk.find).not.toHaveBeenCalled()
  })

  test('allows uploader deletion, denies other recruiters, and allows admin deletion', async () => {
    const document = new MockDocument({
      originalName: 'resume.pdf',
      uploadedBy: testUserId,
    })
    const deleteOne = jest.spyOn(document, 'deleteOne')
    MockDocument.findById.mockResolvedValue(document)
    MockDocumentChunk.deleteMany.mockResolvedValue({ deletedCount: 3 })

    const deleted = await apiRequest('delete', `/api/documents/${DOCUMENT_ID}`)
    expect(deleted.status).toBe(200)
    expect(MockDocumentChunk.deleteMany).toHaveBeenCalledWith({ documentId: DOCUMENT_ID })
    expect(deleteOne).toHaveBeenCalledTimes(1)

    mockAuthenticatedUser(User, { _id: OTHER_USER_ID })
    const forbidden = await apiRequest(
      'delete',
      `/api/documents/${DOCUMENT_ID}`,
      { subject: OTHER_USER_ID },
    )
    expect(forbidden.status).toBe(403)

    mockAuthenticatedUser(User, { _id: ADMIN_ID, role: 'admin' })
    const adminDelete = await apiRequest(
      'delete',
      `/api/documents/${DOCUMENT_ID}`,
      { subject: ADMIN_ID },
    )
    expect(adminDelete.status).toBe(200)

    const invalid = await apiRequest('delete', '/api/documents/not-an-id')
    MockDocument.findById.mockResolvedValue(null)
    const missing = await apiRequest('delete', `/api/documents/${DOCUMENT_ID}`)

    expect(adminDelete.body.data).toEqual({
      documentId: DOCUMENT_ID,
      deletedChunks: 3,
    })
    expect(invalid.status).toBe(400)
    expect(missing.status).toBe(404)
  })
})
