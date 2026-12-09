import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import app from '../src/app.js'
import Action from '../src/models/Action.js'
import User from '../src/models/User.js'
import {
  issueTestToken,
  mockAuthenticatedUser,
  testJwtSecret,
  testUserId,
  withAuth,
} from './authTestUtils.js'
import { resetLoginRateLimit } from '../src/middleware/loginRateLimit.js'

const password = 'Correct-Horse-Battery-2026'

function makeLoginQuery(user) {
  return {
    select: jest.fn().mockResolvedValue(user),
  }
}

function mockUserById(user) {
  const query = {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(user),
  }
  const findById = jest.spyOn(User, 'findById').mockReturnValue(query)
  return { findById, query }
}

beforeEach(() => {
  process.env.JWT_SECRET = testJwtSecret
  process.env.CLIENT_URL = 'http://localhost:5173'
  resetLoginRateLimit()
})

afterEach(() => {
  jest.restoreAllMocks()
  resetLoginRateLimit()
})

describe('/api/auth', () => {
  test('registers a normalized recruiter, hashes the password, and issues a subject-only short-lived token', async () => {
    jest.spyOn(User, 'exists').mockResolvedValue(null)
    const save = jest.spyOn(User.prototype, 'save').mockImplementation(async function () {
      return this
    })

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: '  Taylor   Reed ',
        email: '  TAYLOR@Example.com ',
        password,
      })

    expect(response.status).toBe(201)
    expect(response.body.data.user).toMatchObject({
      name: 'Taylor Reed',
      email: 'taylor@example.com',
      role: 'recruiter',
    })
    expect(response.body.data.user).not.toHaveProperty('passwordHash')

    const savedUser = save.mock.contexts[0]
    expect(savedUser.role).toBe('recruiter')
    expect(savedUser.isActive).toBe(true)
    expect(await bcrypt.compare(password, savedUser.passwordHash)).toBe(true)

    const claims = jwt.decode(response.body.data.token)
    expect(claims.sub).toBe(String(savedUser._id))
    expect(Object.keys(claims).sort()).toEqual(['exp', 'iat', 'sub'])
    expect(claims.exp - claims.iat).toBe(15 * 60)
    expect(response.body.data.token).toBeTruthy()
  })

  test('rejects duplicate email registration and public role escalation attempts', async () => {
    const exists = jest.spyOn(User, 'exists').mockResolvedValue({ _id: testUserId })
    const save = jest.spyOn(User.prototype, 'save')
    const duplicate = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Taylor Reed', email: 'recruiter@example.com', password })
    const escalated = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Taylor Reed',
        email: 'new@example.com',
        password,
        role: 'admin',
      })

    expect(duplicate.status).toBe(409)
    expect(escalated.status).toBe(400)
    expect(save).not.toHaveBeenCalled()
    expect(exists).toHaveBeenCalledTimes(1)
  })

  test('login rejects an incorrect password with a generic credential error', async () => {
    const passwordHash = await bcrypt.hash(password, 4)
    const findOne = jest.spyOn(User, 'findOne')
      .mockReturnValue(makeLoginQuery({
        _id: testUserId,
        email: 'recruiter@example.com',
        name: 'Test Recruiter',
        role: 'recruiter',
        isActive: true,
        passwordHash,
      }))

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'RECRUITER@example.com', password: 'Incorrect-Password-2026' })

    expect(response.status).toBe(401)
    expect(response.body.message).toBe('Invalid email or password')
    expect(findOne).toHaveBeenCalledWith({ email: 'recruiter@example.com' })
  })

  test('login returns a safe user and /me reloads the current database role', async () => {
    const passwordHash = await bcrypt.hash(password, 4)
    const user = {
      _id: testUserId,
      name: 'HireFlow Admin',
      email: 'admin@example.com',
      role: 'admin',
      isActive: true,
      passwordHash,
    }
    const findOne = jest.spyOn(User, 'findOne').mockReturnValue(makeLoginQuery(user))

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ADMIN@example.com', password })

    expect(login.status).toBe(200)
    expect(login.body.data.user).toEqual({
      id: testUserId,
      name: 'HireFlow Admin',
      email: 'admin@example.com',
      role: 'admin',
    })
    expect(login.body.data.user).not.toHaveProperty('passwordHash')
    expect(findOne.mock.results[0].value.select).toHaveBeenCalledWith('+passwordHash')

    const claims = jwt.decode(login.body.data.token)
    expect(Object.keys(claims).sort()).toEqual(['exp', 'iat', 'sub'])
    const currentUser = mockUserById(user)
    const me = await withAuth(request(app).get('/api/auth/me'), {
      token: login.body.data.token,
    })

    expect(me.status).toBe(200)
    expect(me.body.data.user).toEqual({
      id: testUserId,
      name: 'HireFlow Admin',
      email: 'admin@example.com',
      role: 'admin',
    })
    expect(me.body.data.user).not.toHaveProperty('passwordHash')
    expect(currentUser.findById).toHaveBeenCalledWith(testUserId)
    expect(currentUser.query.select).toHaveBeenCalledWith('_id name email role isActive')
  })

  test('rejects invalid and expired tokens before loading a user', async () => {
    const findById = jest.spyOn(User, 'findById')
    const invalid = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-jwt')
    const expiredToken = jwt.sign({}, testJwtSecret, {
      subject: testUserId,
      expiresIn: -1,
      algorithm: 'HS256',
    })
    const expired = await withAuth(request(app).get('/api/auth/me'), {
      token: expiredToken,
    })

    expect(invalid.status).toBe(401)
    expect(expired.status).toBe(401)
    expect(findById).not.toHaveBeenCalled()
  })

  test('rejects inactive accounts and denies database roles outside recruiter/admin', async () => {
    mockUserById({
      _id: testUserId,
      name: 'Inactive Recruiter',
      email: 'inactive@example.com',
      role: 'recruiter',
      isActive: false,
    })
    const inactive = await withAuth(request(app).get('/api/auth/me'), {
      token: issueTestToken(),
    })

    const actionFind = jest.spyOn(Action, 'find')
    mockUserById({
      _id: testUserId,
      name: 'Unsupported Role',
      email: 'unsupported@example.com',
      role: 'auditor',
      isActive: true,
    })
    const unauthorized = await withAuth(request(app).get('/api/actions/pending'), {
      token: issueTestToken({ payload: { role: 'admin' } }),
    })

    expect(inactive.status).toBe(401)
    expect(unauthorized.status).toBe(403)
    expect(actionFind).not.toHaveBeenCalled()
  })

  test('ignores client role claims and headers, and rejects role data in login requests', async () => {
    mockAuthenticatedUser(User, { role: 'recruiter' })
    const token = issueTestToken({ payload: { role: 'admin', isAdmin: true } })
    const me = await withAuth(request(app).get('/api/auth/me'), { token })
      .set('X-Role', 'admin')
    const loginRole = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'recruiter@example.com',
        password,
        role: 'admin',
      })

    expect(me.status).toBe(200)
    expect(me.body.data.user.role).toBe('recruiter')
    expect(loginRole.status).toBe(400)
  })

  test('limits repeated login attempts and allows CORS preflight for Authorization', async () => {
    jest.spyOn(User, 'findOne').mockReturnValue(makeLoginQuery(null))
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ email: 'recruiter@example.com', password })
      expect(response.status).toBe(401)
    }
    const limited = await request(app)
      .post('/api/auth/login')
      .send({ email: 'recruiter@example.com', password })
    const preflight = await request(app)
      .options('/api/jobs')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization')

    expect(limited.status).toBe(429)
    expect(limited.headers['retry-after']).toBeTruthy()
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect(preflight.headers['access-control-allow-headers']).toMatch(/authorization/i)
  })
})
