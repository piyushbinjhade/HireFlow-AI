import asyncHandler from '../middleware/asyncHandler.js'
import { selectAllowedFields } from '../utils/requestValidation.js'
import HttpError from '../utils/HttpError.js'
import { answerRecruitmentQuestion } from '../services/groqAssistantService.js'

export const chatWithRecruitmentAssistant = asyncHandler(async (req, res) => {
  const { message } = selectAllowedFields(req.body, ['message'])
  if (typeof message !== 'string') {
    throw new HttpError(400, 'message must be a string')
  }

  const result = await answerRecruitmentQuestion(message, { user: req.user })
  res.status(200).json({
    success: true,
    message: 'AI response generated successfully',
    data: {
      answer: result.answer,
      sources: result.sources,
      toolCalls: result.toolCalls,
      proposals: result.proposals,
    },
  })
})
