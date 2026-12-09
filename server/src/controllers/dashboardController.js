import Candidate from '../models/Candidate.js'
import Job from '../models/Job.js'
import asyncHandler from '../middleware/asyncHandler.js'

export const getDashboardStats = asyncHandler(async (req, res) => {
  const [totalJobs, openJobs, totalCandidates, interviews, hired, stageCounts] =
    await Promise.all([
      Job.countDocuments(),
      Job.countDocuments({ status: 'Open' }),
      Candidate.countDocuments(),
      Candidate.countDocuments({ stage: 'Interview' }),
      Candidate.countDocuments({ stage: 'Hired' }),
      Candidate.aggregate([{ $group: { _id: '$stage', count: { $sum: 1 } } }]),
    ])

  const candidatesByStage = Object.fromEntries(
    Candidate.schema.path('stage').enumValues.map((stage) => [stage, 0]),
  )
  for (const stageCount of stageCounts) {
    if (Object.hasOwn(candidatesByStage, stageCount._id)) {
      candidatesByStage[stageCount._id] = stageCount.count
    }
  }

  res.status(200).json({
    success: true,
    message: 'Dashboard stats retrieved successfully',
    data: {
      totalJobs,
      openJobs,
      totalCandidates,
      interviews,
      hired,
      candidatesByStage,
    },
  })
})
