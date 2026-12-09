import { Router } from 'express'
import {
  deleteDocument,
  getDocuments,
  uploadDocument,
} from '../controllers/documentsController.js'
import uploadPdf from '../middleware/pdfUpload.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'

const router = Router()

router.use(authenticate, authorizeRoles('recruiter', 'admin'))
router.post('/upload', uploadPdf, uploadDocument)
router.get('/', getDocuments)
router.delete('/:id', deleteDocument)

export default router
