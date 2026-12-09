import { jest } from '@jest/globals'
import jwt from 'jsonwebtoken'

export const testJwtSecret = 'test-jwt-secret-for-auth-tests-0123456789'
export const testUserId = '507f1f77bcf86cd799439099'

export function issueTestToken({
  subject = testUserId,
  expiresIn = '1h',
  payload = {},
} = {}) {
  const options = { subject, algorithm: 'HS256' }
  if (expiresIn !== undefined) options.expiresIn = expiresIn
  return jwt.sign(payload, testJwtSecret, options)
}

export function withAuth(requestBuilder, options) {
  const token = options?.token || issueTestToken({
    subject: options?.subject || testUserId,
    expiresIn: options?.expiresIn,
    payload: options?.payload,
  })
  return requestBuilder.set('Authorization', `Bearer ${token}`)
}

export function mockAuthenticatedUser(User, overrides = {}) {
  const user = {
    _id: testUserId,
    name: 'Test Recruiter',
    email: 'recruiter@example.com',
    role: 'recruiter',
    isActive: true,
    ...overrides,
  }
  const query = {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(user),
  }
  const findById = jest.spyOn(User, 'findById').mockReturnValue(query)
  return { findById, query, user }
}
