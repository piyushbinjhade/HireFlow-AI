import { Router } from 'express'
import { getDashboardStats } from '../controllers/dashboardController.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'

const router = Router()

router.use(authenticate, authorizeRoles('recruiter', 'admin'))
router.get('/stats', getDashboardStats)

export default router
