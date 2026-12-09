import HttpError from '../utils/HttpError.js'

const windowMs = 15 * 60 * 1000
const maximumAttempts = 10
const maximumBuckets = 10_000
const attemptsByIp = new Map()

function getClientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

function pruneBuckets(now) {
  for (const [key, bucket] of attemptsByIp) {
    if (bucket.resetAt <= now) attemptsByIp.delete(key)
  }
  if (attemptsByIp.size >= maximumBuckets) {
    const oldestKey = attemptsByIp.keys().next().value
    if (oldestKey !== undefined) attemptsByIp.delete(oldestKey)
  }
}

export function loginRateLimit(req, res, next) {
  const now = Date.now()
  const key = getClientKey(req)
  let bucket = attemptsByIp.get(key)

  if (!bucket || bucket.resetAt <= now) {
    pruneBuckets(now)
    bucket = { count: 0, resetAt: now + windowMs }
    attemptsByIp.set(key, bucket)
  }

  if (bucket.count >= maximumAttempts) {
    res.set('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)))
    next(new HttpError(429, 'Too many login attempts; try again later'))
    return
  }

  bucket.count += 1
  next()
}

export function clearLoginAttempts(req) {
  attemptsByIp.delete(getClientKey(req))
}

export function resetLoginRateLimit() {
  attemptsByIp.clear()
}
