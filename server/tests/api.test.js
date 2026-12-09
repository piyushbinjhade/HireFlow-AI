import { beforeEach, describe, expect, jest, test } from '@jest/globals'
import request from 'supertest'
import { mockAuthenticatedUser, testJwtSecret, withAuth } from './authTestUtils.js'

const JOB_ID = '507f1f77bcf86cd799439011'
const CANDIDATE_ID = '507f191e810c19729de860ea'
const jobStatuses = ['Open', 'Closed']
const employmentTypes = ['Full-time', 'Part-time', 'Contract', 'Internship']
const candidateStages = ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected']

class MockJob {
  constructor(fields) {
    Object.assign(this, fields)
  }

  async save() {
    return { _id: JOB_ID, ...this }
  }

  async deleteOne() {}

  static find = jest.fn()
  static findById = jest.fn()
  static findByIdAndUpdate = jest.fn()
  static exists = jest.fn()
  static countDocuments = jest.fn()
  static schema = {
    path: (field) => ({
      enumValues: field === 'status' ? jobStatuses : employmentTypes,
    }),
  }
}

class MockCandidate {
  constructor(fields) {
    Object.assign(this, fields)
  }

  async save() {
    return { _id: CANDIDATE_ID, ...this }
  }

  static find = jest.fn()
  static findById = jest.fn()
  static findByIdAndUpdate = jest.fn()
  static findByIdAndDelete = jest.fn()
  static exists = jest.fn()
  static countDocuments = jest.fn()
  static aggregate = jest.fn()
  static schema = {
    path: () => ({ enumValues: candidateStages }),
  }
}

await jest.unstable_mockModule('../src/models/Job.js', () => ({ default: MockJob }))
await jest.unstable_mockModule('../src/models/Candidate.js', () => ({
  default: MockCandidate,
}))

const { default: app } = await import('../src/app.js')

function makeCandidateQuery(results = []) {
  const query = {
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
  }
  query.sort.mockReturnValue(query)
  query.skip.mockReturnValue(query)
  query.limit.mockResolvedValue(results)
  return query
}

const { default: User } = await import('../src/models/User.js')

function apiRequest(method, path) {
  return withAuth(request(app)[method](path))
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
  MockJob.exists.mockResolvedValue({ _id: JOB_ID })
  MockJob.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([]) })
  MockJob.findById.mockResolvedValue(null)
  MockJob.findByIdAndUpdate.mockResolvedValue(null)
  MockJob.countDocuments.mockResolvedValue(0)
  MockCandidate.find.mockReturnValue(makeCandidateQuery())
  MockCandidate.findById.mockResolvedValue(null)
  MockCandidate.findByIdAndUpdate.mockResolvedValue(null)
  MockCandidate.findByIdAndDelete.mockResolvedValue(null)
  MockCandidate.exists.mockResolvedValue(null)
  MockCandidate.countDocuments.mockResolvedValue(0)
  MockCandidate.aggregate.mockResolvedValue([])
})

describe('Jobs API', () => {
  test('creates a job and returns the created record', async () => {
    const response = await apiRequest('post', '/api/jobs')
      .send({ title: 'Backend Engineer', employmentType: 'Full-time' })

    expect(response.status).toBe(201)
    expect(response.body).toMatchObject({
      success: true,
      message: 'Job created successfully',
      data: { _id: JOB_ID, title: 'Backend Engineer' },
    })
  })

  test('filters jobs by search and status', async () => {
    const response = await apiRequest('get', '/api/jobs?search=engineer&status=Open')

    expect(response.status).toBe(200)
    expect(MockJob.find).toHaveBeenCalledWith({
      status: 'Open',
      $or: expect.arrayContaining([
        { title: /engineer/i },
        { department: /engineer/i },
        { location: /engineer/i },
        { description: /engineer/i },
      ]),
    })
  })

  test('rejects invalid status filters and malformed IDs', async () => {
    const invalidFilter = await apiRequest('get', '/api/jobs?status=Paused')
    const invalidId = await apiRequest('get', '/api/jobs/not-an-object-id')

    expect(invalidFilter.status).toBe(400)
    expect(invalidFilter.body.success).toBe(false)
    expect(invalidId.status).toBe(400)
    expect(invalidId.body.data).toBeNull()
  })

  test('does not delete a job that still has candidates', async () => {
    MockJob.findById.mockResolvedValue({
      _id: JOB_ID,
      deleteOne: jest.fn(),
    })
    MockCandidate.exists.mockResolvedValue({ _id: CANDIDATE_ID })

    const response = await apiRequest('delete', `/api/jobs/${JOB_ID}`)

    expect(response.status).toBe(409)
    expect(response.body.success).toBe(false)
  })

  test('returns a generic 500 response for unexpected database errors', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    MockJob.find.mockReturnValue({
      sort: jest.fn().mockRejectedValue(new Error('private database details')),
    })

    try {
      const response = await apiRequest('get', '/api/jobs')

      expect(response.status).toBe(500)
      expect(response.body).toEqual({
        success: false,
        message: 'An unexpected error occurred',
        data: null,
      })
    } finally {
      errorLog.mockRestore()
    }
  })
})

