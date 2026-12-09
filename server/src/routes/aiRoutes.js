import { Router } from 'express'
import { chatWithRecruitmentAssistant } from '../controllers/aiChatController.js'
import { authenticate, authorizeRoles } from '../middleware/authentication.js'

const router = Router()

router.use(authenticate, authorizeRoles('recruiter', 'admin'))
router.post('/chat', chatWithRecruitmentAssistant)

export default router
