import 'dotenv/config'
import mongoose from 'mongoose'
import User from '../src/models/User.js'
import { getJwtSecret, hashPassword, normalizeEmail } from '../src/services/authService.js'
import { connectDB } from '../src/config/db.js'

async function bootstrapAdmin() {
  getJwtSecret()
  const email = normalizeEmail(process.env.ADMIN_EMAIL)
  const passwordHash = await hashPassword(process.env.ADMIN_PASSWORD)
  await connectDB()

  if (await User.exists({ role: 'admin' })) {
    throw new Error('An admin account already exists; bootstrap is one-time and will not promote users')
  }
  if (await User.exists({ email })) {
    throw new Error('ADMIN_EMAIL already belongs to an account; no role changes were made')
  }

  const localPart = email.split('@')[0]
  const name = localPart.length >= 2
    ? localPart.slice(0, 100)
    : 'HireFlow Admin'
  const user = await new User({
    name,
    email,
    passwordHash,
    role: 'admin',
    isActive: true,
  }).save()

  console.log(`Created the initial HireFlow admin account for ${user.email}`)
}

try {
  await bootstrapAdmin()
} catch (error) {
  console.error(`Admin bootstrap failed: ${error.message}`)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
