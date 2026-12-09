import mongoose from 'mongoose'
import Candidate from '../models/Candidate.js'
import Job from '../models/Job.js'
import HttpError from '../utils/HttpError.js'
import { createCandidateStageProposal } from './actionService.js'
import { retrieveDocumentPassages } from './documentRetrievalService.js'

const candidateStages = Candidate.schema.path('stage').enumValues
const jobStatuses = Job.schema.path('status').enumValues
const defaultLimit = 10
const maximumLimit = 20
const maximumSkills = 8
const maximumNoticePeriod = 3650
const maximumPolicyQueryLength = 500

export const recruitmentToolDefinitions = [
  {
    type: 'function',
    function: {
      name: 'searchCandidates',
      description: 'Find candidate profiles using an optional partial name, skills, maximum notice period in days, hiring stage, or job ID. Name and skills matching are case-insensitive. Results are limited to 20.',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            minLength: 1,
            maxLength: 100,
            description: 'Optional partial candidate name to search for.',
          },
          skills: {
            type: 'array',
            items: { type: 'string', minLength: 1, maxLength: 80 },
            minItems: 1,
            maxItems: maximumSkills,
            uniqueItems: true,
            description: 'Optional skills; a candidate matches when at least one requested skill matches.',
          },
          maxNoticePeriod: {
            type: 'integer',
            minimum: 0,
            maximum: maximumNoticePeriod,
            description: 'Optional maximum notice period in days.',
          },
          stage: {
            type: 'string',
            enum: candidateStages,
            description: 'Optional current hiring stage.',
          },
          jobId: {
            type: 'string',
            pattern: '^[a-fA-F0-9]{24}$',
            description: 'Optional MongoDB ID of the associated job.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: maximumLimit,
            default: defaultLimit,
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchJobs',
      description: 'Find jobs by optional title, department, and status filters. Results are limited to 20.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 100 },
          department: { type: 'string', minLength: 1, maxLength: 100 },
          status: { type: 'string', enum: jobStatuses },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: maximumLimit,
            default: defaultLimit,
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCandidateDetails',
      description: 'Retrieve a single candidate profile by its 24-character MongoDB ID.',
      parameters: {
        type: 'object',
        properties: {
          candidateId: {
            type: 'string',
            pattern: '^[a-fA-F0-9]{24}$',
            description: 'MongoDB ID of the candidate.',
          },
        },
        required: ['candidateId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getRecruitmentStats',
      description: 'Return current aggregate totals for jobs and candidates, including candidate counts by hiring stage.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchPolicyDocuments',
      description: 'Search uploaded policy documents using normalized keyword matching. Returns a small set of ranked text passages; this is not semantic search.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: maximumPolicyQueryLength,
            description: 'The policy or process question to look up in uploaded documents.',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'proposeCandidateStageUpdate',
      description: 'Create a pending proposal to change a candidate hiring stage. This never updates the candidate; a recruiter or admin must approve it. Use only a candidate ID supplied by the user or returned in the conversation, and never invent an ID.',
      parameters: {
        type: 'object',
        properties: {
          candidateId: {
            type: 'string',
            pattern: '^[a-fA-F0-9]{24}$',
            description: 'MongoDB ID of the candidate to include in the proposal.',
          },
          newStage: {
            type: 'string',
            enum: candidateStages,
            description: 'Requested hiring stage. The candidate is not changed until an authorized reviewer approves.',
          },
        },
        required: ['candidateId', 'newStage'],
        additionalProperties: false,
      },
    },
  },
]

function assertArgumentsObject(args, allowedFields) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new HttpError(400, 'Tool arguments must be a JSON object')
  }

  const unexpectedFields = Object.keys(args).filter((field) => !allowedFields.includes(field))
  if (unexpectedFields.length > 0) {
    throw new HttpError(400, `Unexpected tool argument(s): ${unexpectedFields.join(', ')}`)
  }
}

function validateLimit(value) {
  if (value === undefined) return defaultLimit
  if (!Number.isSafeInteger(value) || value < 1 || value > maximumLimit) {
    throw new HttpError(400, `limit must be an integer from 1 to ${maximumLimit}`)
  }
  return value
}

