import { Router } from 'express'
import {
  createCandidate,
  deleteCandidate,
  getCandidate,
  getCandidates,
  updateCandidate,
  updateCandidateStage,
} from '../controllers/candidatesController.js'
import {
  confirmCandidateImport,
  previewCandidateImport,
} from '../controllers/candidateImportController.js'
import uploadCandidateCsv from '../middleware/candidateCsvUpload.js'

const router = Router()

router.post('/import/preview', uploadCandidateCsv, previewCandidateImport)
router.post('/import/confirm', confirmCandidateImport)
router.route('/').post(createCandidate).get(getCandidates)
router.patch('/:id/stage', updateCandidateStage)
router
  .route('/:id')
  .get(getCandidate)
  .put(updateCandidate)
  .delete(deleteCandidate)

export default router
