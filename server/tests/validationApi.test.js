import { beforeEach, describe, expect, test } from '@jest/globals'
import request from 'supertest'
import app from '../src/app.js'
import User from '../src/models/User.js'
import { mockAuthenticatedUser, testJwtSecret, withAuth } from './authTestUtils.js'

beforeEach(() => {
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
})

describe('API request validation', () => {
  test('returns field details when a required job title is missing', async () => {
    const response = await withAuth(request(app).post('/api/jobs')).send({})

    expect(response.status).toBe(400)
    expect(response.body).toMatchObject({
      success: false,
      message: 'Validation failed',
      data: { errors: { title: 'Job title is required' } },
    })
  })

  test('rejects invalid candidate email through Mongoose validation', async () => {
    const response = await withAuth(request(app).post('/api/candidates'))
      .send({ name: 'Taylor Reed', email: 'not-an-email' })

    expect(response.status).toBe(400)
    expect(response.body.success).toBe(false)
    expect(response.body.data.errors.email).toBe('Please provide a valid email address')
  })

  test('rejects a malformed job reference before saving a candidate', async () => {
    const response = await withAuth(request(app).post('/api/candidates'))
      .send({ name: 'Taylor Reed', email: 'taylor@example.com', jobId: 'not-an-id' })

    expect(response.status).toBe(400)
    expect(response.body.message).toBe('jobId must be a valid MongoDB ObjectId')
  })
})
