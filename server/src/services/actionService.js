import mongoose from 'mongoose'
import Action from '../models/Action.js'
import Candidate from '../models/Candidate.js'
import HttpError from '../utils/HttpError.js'
import { selectAllowedFields, validateObjectId } from '../utils/requestValidation.js'

const candidateStages = Candidate.schema.path('stage').enumValues
const actionType = 'updateCandidateStage'
const supportedActionTypes = [actionType, 'candidate_stage_change']

function normalizeActor(actor) {
  if (
    !actor
    || typeof actor.id !== 'string'
    || !mongoose.isObjectIdOrHexString(actor.id)
  ) {
    throw new HttpError(401, 'An authenticated user is required to propose or review actions')
  }

  const role = typeof actor.role === 'string' ? actor.role.trim().toLowerCase() : ''
  if (!['recruiter', 'admin'].includes(role)) {
    throw new HttpError(403, 'You are not authorized to propose or review actions')
  }

  return {
    id: actor.id,
    role,
  }
}

function createAuditEvent(event, actor, metadata = {}) {
  return {
    event,
    actorId: actor.id,
    actorRole: actor.role,
    at: new Date(),
    metadata,
  }
}

function validateProposal(input) {
  const values = selectAllowedFields(input, ['candidateId', 'newStage'])
  const candidateId = validateObjectId(values.candidateId, 'candidateId')
  if (typeof values.newStage !== 'string' || !candidateStages.includes(values.newStage)) {
    throw new HttpError(400, `newStage must be one of: ${candidateStages.join(', ')}`)
  }
  return { candidateId, newStage: values.newStage }
}

async function setFailedStatus(actionId, actor, reason, allowedStatuses) {
  return Action.findOneAndUpdate(
    { _id: actionId, status: { $in: allowedStatuses } },
    {
      $set: {
        status: 'failed',
        failedAt: new Date(),
        failureReason: reason,
      },
      $push: {
        auditEvents: createAuditEvent('failed', actor, { reason }),
      },
    },
    { new: true, runValidators: true },
  )
}

export async function createCandidateStageProposal(input, actorInput, source = 'api') {
  const actor = normalizeActor(actorInput)
  if (source !== 'api' && source !== 'ai') {
    throw new HttpError(500, 'Unsupported action proposal source')
  }
  const { candidateId, newStage } = validateProposal(input)
  const candidate = await Candidate.findById(candidateId).select('_id name stage')
  if (!candidate) throw new HttpError(404, 'Candidate not found')
  if (candidate.stage === newStage) {
    throw new HttpError(400, 'Candidate is already in the requested stage')
  }

  const action = new Action({
    candidateId: candidate._id,
    proposedBy: actor.id,
    actionType,
    oldValue: candidate.stage,
    newValue: newStage,
    status: 'pending',
    auditEvents: [
      createAuditEvent('proposed', actor, {
        actionType,
        candidateId: String(candidate._id),
        oldValue: candidate.stage,
        newValue: newStage,
        source,
      }),
    ],
  })
  await action.save()
  return { action, candidateName: candidate.name }
}

export async function getPendingActions() {
  return Action.find({ status: 'pending' })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate({ path: 'candidateId', select: 'name stage' })
    .lean()
}

