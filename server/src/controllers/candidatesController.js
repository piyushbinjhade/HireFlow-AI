import mongoose from 'mongoose'
import Candidate from '../models/Candidate.js'
import Job from '../models/Job.js'
import asyncHandler from '../middleware/asyncHandler.js'
import HttpError from '../utils/HttpError.js'
import {
  parseEnumFilter,
  parsePagination,
  parseSearch,
  selectAllowedFields,
  validateObjectId,
  validateEnumFields,
} from '../utils/requestValidation.js'

const candidateFields = [
  'name',
  'email',
  'phone',
  'skills',
  'experience',
  'currentCompany',
  'noticePeriod',
  'resumeUrl',
  'jobId',
  'stage',
]
const candidateUpdateFields = candidateFields.filter((field) => field !== 'stage')
const candidateStages = Candidate.schema.path('stage').enumValues

async function validateJobReference(jobId) {
  if (jobId === undefined || jobId === null) return

  if (!mongoose.isObjectIdOrHexString(jobId)) {
    throw new HttpError(400, 'jobId must be a valid MongoDB ObjectId')
  }

  const jobExists = await Job.exists({ _id: jobId })
  if (!jobExists) throw new HttpError(404, 'Referenced job not found')
}

export const createCandidate = asyncHandler(async (req, res) => {
  const candidateData = selectAllowedFields(req.body, candidateFields)
  validateEnumFields(candidateData, { stage: candidateStages })
  await validateJobReference(candidateData.jobId)
  const candidate = await new Candidate(candidateData).save()

  res.status(201).json({
    success: true,
    message: 'Candidate created successfully',
    data: candidate,
  })
})

export const getCandidates = asyncHandler(async (req, res) => {
  const search = parseSearch(req.query.search)
  const stage = parseEnumFilter(req.query.stage, candidateStages, 'stage')
  const { page, limit, skip } = parsePagination(req.query)
  const filter = {}

  if (search) {
    filter.$or = ['name', 'email', 'phone', 'currentCompany', 'skills'].map((field) => ({
      [field]: search,
    }))
  }
  if (stage) filter.stage = stage
  if (req.query.jobId !== undefined) {
    filter.jobId = validateObjectId(req.query.jobId, 'jobId')
  }

  const [candidates, total] = await Promise.all([
    Candidate.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Candidate.countDocuments(filter),
  ])

  res.status(200).json({
    success: true,
    message: 'Candidates retrieved successfully',
    data: {
      candidates,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
  })
})

export const getCandidate = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const candidate = await Candidate.findById(id)
  if (!candidate) throw new HttpError(404, 'Candidate not found')

  res.status(200).json({
    success: true,
    message: 'Candidate retrieved successfully',
    data: candidate,
  })
})

export const updateCandidate = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const updates = selectAllowedFields(req.body, candidateUpdateFields, {
    requireNonEmpty: true,
  })
  if (Object.hasOwn(updates, 'jobId')) {
    await validateJobReference(updates.jobId)
  }

  const candidate = await Candidate.findByIdAndUpdate(id, updates, {
    new: true,
    runValidators: true,
  })
  if (!candidate) throw new HttpError(404, 'Candidate not found')

  res.status(200).json({
    success: true,
    message: 'Candidate updated successfully',
    data: candidate,
  })
})

export const updateCandidateStage = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const { stage } = selectAllowedFields(req.body, ['stage'], { requireNonEmpty: true })

  if (typeof stage !== 'string' || !candidateStages.includes(stage)) {
    throw new HttpError(400, `stage must be one of: ${candidateStages.join(', ')}`)
  }

  const candidate = await Candidate.findByIdAndUpdate(
    id,
    { stage },
    { new: true, runValidators: true },
  )
  if (!candidate) throw new HttpError(404, 'Candidate not found')

  res.status(200).json({
    success: true,
    message: 'Candidate stage updated successfully',
    data: candidate,
  })
})

export const deleteCandidate = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const candidate = await Candidate.findByIdAndDelete(id)
  if (!candidate) throw new HttpError(404, 'Candidate not found')

  res.status(200).json({
    success: true,
    message: 'Candidate deleted successfully',
    data: candidate,
  })
})