function normalizeTextFilter(value, field) {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`)
  const normalizedValue = value.trim().replace(/\s+/g, ' ')
  if (!normalizedValue || normalizedValue.length > 100) {
    throw new HttpError(400, `${field} must contain 1 to 100 characters`)
  }
  return normalizedValue
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function serializeId(value) {
  return value === undefined || value === null ? null : String(value)
}

function validateCandidateSearchArgs(args) {
  assertArgumentsObject(args, ['name', 'skills', 'maxNoticePeriod', 'stage', 'jobId', 'limit'])
  const name = normalizeTextFilter(args.name, 'name')

  let skills
  if (args.skills !== undefined) {
    if (!Array.isArray(args.skills) || args.skills.length === 0 || args.skills.length > maximumSkills) {
      throw new HttpError(400, `skills must contain 1 to ${maximumSkills} values`)
    }

    skills = args.skills.map((skill) => {
      if (typeof skill !== 'string') throw new HttpError(400, 'Each skill must be a string')
      const normalizedSkill = skill.trim().replace(/\s+/g, ' ')
      if (!normalizedSkill || normalizedSkill.length > 80) {
        throw new HttpError(400, 'Each skill must contain 1 to 80 characters')
      }
      return normalizedSkill
    })
    const seenSkills = new Set()
    skills = skills.filter((skill) => {
      const normalizedSkill = skill.toLowerCase()
      if (seenSkills.has(normalizedSkill)) return false
      seenSkills.add(normalizedSkill)
      return true
    })
  }

  if (
    args.maxNoticePeriod !== undefined
    && (!Number.isSafeInteger(args.maxNoticePeriod)
      || args.maxNoticePeriod < 0
      || args.maxNoticePeriod > maximumNoticePeriod)
  ) {
    throw new HttpError(400, `maxNoticePeriod must be an integer from 0 to ${maximumNoticePeriod}`)
  }

  if (args.stage !== undefined && !candidateStages.includes(args.stage)) {
    throw new HttpError(400, `stage must be one of: ${candidateStages.join(', ')}`)
  }

  let jobId
  if (args.jobId !== undefined) {
    if (typeof args.jobId !== 'string' || !mongoose.isObjectIdOrHexString(args.jobId)) {
      throw new HttpError(400, 'jobId must be a valid MongoDB ObjectId')
    }
    jobId = args.jobId.toLowerCase()
  }

  return {
    name,
    skills,
    maxNoticePeriod: args.maxNoticePeriod,
    stage: args.stage,
    jobId,
    limit: validateLimit(args.limit),
  }
}

export async function searchCandidates(args = {}) {
  const filters = validateCandidateSearchArgs(args)
  const query = {}
  if (filters.name) query.name = new RegExp(escapeRegex(filters.name), 'i')

  if (filters.skills) {
    query.skills = {
      $in: filters.skills.map((skill) => new RegExp(`^${escapeRegex(skill)}$`, 'i')),
    }
  }
  if (filters.maxNoticePeriod !== undefined) {
    query.noticePeriod = { $lte: filters.maxNoticePeriod }
  }
  if (filters.stage) query.stage = filters.stage
  if (filters.jobId) query.jobId = filters.jobId

  const resultLimit = filters.name ? Math.max(filters.limit, 2) : filters.limit
  const candidates = await Candidate.find(query)
    .select('_id name skills experience noticePeriod stage jobId')
    .sort({ createdAt: -1 })
    .limit(resultLimit)
    .lean()

  return {
    count: candidates.length,
    limit: resultLimit,
    results: candidates.map((candidate) => ({
      id: serializeId(candidate._id),
      name: candidate.name,
      skills: candidate.skills || [],
      experience: candidate.experience ?? 0,
      noticePeriod: candidate.noticePeriod ?? null,
      stage: candidate.stage,
      jobId: serializeId(candidate.jobId),
    })),
  }
}

function validateJobSearchArgs(args) {
  assertArgumentsObject(args, ['title', 'department', 'status', 'limit'])
  if (args.status !== undefined && !jobStatuses.includes(args.status)) {
    throw new HttpError(400, `status must be one of: ${jobStatuses.join(', ')}`)
  }

  return {
    title: normalizeTextFilter(args.title, 'title'),
    department: normalizeTextFilter(args.department, 'department'),
    status: args.status,
    limit: validateLimit(args.limit),
  }
}

export async function searchJobs(args = {}) {
  const filters = validateJobSearchArgs(args)
  const query = {}
  if (filters.title) query.title = new RegExp(escapeRegex(filters.title), 'i')
  if (filters.department) {
    query.department = new RegExp(escapeRegex(filters.department), 'i')
  }
  if (filters.status) query.status = filters.status

  const jobs = await Job.find(query)
    .select('_id title department location employmentType status')
    .sort({ createdAt: -1 })
    .limit(filters.limit)
    .lean()

  return {
    count: jobs.length,
    limit: filters.limit,
    results: jobs.map((job) => ({
      id: serializeId(job._id),
      title: job.title,
      department: job.department || null,
      location: job.location || null,
      employmentType: job.employmentType || null,
      status: job.status,
    })),
  }
}

export async function getCandidateDetails(args = {}) {
  assertArgumentsObject(args, ['candidateId'])
  if (typeof args.candidateId !== 'string' || !mongoose.isObjectIdOrHexString(args.candidateId)) {
    throw new HttpError(400, 'candidateId must be a valid MongoDB ObjectId')
  }

  const candidate = await Candidate.findById(args.candidateId.toLowerCase())
    .select('_id name email phone skills experience currentCompany noticePeriod resumeUrl jobId stage')
    .lean()

  if (!candidate) throw new HttpError(404, 'Candidate not found')

  return {
    candidate: {
      id: serializeId(candidate._id),
      name: candidate.name,
      email: candidate.email,
      phone: candidate.phone || null,
      skills: candidate.skills || [],
      experience: candidate.experience ?? 0,
      currentCompany: candidate.currentCompany || null,
      noticePeriod: candidate.noticePeriod ?? null,
      resumeUrl: candidate.resumeUrl || null,
      jobId: serializeId(candidate.jobId),
      stage: candidate.stage,
    },
  }
}

export async function getRecruitmentStats(args = {}) {
  assertArgumentsObject(args, [])

  const [jobAggregation, candidateAggregation] = await Promise.all([
    Job.aggregate([
      {
        $group: {
          _id: null,
          totalJobs: { $sum: 1 },
          openJobs: {
            $sum: { $cond: [{ $eq: ['$status', 'Open'] }, 1, 0] },
          },
        },
      },
    ]),
    Candidate.aggregate([
      {
        $facet: {
          totals: [{ $count: 'totalCandidates' }],
          stages: [{ $group: { _id: '$stage', count: { $sum: 1 } } }],
        },
      },
    ]),
  ])

  const candidateStagesSummary = candidateAggregation[0] || { totals: [], stages: [] }
  const candidatesByStage = Object.fromEntries(candidateStages.map((stage) => [stage, 0]))
  for (const stageCount of candidateStagesSummary.stages) {
    if (Object.prototype.hasOwnProperty.call(candidatesByStage, stageCount._id)) {
      candidatesByStage[stageCount._id] = stageCount.count
    }
  }

  return {
    totalJobs: jobAggregation[0]?.totalJobs || 0,
    openJobs: jobAggregation[0]?.openJobs || 0,
    totalCandidates: candidateStagesSummary.totals[0]?.totalCandidates || 0,
    interviews: candidatesByStage.Interview,
    hired: candidatesByStage.Hired,
    candidatesByStage,
  }
}

export async function searchPolicyDocuments(args = {}, context = {}) {
  assertArgumentsObject(args, ['query'])
  if (typeof args.query !== 'string') {
    throw new HttpError(400, 'query must be a string')
  }

  const query = args.query.trim().replace(/\s+/g, ' ')
  if (!query || query.length > maximumPolicyQueryLength) {
    throw new HttpError(
      400,
      `query must contain 1 to ${maximumPolicyQueryLength} characters`,
    )
  }

  const results = await retrieveDocumentPassages(query, { user: context.user })
  return { count: results.length, results }
}

async function proposeCandidateStageUpdate(args = {}, context = {}) {
  const { action, candidateName } = await createCandidateStageProposal(args, context.user, 'ai')
  return {
    actionId: String(action._id),
    candidateId: String(action.candidateId),
    candidateName,
    status: action.status,
    oldStage: action.oldValue,
    newStage: action.newValue,
  }
}

const toolHandlers = new Map([
  ['searchCandidates', searchCandidates],
  ['searchJobs', searchJobs],
  ['getCandidateDetails', getCandidateDetails],
  ['getRecruitmentStats', getRecruitmentStats],
  ['searchPolicyDocuments', searchPolicyDocuments],
  ['proposeCandidateStageUpdate', proposeCandidateStageUpdate],
])

export async function executeRecruitmentTool(name, args, context = {}) {
  const handler = toolHandlers.get(name)
  if (!handler) throw new HttpError(400, 'Unsupported recruitment tool')
  return handler(args, context)
}
