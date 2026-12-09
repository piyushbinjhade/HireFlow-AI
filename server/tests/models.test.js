import { describe, expect, test } from '@jest/globals'
import Candidate from '../src/models/Candidate.js'
import Action from '../src/models/Action.js'
import Document from '../src/models/Document.js'
import DocumentChunk from '../src/models/DocumentChunk.js'
import Job from '../src/models/Job.js'
import User from '../src/models/User.js'

async function getValidationErrors(document) {
  try {
    await document.validate()
  } catch (error) {
    if (error.name !== 'ValidationError') throw error
    return error.errors
  }

  return {}
}

describe('Mongoose models', () => {
  test('applies Job defaults and rejects invalid required and enum values', async () => {
    const job = new Job({ title: ' Platform Engineer ' })
    await job.validate()

    expect(job.title).toBe('Platform Engineer')
    expect(job.status).toBe('Open')
    expect(job.requirements).toEqual([])
    expect(Job.schema.options.timestamps).toBe(true)

    const errors = await getValidationErrors(
      new Job({ title: ' ', employmentType: 'Temporary', status: 'Paused' }),
    )
    expect(errors.title).toBeDefined()
    expect(errors.employmentType).toBeDefined()
    expect(errors.status).toBeDefined()
  })

  test('normalizes Candidate email and applies defaults', async () => {
    const candidate = new Candidate({
      name: 'Taylor Reed',
      email: '  TAYLOR@EXAMPLE.COM  ',
    })
    await candidate.validate()

    expect(candidate.email).toBe('taylor@example.com')
    expect(candidate.experience).toBe(0)
    expect(candidate.skills).toEqual([])
    expect(candidate.stage).toBe('Applied')
    expect(Candidate.schema.options.timestamps).toBe(true)
  })

  test('rejects invalid Candidate email, numeric values, URL, and stage', async () => {
    const errors = await getValidationErrors(
      new Candidate({
        name: 'Taylor Reed',
        email: 'not-an-email',
        experience: -1,
        noticePeriod: 2.5,
        resumeUrl: 'file:///resume.pdf',
        stage: 'Promoted',
      }),
    )

    for (const field of ['email', 'experience', 'noticePeriod', 'resumeUrl', 'stage']) {
      expect(errors[field]).toBeDefined()
    }
  })

  test('defines indexes for candidate email, stage, and jobId', () => {
    const indexedFields = Candidate.schema.indexes().map(([fields]) => Object.keys(fields)[0])

    expect(indexedFields).toEqual(expect.arrayContaining(['email', 'stage', 'jobId']))
  })

  test('normalizes user email, applies secure defaults, and omits password hashes from JSON', async () => {
    const user = new User({
      name: ' HireFlow Recruiter ',
      email: '  RECRUITER@EXAMPLE.COM ',
      passwordHash: 'stored-hash',
    })
    await user.validate()

    expect(user.name).toBe('HireFlow Recruiter')
    expect(user.email).toBe('recruiter@example.com')
    expect(user.role).toBe('recruiter')
    expect(user.isActive).toBe(true)
    expect(User.schema.options.timestamps).toBe(true)
    expect(User.schema.path('passwordHash').options.select).toBe(false)
    expect(user.toJSON()).not.toHaveProperty('passwordHash')
    expect(User.schema.path('email').options.unique).toBe(true)

    const errors = await getValidationErrors(new User({
      name: '',
      email: 'not-an-email',
      passwordHash: 'stored-hash',
      role: 'superadmin',
    }))
    for (const field of ['name', 'email', 'role']) {
      expect(errors[field]).toBeDefined()
    }
  })

  test('validates action types, statuses, stages, and audit events', async () => {
    const action = new Action({
      candidateId: '507f191e810c19729de860ea',
      proposedBy: '507f1f77bcf86cd799439099',
      actionType: 'updateCandidateStage',
      oldValue: 'Applied',
      newValue: 'Interview',
      auditEvents: [{
        event: 'proposed',
        actorId: '507f1f77bcf86cd799439099',
        actorRole: 'recruiter',
        metadata: { source: 'api' },
      }],
    })
    await action.validate()
    expect(action.status).toBe('pending')
    expect(Action.schema.options.timestamps).toBe(true)

    const errors = await getValidationErrors(new Action({
      candidateId: '507f191e810c19729de860ea',
      proposedBy: '507f1f77bcf86cd799439099',
      actionType: 'database_update',
      oldValue: 'Applied',
      newValue: 'Promoted',
      status: 'approved-by-ai',
      auditEvents: [{
        event: 'executed-by-ai',
        actorId: '507f1f77bcf86cd799439099',
        actorRole: 'ai',
      }],
    }))
    for (const field of ['actionType', 'newValue', 'status', 'auditEvents.0.event']) {
      expect(errors[field]).toBeDefined()
    }

    const indexes = Action.schema.indexes().map(([fields]) => fields)
    expect(indexes).toEqual(expect.arrayContaining([
      { status: 1, createdAt: -1 },
      { candidateId: 1, createdAt: -1 },
      { proposedBy: 1, createdAt: -1 },
    ]))
    expect(Action.schema.path('proposedBy').options.ref).toBe('User')
    expect(Action.schema.path('reviewedBy').options.ref).toBe('User')
  })

  test('validates document metadata and processing status', async () => {
    const document = new Document({
      filename: 'stored.pdf',
      originalName: 'resume.pdf',
      mimeType: 'application/pdf',
      size: 1024,
      pageCount: 2,
      uploadedBy: '507f1f77bcf86cd799439099',
    })
    await document.validate()

    expect(document.processingStatus).toBe('processing')
    expect(Document.schema.options.timestamps).toBe(true)

    const errors = await getValidationErrors(new Document({
      filename: 'stored.pdf',
      originalName: 'resume.pdf',
      mimeType: 'text/plain',
      size: 6 * 1024 * 1024,
      pageCount: 2,
      uploadedBy: '507f1f77bcf86cd799439099',
      processingStatus: 'ready',
    }))
    expect(errors.mimeType).toBeDefined()
    expect(errors.size).toBeDefined()
    expect(errors.processingStatus).toBeDefined()

    const missingOwnerErrors = await getValidationErrors(new Document({
      filename: 'stored.pdf',
      originalName: 'resume.pdf',
      mimeType: 'application/pdf',
      size: 1024,
      pageCount: 2,
    }))
    expect(missingOwnerErrors.uploadedBy).toBeDefined()
  })

  test('validates chunk page/index fields and defines retrieval/deletion indexes', async () => {
    const chunk = new DocumentChunk({
      documentId: '507f1f77bcf86cd799439011',
      uploadedBy: '507f1f77bcf86cd799439099',
      pageNumber: 2,
      chunkIndex: 0,
      text: 'Candidate experience text',
    })
    await chunk.validate()

    const errors = await getValidationErrors(new DocumentChunk({
      documentId: '507f1f77bcf86cd799439011',
      uploadedBy: '507f1f77bcf86cd799439099',
      pageNumber: 1.5,
      chunkIndex: -1,
      text: '',
    }))
    expect(errors.pageNumber).toBeDefined()
    expect(errors.chunkIndex).toBeDefined()
    expect(errors.text).toBeDefined()

    const indexes = DocumentChunk.schema.indexes().map(([fields]) => fields)
    expect(indexes).toEqual(expect.arrayContaining([
      { documentId: 1, chunkIndex: 1 },
      { uploadedBy: 1, documentId: 1 },
      { text: 'text' },
    ]))
  })
})
