import { Router } from 'express'
import { chatWithRecruitmentAssistant } from '../controllers/aiChatController.js'

const router = Router()

router.post('/chat', chatWithRecruitmentAssistant)

export default router
