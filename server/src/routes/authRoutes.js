import { Router } from 'express'
import {
  getCurrentUser,
  login,
  register,
} from '../controllers/authController.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'
import { loginRateLimit } from '../middleware/loginRateLimit.js'

const router = Router()

router.post('/register', register)
router.post('/login', loginRateLimit, login)
router.get('/me', authenticate, authorizeRoles('recruiter', 'admin'), getCurrentUser)

export default router
