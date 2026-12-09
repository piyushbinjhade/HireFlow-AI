import { Router } from 'express'
import {
  createJob,
  deleteJob,
  getJob,
  getJobs,
  updateJob,
} from '../controllers/jobsController.js'

const router = Router()

router.route('/').post(createJob).get(getJobs)
router.route('/:id').get(getJob).put(updateJob).delete(deleteJob)

export default router
