import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import HttpError from '../utils/HttpError.js'
import { selectAllowedFields } from '../utils/requestValidation.js'

const passwordRounds = 12
const passwordMinimumLength = 12
const passwordMaximumLength = 128
const passwordMaximumBytes = 72
const accessTokenLifetime = '15m'

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim()
  if (
    !secret
    || secret.toLowerCase() === 'your_jwt_secret'
    || Buffer.byteLength(secret, 'utf8') < 32
  ) {
    throw new HttpError(503, 'Configure JWT_SECRET with a random value of at least 32 characters')
  }
  return secret
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'email must be a string')
  }
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'email must be a valid email address')
  }
  return email
}

export function validateName(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'name must be a string')
  const name = value.trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 100) {
    throw new HttpError(400, 'name must contain 2 to 100 characters')
  }
  return name
}

export function validatePassword(value) {
  if (
    typeof value !== 'string'
    || value.length < passwordMinimumLength
    || value.length > passwordMaximumLength
    || Buffer.byteLength(value, 'utf8') > passwordMaximumBytes
  ) {
    throw new HttpError(
      400,
      `password must contain ${passwordMinimumLength} to ${passwordMaximumLength} characters and at most ${passwordMaximumBytes} UTF-8 bytes`,
    )
  }
  return value
}

export async function hashPassword(password) {
  return bcrypt.hash(validatePassword(password), passwordRounds)
}

export function serializeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  }
}

export function createAccessToken(userId) {
  const subject = String(userId)
  if (!subject) throw new HttpError(500, 'Cannot issue an access token without a user ID')

  return jwt.sign({}, getJwtSecret(), {
    subject,
    expiresIn: accessTokenLifetime,
    algorithm: 'HS256',
  })
}

export async function registerUser(input) {
  getJwtSecret()
  const values = selectAllowedFields(input, ['name', 'email', 'password'], {
    requireNonEmpty: true,
  })
  const name = validateName(values.name)
  const email = normalizeEmail(values.email)
  const password = validatePassword(values.password)

  if (await User.exists({ email })) {
    throw new HttpError(409, 'An account with this email already exists')
  }

  const user = new User({
    name,
    email,
    passwordHash: await bcrypt.hash(password, passwordRounds),
    role: 'recruiter',
    isActive: true,
  })
  try {
    await user.save()
  } catch (error) {
    if (error?.code === 11000 && error.keyPattern?.email !== undefined) {
      throw new HttpError(409, 'An account with this email already exists')
    }
    throw error
  }

  return {
    user: serializeUser(user),
    token: createAccessToken(user._id),
  }
}

export async function loginUser(input) {
  getJwtSecret()
  const values = selectAllowedFields(input, ['email', 'password'], {
    requireNonEmpty: true,
  })
  const email = normalizeEmail(values.email)
  const password = validatePassword(values.password)
  const user = await User.findOne({ email }).select('+passwordHash')

  if (!user) throw new HttpError(401, 'Invalid email or password')
  const passwordMatches = await bcrypt.compare(password, user.passwordHash)
  if (!passwordMatches || !user.isActive) {
    throw new HttpError(401, 'Invalid email or password')
  }

  return {
    user: serializeUser(user),
    token: createAccessToken(user._id),
  }
}
