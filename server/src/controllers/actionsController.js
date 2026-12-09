import asyncHandler from '../middleware/asyncHandler.js'
import {
  approveCandidateStageAction,
  createCandidateStageProposal,
  getPendingActions,
  rejectAction,
} from '../services/actionService.js'
import { selectAllowedFields } from '../utils/requestValidation.js'

export const proposeAction = asyncHandler(async (req, res) => {
  const { action, candidateName } = await createCandidateStageProposal(req.body, req.user, 'api')
  res.status(201).json({
    success: true,
    message: 'Candidate stage change proposed for approval',
    data: {
      ...action.toObject(),
      candidateName,
    },
  })
})

export const listPendingActions = asyncHandler(async (req, res) => {
  const actions = await getPendingActions()
  res.status(200).json({
    success: true,
    message: 'Pending actions retrieved successfully',
    data: actions,
  })
})

export const approveAction = asyncHandler(async (req, res) => {
  const result = await approveCandidateStageAction(req.params.id, req.user)
  res.status(200).json({
    success: true,
    message: 'Candidate stage change approved and executed',
    data: result,
  })
})

export const rejectPendingAction = asyncHandler(async (req, res) => {
  const body = selectAllowedFields(req.body ?? {}, ['reason'])
  const action = await rejectAction(req.params.id, req.user, body.reason)
  res.status(200).json({
    success: true,
    message: 'Action proposal rejected',
    data: action,
  })
})
