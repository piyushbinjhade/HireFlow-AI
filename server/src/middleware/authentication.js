import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import User from '../models/User.js'
import asyncHandler from './asyncHandler.js'
import { getJwtSecret, serializeUser } from '../services/authService.js'
import HttpError from '../utils/HttpError.js'

function getBearerToken(req) {
  const authorization = req.get('authorization')
  const match = typeof authorization === 'string'
    ? authorization.match(/^Bearer\s+(\S+)$/i)
    : null
  if (!match) throw new HttpError(401, 'A valid Bearer token is required')
  return match[1]
}

function verifyAccessToken(token) {
  try {
    const claims = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] })
    if (
      !claims
      || typeof claims !== 'object'
      || typeof claims.sub !== 'string'
      || !mongoose.isObjectIdOrHexString(claims.sub)
      || !Number.isSafeInteger(claims.exp)
    ) {
      throw new HttpError(401, 'The access token is invalid')
    }
    return claims
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      throw new HttpError(401, 'The access token is invalid or expired')
    }
    throw error
  }
}

export const authenticate = asyncHandler(async (req, res, next) => {
  const claims = verifyAccessToken(getBearerToken(req))
  const user = await User.findById(claims.sub)
    .select('_id name email role isActive')
    .lean()
  if (!user || user.isActive !== true) {
    throw new HttpError(401, 'The account is invalid or inactive')
  }
  req.user = serializeUser(user)
  next()
})

export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      next(new HttpError(401, 'Authentication is required'))
      return
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new HttpError(403, 'You are not authorized to perform this action'))
      return
    }
    next()
  }
}
