import { Router } from 'express'
import {
  createJob,
  deleteJob,
  getJob,
  getJobs,
  updateJob,
} from '../controllers/jobsController.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'

const router = Router()

router.use(authenticate, authorizeRoles('recruiter', 'admin'))
router.route('/').post(createJob).get(getJobs)
router.route('/:id').get(getJob).put(updateJob).delete(deleteJob)

export default router
