import { Router } from 'express'
import {
  approveAction,
  listPendingActions,
  proposeAction,
  rejectPendingAction,
} from '../controllers/actionsController.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'

const router = Router()
const recruiterOrAdmin = authorizeRoles('recruiter', 'admin')

router.use(authenticate, recruiterOrAdmin)
router.post('/propose', proposeAction)
router.get('/pending', listPendingActions)
router.post('/:id/approve', approveAction)
router.post('/:id/reject', rejectPendingAction)

export default router
