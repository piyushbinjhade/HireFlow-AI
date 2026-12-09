import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import app from '../src/app.js'
import Action from '../src/models/Action.js'
import Candidate from '../src/models/Candidate.js'
import User from '../src/models/User.js'
import {
  issueTestToken,
  mockAuthenticatedUser,
  testJwtSecret,
  testUserId,
  withAuth,
} from './authTestUtils.js'

const actionId = '507f1f77bcf86cd799439012'
const candidateId = '507f191e810c19729de860ea'

function tokenFor(subject = testUserId) {
  return issueTestToken({ subject })
}

function candidateLookup(candidate) {
  const query = { select: jest.fn().mockResolvedValue(candidate) }
  const findById = jest.spyOn(Candidate, 'findById').mockReturnValue(query)
  return { findById, query }
}

function pendingAction(overrides = {}) {
  return {
    _id: actionId,
    candidateId,
    proposedBy: testUserId,
    actionType: 'updateCandidateStage',
    oldValue: 'Applied',
    newValue: 'Interview',
    status: 'pending',
    ...overrides,
  }
}

beforeEach(() => {
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('/api/actions', () => {
  test('approves a pending proposal and conditionally updates only the expected candidate stage', async () => {
    const action = pendingAction({ actionType: 'candidate_stage_change' })
    jest.spyOn(Action, 'findById').mockResolvedValue(action)
    const { query } = candidateLookup({ _id: candidateId, stage: 'Applied' })
    const approvedAction = { ...action, status: 'approved', reviewedBy: testUserId }
    const executedAction = { ...approvedAction, status: 'executed' }
    const findOneAndUpdate = jest.spyOn(Action, 'findOneAndUpdate')
      .mockResolvedValueOnce(approvedAction)
      .mockResolvedValueOnce(executedAction)
    const updatedCandidate = { _id: candidateId, stage: 'Interview' }
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')
      .mockResolvedValue(updatedCandidate)

    const response = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: tokenFor() },
    )

    expect(response.status).toBe(200)
    expect(response.body.data.action.status).toBe('executed')
    expect(response.body.data.candidate).toEqual({ id: candidateId, stage: 'Interview' })
    expect(query.select).toHaveBeenCalledWith('_id stage')
    expect(findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: actionId, status: 'pending' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'approved',
          reviewedBy: testUserId,
        }),
      }),
      { new: true, runValidators: true },
    )
    expect(candidateUpdate).toHaveBeenCalledWith(
      { _id: candidateId, stage: 'Applied' },
      { $set: { stage: 'Interview' } },
      { new: true, runValidators: true },
    )
    expect(findOneAndUpdate.mock.calls[1][0]).toEqual({
      _id: actionId,
      status: 'approved',
    })
  })

  test('marks a stale proposal failed when the candidate changes during approval', async () => {
    const action = pendingAction()
    jest.spyOn(Action, 'findById').mockResolvedValue(action)
    candidateLookup({ _id: candidateId, stage: 'Applied' })
    const failedAction = { ...action, status: 'failed' }
    const actionUpdate = jest.spyOn(Action, 'findOneAndUpdate')
      .mockResolvedValueOnce({ ...action, status: 'approved' })
      .mockResolvedValueOnce(failedAction)
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate').mockResolvedValue(null)

    const response = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: tokenFor() },
    )

    expect(response.status).toBe(409)
    expect(response.body.message).toMatch(/changed during approval/i)
    expect(candidateUpdate).toHaveBeenCalledWith(
      { _id: candidateId, stage: 'Applied' },
      { $set: { stage: 'Interview' } },
      { new: true, runValidators: true },
    )
    expect(actionUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: actionId, status: { $in: ['approved'] } },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'failed' }),
      }),
      { new: true, runValidators: true },
    )
  })

  test('marks a proposal failed when the candidate stage was already changed', async () => {
    const action = pendingAction()
    jest.spyOn(Action, 'findById').mockResolvedValue(action)
    candidateLookup({ _id: candidateId, stage: 'Screening' })
    const actionUpdate = jest.spyOn(Action, 'findOneAndUpdate').mockResolvedValue({
      ...action,
      status: 'failed',
    })
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')

    const response = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: tokenFor() },
    )

    expect(response.status).toBe(409)
    expect(response.body.message).toMatch(/changed after this proposal/i)
    expect(candidateUpdate).not.toHaveBeenCalled()
    expect(actionUpdate).toHaveBeenCalledWith(
      { _id: actionId, status: { $in: ['pending'] } },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'failed' }),
      }),
      { new: true, runValidators: true },
    )
  })

  test('rejects repeated approval and prevents a second candidate update', async () => {
    jest.spyOn(Action, 'findById').mockResolvedValue(pendingAction({ status: 'executed' }))
    const candidateLookupSpy = jest.spyOn(Candidate, 'findById')
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')

    const response = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: tokenFor() },
    )

    expect(response.status).toBe(409)
    expect(candidateLookupSpy).not.toHaveBeenCalled()
    expect(candidateUpdate).not.toHaveBeenCalled()
  })

  test('requires authentication and recruiter/admin authorization for pending and review endpoints', async () => {
    const findById = jest.spyOn(Action, 'findById')
    const findPending = jest.spyOn(Action, 'find')
    const missingToken = await request(app).post(`/api/actions/${actionId}/approve`)
    const missingPending = await request(app).get('/api/actions/pending')
    mockAuthenticatedUser(User, { role: 'viewer' })
    const unauthorizedRole = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: tokenFor() },
    )
    const unauthorizedReject = await withAuth(
      request(app).post(`/api/actions/${actionId}/reject`),
      { token: tokenFor() },
    )
    const unauthorizedPending = await withAuth(
      request(app).get('/api/actions/pending'),
      { token: tokenFor() },
    )
    const nonExpiringToken = jwt.sign(
      {},
      testJwtSecret,
      { subject: testUserId, algorithm: 'HS256' },
    )
    const missingExpiry = await withAuth(
      request(app).post(`/api/actions/${actionId}/approve`),
      { token: nonExpiringToken },
    )

    expect(missingToken.status).toBe(401)
    expect(missingPending.status).toBe(401)
    expect(unauthorizedRole.status).toBe(403)
    expect(unauthorizedReject.status).toBe(403)
    expect(unauthorizedPending.status).toBe(403)
    expect(missingExpiry.status).toBe(401)
    expect(findById).not.toHaveBeenCalled()
    expect(findPending).not.toHaveBeenCalled()
  })

  test('rejects a pending proposal and records the rejecting reviewer', async () => {
    const action = pendingAction()
    jest.spyOn(Action, 'findById').mockResolvedValue(action)
    const rejectedAction = {
      ...action,
      status: 'rejected',
      reviewedBy: testUserId,
    }
    const actionUpdate = jest.spyOn(Action, 'findOneAndUpdate').mockResolvedValue(rejectedAction)
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')

    const response = await withAuth(
      request(app).post(`/api/actions/${actionId}/reject`),
      { token: tokenFor() },
    ).send({ reason: 'Role requirements changed' })

    expect(response.status).toBe(200)
    expect(response.body.data.status).toBe('rejected')
    expect(actionUpdate).toHaveBeenCalledWith(
      { _id: actionId, status: 'pending' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'rejected',
          reviewedBy: testUserId,
        }),
        $push: {
          auditEvents: expect.objectContaining({
            event: 'rejected',
            actorId: testUserId,
            metadata: { reason: 'Role requirements changed' },
          }),
        },
      }),
      { new: true, runValidators: true },
    )
    expect(candidateUpdate).not.toHaveBeenCalled()
  })

  test('creates an authenticated pending proposal from server-read candidate state only', async () => {
    candidateLookup({ _id: candidateId, name: 'Taylor Reed', stage: 'Applied' })
    const actionSave = jest.spyOn(Action.prototype, 'save').mockImplementation(async function () {
      this._id = actionId
      return this
    })
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')

    const response = await withAuth(
      request(app).post('/api/actions/propose'),
      { token: tokenFor() },
    ).send({ candidateId, newStage: 'Interview' })

    expect(response.status).toBe(201)
    expect(response.body.data).toMatchObject({
      candidateId,
      proposedBy: testUserId,
      oldValue: 'Applied',
      newValue: 'Interview',
      status: 'pending',
      candidateName: 'Taylor Reed',
    })
    expect(actionSave.mock.contexts[0].auditEvents[0]).toMatchObject({
      event: 'proposed',
      metadata: { source: 'api', oldValue: 'Applied', newValue: 'Interview' },
    })
    expect(String(actionSave.mock.contexts[0].auditEvents[0].actorId)).toBe(testUserId)
    expect(candidateUpdate).not.toHaveBeenCalled()
  })

  test('rejects invalid candidate IDs and stages before reading or changing candidates', async () => {
    const candidateFind = jest.spyOn(Candidate, 'findById')
    const actionSave = jest.spyOn(Action.prototype, 'save')
    const invalidId = await withAuth(
      request(app).post('/api/actions/propose'),
      { token: tokenFor() },
    ).send({ candidateId: 'invalid', newStage: 'Interview' })
    const invalidStage = await withAuth(
      request(app).post('/api/actions/propose'),
      { token: tokenFor() },
    ).send({ candidateId, newStage: 'Promoted' })

    expect(invalidId.status).toBe(400)
    expect(invalidStage.status).toBe(400)
    expect(candidateFind).not.toHaveBeenCalled()
    expect(actionSave).not.toHaveBeenCalled()
  })

  test('requires authentication and rejects client-supplied state or action metadata', async () => {
    const candidateFind = jest.spyOn(Candidate, 'findById')
    const actionSave = jest.spyOn(Action.prototype, 'save')
    const missingToken = await request(app)
      .post('/api/actions/propose')
      .send({ candidateId, newStage: 'Interview' })
    const forgedValues = await withAuth(
      request(app).post('/api/actions/propose'),
      { token: tokenFor() },
    ).send({
        candidateId,
        newStage: 'Interview',
        oldValue: 'Rejected',
        status: 'executed',
        proposedBy: 'someone-else',
      })

    expect(missingToken.status).toBe(401)
    expect(forgedValues.status).toBe(400)
    expect(candidateFind).not.toHaveBeenCalled()
    expect(actionSave).not.toHaveBeenCalled()
  })
})