export async function approveCandidateStageAction(actionIdValue, actorInput) {
  const actor = normalizeActor(actorInput)
  const actionId = validateObjectId(actionIdValue)
  const action = await Action.findById(actionId)
  if (!action) throw new HttpError(404, 'Action proposal not found')
  if (action.status !== 'pending') {
    throw new HttpError(409, 'Action proposal is no longer pending')
  }
  if (!supportedActionTypes.includes(action.actionType)) {
    await setFailedStatus(action._id, actor, 'Unsupported action type', ['pending'])
    throw new HttpError(409, 'Action proposal contains an unsupported action type')
  }
  if (
    !candidateStages.includes(action.oldValue)
    || !candidateStages.includes(action.newValue)
    || action.oldValue === action.newValue
  ) {
    await setFailedStatus(action._id, actor, 'Invalid proposed stage values', ['pending'])
    throw new HttpError(409, 'Action proposal contains invalid stage values')
  }

  const candidate = await Candidate.findById(action.candidateId).select('_id stage')
  if (!candidate) {
    await setFailedStatus(action._id, actor, 'Candidate no longer exists', ['pending'])
    throw new HttpError(404, 'Candidate no longer exists; proposal marked failed')
  }
  if (candidate.stage !== action.oldValue) {
    await setFailedStatus(
      action._id,
      actor,
      'Candidate stage changed after the proposal was created',
      ['pending'],
    )
    throw new HttpError(409, 'Candidate stage changed after this proposal; it was marked failed')
  }

  const reviewedAt = new Date()
  const approvedAction = await Action.findOneAndUpdate(
    { _id: action._id, status: 'pending' },
    {
      $set: {
        status: 'approved',
        reviewedBy: actor.id,
        reviewedAt,
      },
      $push: {
        auditEvents: createAuditEvent('approved', actor, {
          actionType: action.actionType,
          oldValue: action.oldValue,
          newValue: action.newValue,
        }),
      },
    },
    { new: true, runValidators: true },
  )
  if (!approvedAction) {
    throw new HttpError(409, 'Action proposal was already processed by another request')
  }

  let updatedCandidate
  try {
    updatedCandidate = await Candidate.findOneAndUpdate(
      { _id: action.candidateId, stage: action.oldValue },
      { $set: { stage: action.newValue } },
      { new: true, runValidators: true },
    )
  } catch (error) {
    await setFailedStatus(
      action._id,
      actor,
      'Candidate stage update failed',
      ['approved'],
    )
    throw error
  }

  if (!updatedCandidate) {
    await setFailedStatus(
      action._id,
      actor,
      'Candidate stage changed during approval',
      ['approved'],
    )
    throw new HttpError(409, 'Candidate stage changed during approval; proposal marked failed')
  }

  const executedAction = await Action.findOneAndUpdate(
    { _id: action._id, status: 'approved' },
    {
      $set: { status: 'executed', executedAt: new Date() },
      $push: {
        auditEvents: createAuditEvent('executed', actor, {
          candidateId: String(action.candidateId),
          oldValue: action.oldValue,
          newValue: action.newValue,
        }),
      },
    },
    { new: true, runValidators: true },
  )
  if (!executedAction) {
    throw new HttpError(500, 'Candidate stage changed but the action audit could not be finalized')
  }

  return {
    action: executedAction,
    candidate: {
      id: String(updatedCandidate._id),
      stage: updatedCandidate.stage,
    },
  }
}

export async function rejectAction(actionIdValue, actorInput, reasonValue) {
  const actor = normalizeActor(actorInput)
  const actionId = validateObjectId(actionIdValue)
  let reason
  if (reasonValue !== undefined) {
    if (typeof reasonValue !== 'string' || reasonValue.trim().length > 500) {
      throw new HttpError(400, 'reason must be a string of 500 characters or fewer')
    }
    reason = reasonValue.trim() || undefined
  }

  const action = await Action.findById(actionId)
  if (!action) throw new HttpError(404, 'Action proposal not found')
  if (action.status !== 'pending') {
    throw new HttpError(409, 'Action proposal is no longer pending')
  }

  const rejectedAction = await Action.findOneAndUpdate(
    { _id: action._id, status: 'pending' },
    {
      $set: {
        status: 'rejected',
        reviewedBy: actor.id,
        reviewedAt: new Date(),
      },
      $push: {
        auditEvents: createAuditEvent('rejected', actor, {
          ...(reason ? { reason } : {}),
        }),
      },
    },
    { new: true, runValidators: true },
  )
  if (!rejectedAction) {
    throw new HttpError(409, 'Action proposal was already processed by another request')
  }

  return rejectedAction
}

