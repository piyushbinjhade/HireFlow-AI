import Candidate from '../models/Candidate.js'
import Job from '../models/Job.js'
import asyncHandler from '../middleware/asyncHandler.js'
import HttpError from '../utils/HttpError.js'
import {
  parseEnumFilter,
  parseSearch,
  selectAllowedFields,
  validateObjectId,
  validateEnumFields,
} from '../utils/requestValidation.js'

const jobFields = [
  'title',
  'department',
  'location',
  'employmentType',
  'description',
  'requirements',
  'status',
]
const jobStatuses = Job.schema.path('status').enumValues
const jobEnums = {
  employmentType: Job.schema.path('employmentType').enumValues,
  status: jobStatuses,
}

export const createJob = asyncHandler(async (req, res) => {
  const jobData = selectAllowedFields(req.body, jobFields)
  validateEnumFields(jobData, jobEnums)
  const job = await new Job(jobData).save()

  res.status(201).json({
    success: true,
    message: 'Job created successfully',
    data: job,
  })
})

export const getJobs = asyncHandler(async (req, res) => {
  const search = parseSearch(req.query.search)
  const status = parseEnumFilter(req.query.status, jobStatuses, 'status')
  const filter = {}

  if (search) {
    filter.$or = ['title', 'department', 'location', 'description'].map((field) => ({
      [field]: search,
    }))
  }
  if (status) filter.status = status

  const jobs = await Job.find(filter).sort({ createdAt: -1 })

  res.status(200).json({
    success: true,
    message: 'Jobs retrieved successfully',
    data: jobs,
  })
})

export const getJob = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const job = await Job.findById(id)
  if (!job) throw new HttpError(404, 'Job not found')

  res.status(200).json({
    success: true,
    message: 'Job retrieved successfully',
    data: job,
  })
})

export const updateJob = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const updates = selectAllowedFields(req.body, jobFields, { requireNonEmpty: true })
  validateEnumFields(updates, jobEnums)
  const job = await Job.findByIdAndUpdate(id, updates, {
    new: true,
    runValidators: true,
  })
  if (!job) throw new HttpError(404, 'Job not found')

  res.status(200).json({
    success: true,
    message: 'Job updated successfully',
    data: job,
  })
})

export const deleteJob = asyncHandler(async (req, res) => {
  const id = validateObjectId(req.params.id)
  const job = await Job.findById(id)
  if (!job) throw new HttpError(404, 'Job not found')

  const hasCandidates = await Candidate.exists({ jobId: id })
  if (hasCandidates) {
    throw new HttpError(409, 'Cannot delete a job while candidates are linked to it')
  }

  await job.deleteOne()

  res.status(200).json({
    success: true,
    message: 'Job deleted successfully',
    data: job,
  })
})
