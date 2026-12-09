import { beforeEach, describe, expect, jest, test } from '@jest/globals'
import Candidate from '../src/models/Candidate.js'
import Job from '../src/models/Job.js'
import User from '../src/models/User.js'
import request from 'supertest'
import app from '../src/app.js'
import { mockAuthenticatedUser, testJwtSecret, withAuth } from './authTestUtils.js'

function apiRequest(method, path) {
  return withAuth(request(app)[method](path))
}

beforeEach(() => {
  jest.restoreAllMocks()
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
  jest.spyOn(Candidate, 'distinct').mockResolvedValue([])
  jest.spyOn(Job, 'distinct').mockResolvedValue([])
  jest.spyOn(Candidate.prototype, 'save').mockImplementation(async function save() {
    return this
  })
})

describe('Candidate CSV import API', () => {
  test('rejects malformed CSV safely', async () => {
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from('name,email\n"Ada,ada@example.com'), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })

    expect(response.status).toBe(400)
    expect(response.body).toMatchObject({
      success: false,
      message: 'CSV is malformed or contains an invalid record',
    })
  })

  test('reports missing fields and invalid values per row', async () => {
    const csv = [
      'name,email,experience,noticePeriod,jobId',
      ',not-an-email,-3,1.5,not-an-object-id',
    ].join('\n')
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from(csv), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      totalRows: 1,
      validRows: 0,
      invalidRows: 1,
    })
    expect(response.body.data.rows[0]).toMatchObject({
      rowNumber: 2,
      normalizedData: {
        jobId: 'not-an-object-id',
      },
      errors: expect.arrayContaining([
        'name is required',
        'email must be a valid email address',
        'experience must be a non-negative number',
        'noticePeriod must be a non-negative whole number',
        'jobId must be a valid MongoDB ObjectId',
      ]),
    })
    expect(Job.distinct).not.toHaveBeenCalled()
  })

  test('marks every row with an email duplicated in the CSV', async () => {
    const csv = [
      'name,email',
      'Ada Lovelace,ADA@example.com',
      'Ada Byron,ada@example.com',
    ].join('\n')
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from(csv), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      totalRows: 2,
      validRows: 0,
      invalidRows: 2,
    })
    expect(response.body.data.rows.map((row) => row.errors)).toEqual([
      [expect.stringContaining('Duplicate email')],
      [expect.stringContaining('Duplicate email')],
    ])
  })

  test('marks emails already stored in MongoDB as invalid in the preview', async () => {
    Candidate.distinct.mockResolvedValue(['ada@example.com'])
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from('name,email\nAda Lovelace,ada@example.com'), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      validRows: 0,
      invalidRows: 1,
      rows: [{ errors: ['Email already exists in MongoDB'] }],
    })
  })

  test('rechecks existing emails at confirmation time', async () => {
    Candidate.distinct
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(['ada@example.com'])
    const preview = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from('name,email\nAda Lovelace,ada@example.com'), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })
    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: preview.body.data.rows.map(({ rowNumber, normalizedData }) => ({
          rowNumber,
          normalizedData,
        })),
      })

    expect(preview.body.data.validRows).toBe(1)
    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      totalRows: 1,
      importedRows: 0,
      invalidRows: 1,
      rows: [{ status: 'invalid', errors: ['Email already exists in MongoDB'] }],
    })
    expect(Candidate.prototype.save).not.toHaveBeenCalled()
  })

  test('marks a syntactically valid but missing job reference as invalid', async () => {
    const missingJobId = '507f1f77bcf86cd799439011'
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach(
        'file',
        Buffer.from(`name,email,jobId\nAda Lovelace,ada@example.com,${missingJobId}`),
        { filename: 'candidates.csv', contentType: 'text/csv' },
      )

    expect(response.status).toBe(200)
    expect(response.body.data.rows[0].normalizedData.jobId).toBe(missingJobId)
    expect(response.body.data.rows[0].errors).toContain('Referenced job was not found')
    expect(Job.distinct).toHaveBeenCalledWith('_id', { _id: { $in: [missingJobId] } })
  })

  test('imports a candidate with a blank jobId and generates its own MongoDB ID', async () => {
    const preview = await apiRequest('post', '/api/candidates/import/preview')
      .attach(
        'file',
        Buffer.from('name,email,jobId\nAda Lovelace,ada@example.com,   '),
        { filename: 'candidates.csv', contentType: 'text/csv' },
      )

    expect(preview.status).toBe(200)
    expect(preview.body.data).toMatchObject({
      validRows: 1,
      invalidRows: 0,
      rows: [{ normalizedData: { name: 'Ada Lovelace', email: 'ada@example.com' } }],
    })
    expect(preview.body.data.rows[0].normalizedData).not.toHaveProperty('jobId')
    expect(Job.distinct).not.toHaveBeenCalled()

    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: preview.body.data.rows.map(({ rowNumber, normalizedData }) => ({
          rowNumber,
          normalizedData,
        })),
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      importedRows: 1,
      invalidRows: 0,
      rows: [{ status: 'imported' }],
    })
    const savedCandidate = await Candidate.prototype.save.mock.results[0].value
    expect(String(savedCandidate._id)).toMatch(/^[a-f\d]{24}$/i)
    expect(savedCandidate.jobId).toBeUndefined()
  })

  test('previews the messy sample rows without requiring a job assignment', async () => {
    const sampleCsv = [
      'name,email,phone,skills,experience,currentCompany,noticePeriod,jobId',
      '"  Maya   Chen  ",maya.chen@example.com,"+1 (555) 010-2040"," React, Node.js ; MongoDB ",2," Northstar   Labs ",14,',
      '  Jordan Rivera  ,jordan.rivera@example.com,555-010-2041," TypeScript ; React ",,Brightside   Studio,,',
    ].join('\n')
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from(sampleCsv), {
        filename: 'hireflow-candidates-sample.csv',
        contentType: 'text/csv',
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      validRows: 2,
      invalidRows: 0,
      rows: [
        {
          normalizedData: {
            name: 'Maya Chen',
            email: 'maya.chen@example.com',
            skills: ['React', 'Node.js', 'MongoDB'],
            currentCompany: 'Northstar Labs',
          },
          errors: [],
        },
        {
          normalizedData: {
            name: 'Jordan Rivera',
            email: 'jordan.rivera@example.com',
            experience: 0,
            currentCompany: 'Brightside Studio',
          },
          errors: [],
          warnings: ['experience is blank; 0 will be used'],
        },
      ],
    })
    expect(response.body.data.rows.every((row) => !row.normalizedData.jobId)).toBe(true)
    expect(Job.distinct).not.toHaveBeenCalled()
  })

  test('accepts a CSV that omits the optional jobId column', async () => {
    const response = await apiRequest('post', '/api/candidates/import/preview')
      .attach(
        'file',
        Buffer.from('name,email\nAda Lovelace,ada@example.com'),
        { filename: 'candidates.csv', contentType: 'text/csv' },
      )

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      validRows: 1,
      invalidRows: 0,
    })
    expect(response.body.data.rows[0].normalizedData).not.toHaveProperty('jobId')
    expect(Job.distinct).not.toHaveBeenCalled()
  })

  test('accepts a supplied jobId when the job exists', async () => {
    const existingJobId = '507f1f77bcf86cd799439012'
    Job.distinct.mockResolvedValue([existingJobId])
    const preview = await apiRequest('post', '/api/candidates/import/preview')
      .attach(
        'file',
        Buffer.from(`name,email,jobId\nAda Lovelace,ada@example.com,${existingJobId}`),
        { filename: 'candidates.csv', contentType: 'text/csv' },
      )

    expect(preview.status).toBe(200)
    expect(preview.body.data).toMatchObject({
      validRows: 1,
      invalidRows: 0,
      rows: [{ normalizedData: { jobId: existingJobId }, errors: [] }],
    })
    expect(Job.distinct).toHaveBeenCalledWith('_id', { _id: { $in: [existingJobId] } })

    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: preview.body.data.rows.map(({ rowNumber, normalizedData }) => ({
          rowNumber,
          normalizedData,
        })),
      })
    expect(response.status).toBe(200)
    expect(response.body.data.importedRows).toBe(1)
    expect(Job.distinct).toHaveBeenCalledTimes(2)
    const savedCandidate = await Candidate.prototype.save.mock.results[0].value
    expect(String(savedCandidate.jobId)).toBe(existingJobId)
  })

  test('rechecks supplied job references during confirmation', async () => {
    const jobId = '507f1f77bcf86cd799439012'
    Job.distinct
      .mockResolvedValueOnce([jobId])
      .mockResolvedValueOnce([])
    const preview = await apiRequest('post', '/api/candidates/import/preview')
      .attach(
        'file',
        Buffer.from(`name,email,jobId\nAda Lovelace,ada@example.com,${jobId}`),
        { filename: 'candidates.csv', contentType: 'text/csv' },
      )
    expect(preview.body.data.validRows).toBe(1)

    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: preview.body.data.rows.map(({ rowNumber, normalizedData }) => ({
          rowNumber,
          normalizedData,
        })),
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      importedRows: 0,
      invalidRows: 1,
      rows: [{ status: 'invalid', errors: ['Referenced job was not found'] }],
    })
    expect(Candidate.prototype.save).not.toHaveBeenCalled()
  })

  test('does not trust client validation or allow unsupported candidate fields', async () => {
    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: [{
          rowNumber: 2,
          normalizedData: {
            name: 'Ada Lovelace',
            email: 'not-an-email',
            experience: 'Infinity',
            stage: 'Hired',
          },
          errors: [],
        }],
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      importedRows: 0,
      invalidRows: 1,
      rows: [{
        status: 'invalid',
        errors: expect.arrayContaining([
          'email must be a valid email address',
          'experience must be a non-negative number',
          'Unsupported field: stage',
        ]),
      }],
    })
    expect(Candidate.prototype.save).not.toHaveBeenCalled()
  })

  test('normalizes and imports valid preview records', async () => {
    const csv = [
      'name,email,phone,skills,experience,currentCompany,noticePeriod',
      '"  Ada   Lovelace  "," ADA@Example.com ","+1 555 123 0000","React, Node.js; MongoDB",2.5," Analytical   Engines ",14',
    ].join('\n')
    const preview = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from(csv), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })

    expect(preview.status).toBe(200)
    expect(preview.body.data).toMatchObject({
      totalRows: 1,
      validRows: 1,
      invalidRows: 0,
      rows: [{
        rowNumber: 2,
        normalizedData: {
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+15551230000',
          skills: ['React', 'Node.js', 'MongoDB'],
          experience: 2.5,
          currentCompany: 'Analytical Engines',
          noticePeriod: 14,
        },
      }],
    })

    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: preview.body.data.rows.map(({ rowNumber, normalizedData }) => ({
          rowNumber,
          normalizedData,
        })),
      })

    expect(response.status).toBe(200)
    expect(response.body.data).toMatchObject({
      totalRows: 1,
      importedRows: 1,
      invalidRows: 0,
      failedRows: 0,
      rows: [{ rowNumber: 2, status: 'imported' }],
    })
    expect(Candidate.prototype.save).toHaveBeenCalledTimes(1)
  })

  test('rejects oversized uploads and non-CSV file types', async () => {
    const oversizedResponse = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), {
        filename: 'candidates.csv',
        contentType: 'text/csv',
      })
    const wrongTypeResponse = await apiRequest('post', '/api/candidates/import/preview')
      .attach('file', Buffer.from('name,email\nAda,ada@example.com'), {
        filename: 'candidates.txt',
        contentType: 'text/plain',
      })

    expect(oversizedResponse.status).toBe(413)
    expect(oversizedResponse.body.message).toBe('CSV file must be 2 MB or smaller')
    expect(wrongTypeResponse.status).toBe(400)
  })

  test('accepts a bounded confirmation payload larger than the normal JSON limit', async () => {
    const response = await apiRequest('post', '/api/candidates/import/confirm')
      .send({
        records: [{
          rowNumber: 2,
          normalizedData: {
            name: 'A'.repeat(12_000),
            email: 'large@example.com',
          },
        }],
      })

    expect(response.status).toBe(200)
    expect(response.body.data.importedRows).toBe(1)
  })
})