describe('Candidates API', () => {
  test('creates a candidate only when its referenced job exists', async () => {
    const response = await apiRequest('post', '/api/candidates')
      .send({
        name: 'Taylor Reed',
        email: 'taylor@example.com',
        jobId: JOB_ID,
      })

    expect(response.status).toBe(201)
    expect(response.body).toMatchObject({
      success: true,
      data: { _id: CANDIDATE_ID, jobId: JOB_ID },
    })
    expect(MockJob.exists).toHaveBeenCalledWith({ _id: JOB_ID })
  })

  test('returns not found when a candidate references a missing job', async () => {
    MockJob.exists.mockResolvedValue(null)

    const response = await apiRequest('post', '/api/candidates')
      .send({ name: 'Taylor Reed', email: 'taylor@example.com', jobId: JOB_ID })

    expect(response.status).toBe(404)
    expect(response.body.message).toBe('Referenced job not found')
  })

  test('filters and paginates candidates', async () => {
    MockCandidate.find.mockReturnValue(
      makeCandidateQuery([{ _id: CANDIDATE_ID, name: 'Ada Lovelace' }]),
    )
    MockCandidate.countDocuments.mockResolvedValue(7)

    const response = await apiRequest('get',
      `/api/candidates?search=Ada&stage=Interview&jobId=${JOB_ID}&page=2&limit=5`,
    )

    expect(response.status).toBe(200)
    expect(response.body.data.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 7,
      totalPages: 2,
    })
    expect(MockCandidate.find).toHaveBeenCalledWith({
      stage: 'Interview',
      jobId: JOB_ID,
      $or: expect.arrayContaining([
        { name: /Ada/i },
        { email: /Ada/i },
        { phone: /Ada/i },
        { currentCompany: /Ada/i },
        { skills: /Ada/i },
      ]),
    })
  })

  test('rejects arbitrary stage changes and invalid pagination', async () => {
    const invalidStage = await apiRequest('patch', `/api/candidates/${CANDIDATE_ID}/stage`)
      .send({ stage: 'Promoted' })
    const invalidPage = await apiRequest('get', '/api/candidates?page=0')

    expect(invalidStage.status).toBe(400)
    expect(MockCandidate.findByIdAndUpdate).not.toHaveBeenCalled()
    expect(invalidPage.status).toBe(400)
  })

  test('updates a candidate stage when it is in the allowed enum', async () => {
    MockCandidate.findByIdAndUpdate.mockResolvedValue({
      _id: CANDIDATE_ID,
      stage: 'Interview',
    })

    const response = await apiRequest('patch', `/api/candidates/${CANDIDATE_ID}/stage`)
      .send({ stage: 'Interview' })

    expect(response.status).toBe(200)
    expect(response.body.data.stage).toBe('Interview')
  })
})

describe('Dashboard API', () => {
  test('returns totals and a count for every candidate stage', async () => {
    MockJob.countDocuments
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(5)
    MockCandidate.countDocuments
      .mockResolvedValueOnce(24)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(2)
    MockCandidate.aggregate.mockResolvedValue([
      { _id: 'Interview', count: 4 },
      { _id: 'Hired', count: 2 },
    ])

    const response = await apiRequest('get', '/api/dashboard/stats')

    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({
      success: true,
      data: {
        totalJobs: 8,
        openJobs: 5,
        totalCandidates: 24,
        interviews: 4,
        hired: 2,
        candidatesByStage: {
          Applied: 0,
          Screening: 0,
          Interview: 4,
          Offered: 0,
          Hired: 2,
          Rejected: 0,
        },
      },
    })
  })
})
