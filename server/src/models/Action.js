import mongoose from 'mongoose'
import Candidate from './Candidate.js'

const candidateStages = Candidate.schema.path('stage').enumValues
const actionStatuses = ['pending', 'approved', 'rejected', 'executed', 'failed']

const auditEventSchema = new mongoose.Schema(
  {
    event: {
      type: String,
      enum: ['proposed', 'approved', 'rejected', 'executed', 'failed'],
      required: true,
    },
    actorId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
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
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    actionType: {
      type: String,
      enum: ['candidate_stage_change'],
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
    approvedBy: { type: String, trim: true, maxlength: 255 },
    approvedAt: Date,
    rejectedBy: { type: String, trim: true, maxlength: 255 },
    rejectedAt: Date,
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

const Action = mongoose.models.Action || mongoose.model('Action', actionSchema)

export default Action
