import mongoose from 'mongoose'
import Candidate from './Candidate.js'

const candidateStages = Candidate.schema.path('stage').enumValues
const actionStatuses = ['pending', 'approved', 'rejected', 'executed', 'failed']
const supportedActionTypes = ['updateCandidateStage', 'candidate_stage_change']

const auditEventSchema = new mongoose.Schema(
  {
    event: {
      type: String,
      enum: ['proposed', 'approved', 'rejected', 'executed', 'failed'],
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actorRole: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },
    at: {
      type: Date,
      required: true,
      default: Date.now,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  { _id: false },
)

const actionSchema = new mongoose.Schema(
  {
    candidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Candidate',
      required: true,
    },
    proposedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actionType: {
      type: String,
      enum: supportedActionTypes,
      required: true,
    },
    oldValue: {
      type: String,
      enum: candidateStages,
      required: true,
    },
    newValue: {
      type: String,
      enum: candidateStages,
      required: true,
    },
    status: {
      type: String,
      enum: actionStatuses,
      default: 'pending',
      required: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    reviewedAt: Date,
    executedAt: Date,
    failedAt: Date,
    failureReason: { type: String, trim: true, maxlength: 500 },
    auditEvents: {
      type: [auditEventSchema],
      default: [],
    },
  },
  { timestamps: true },
)

actionSchema.index({ status: 1, createdAt: -1 })
actionSchema.index({ candidateId: 1, createdAt: -1 })
actionSchema.index({ proposedBy: 1, createdAt: -1 })

const Action = mongoose.models.Action || mongoose.model('Action', actionSchema)

export default Action
