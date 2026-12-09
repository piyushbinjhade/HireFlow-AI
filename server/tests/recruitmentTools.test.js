import mongoose from 'mongoose'
import { afterEach, describe, expect, jest, test } from '@jest/globals'
import Candidate from '../src/models/Candidate.js'
import Job from '../src/models/Job.js'
import HttpError from '../src/utils/HttpError.js'
import {
  executeRecruitmentTool,
  getCandidateDetails,
  getRecruitmentStats,
  recruitmentToolDefinitions,
  searchCandidates,
  searchJobs,
} from '../src/services/recruitmentTools.js'
import { answerRecruitmentQuestion } from '../src/services/groqAssistantService.js'

afterEach(() => {
  jest.restoreAllMocks()
})

function createFindChain(result) {
  return {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(result),
  }
}

describe('read-only recruitment tools', () => {
  test('searchCandidates applies validated filters, bounded limit, and a narrow projection', async () => {
    const candidateId = new mongoose.Types.ObjectId()
    const chain = createFindChain([{
      _id: candidateId,
      name: 'Taylor Reed',
      skills: ['Node.js'],
      experience: 4,
      noticePeriod: 30,
      stage: 'Interview',
      jobId: new mongoose.Types.ObjectId(),
    }])
    const find = jest.spyOn(Candidate, 'find').mockReturnValue(chain)

    const result = await searchCandidates({
      skills: [' Node.js ', 'node.js'],
      maxNoticePeriod: 30,
      stage: 'Interview',
      jobId: '0123456789abcdef01234567',
      limit: 5,
    })

    expect(find).toHaveBeenCalledWith({
      skills: { $in: [/^Node\.js$/i] },
      noticePeriod: { $lte: 30 },
      stage: 'Interview',
      jobId: '0123456789abcdef01234567',
    })
    expect(chain.select).toHaveBeenCalledWith('_id name skills experience noticePeriod stage jobId')
    expect(chain.limit).toHaveBeenCalledWith(5)
    expect(result.results[0].id).toBe(String(candidateId))
  })

  test('searchCandidates rejects invalid filters before querying MongoDB', async () => {
    const find = jest.spyOn(Candidate, 'find')

    await expect(searchCandidates({ stage: 'Unknown' }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(searchCandidates({ limit: 1000 }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(searchCandidates({ jobId: 'not-an-object-id' }))
      .rejects.toMatchObject({ statusCode: 400 })

    expect(find).not.toHaveBeenCalled()
  })

  test('searchJobs combines title, department, and status filters and caps results', async () => {
    const chain = createFindChain([])
    const find = jest.spyOn(Job, 'find').mockReturnValue(chain)

    await searchJobs({ title: ' Engineer ', department: 'Product', status: 'Open' })

    const query = find.mock.calls[0][0]
    expect(query.title).toEqual(/Engineer/i)
    expect(query.department).toEqual(/Product/i)
    expect(query.status).toBe('Open')
    expect(chain.limit).toHaveBeenCalledWith(10)
    expect(chain.select).toHaveBeenCalledWith('_id title department location employmentType status')
  })

  test('getCandidateDetails validates IDs, selects allowed fields, and reports missing records', async () => {
    const findById = jest.spyOn(Candidate, 'findById')
    await expect(getCandidateDetails({ candidateId: 'invalid' }))
      .rejects.toMatchObject({ statusCode: 400 })
    expect(findById).not.toHaveBeenCalled()

    const candidateId = new mongoose.Types.ObjectId()
    const candidateChain = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({
        _id: candidateId,
        name: 'Taylor Reed',
        email: 'taylor@example.com',
        skills: ['Node.js'],
        experience: 4,
        stage: 'Interview',
      }),
    }
    const chain = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(null),
    }
    findById
      .mockReturnValueOnce(candidateChain)
      .mockReturnValueOnce(chain)
    await expect(getCandidateDetails({ candidateId: String(candidateId) }))
      .resolves.toMatchObject({
        candidate: {
          id: String(candidateId),
          name: 'Taylor Reed',
          email: 'taylor@example.com',
          stage: 'Interview',
        },
      })
    await expect(getCandidateDetails({ candidateId: '0123456789abcdef01234567' }))
      .rejects.toMatchObject({ statusCode: 404 })
    expect(candidateChain.select).toHaveBeenCalledWith(
      '_id name email phone skills experience currentCompany noticePeriod resumeUrl jobId stage',
    )
  })

  test('getRecruitmentStats returns real aggregate counts and initialized enum stages', async () => {
    jest.spyOn(Job, 'aggregate').mockResolvedValue([{ totalJobs: 7, openJobs: 5 }])
    jest.spyOn(Candidate, 'aggregate').mockResolvedValue([{
      totals: [{ totalCandidates: 9 }],
      stages: [{ _id: 'Interview', count: 2 }, { _id: 'Hired', count: 1 }],
    }])

    await expect(getRecruitmentStats()).resolves.toEqual({
      totalJobs: 7,
      openJobs: 5,
      totalCandidates: 9,
      interviews: 2,
      hired: 1,
      candidatesByStage: {
        Applied: 0,
        Screening: 0,
        Interview: 2,
        Offered: 0,
        Hired: 1,
        Rejected: 0,
      },
    })
  })

  test('dispatch accepts only registered read-only tool names', async () => {
    await expect(executeRecruitmentTool('__proto__', {}))
      .rejects.toBeInstanceOf(HttpError)
    expect(recruitmentToolDefinitions.map((tool) => tool.function.name)).toEqual([
      'searchCandidates',
      'searchJobs',
      'getCandidateDetails',
      'getRecruitmentStats',
    ])
  })
})

describe('Groq tool-calling service', () => {
  test('dispatches registered tools and sends anonymized candidate results back to Groq', async () => {
    const candidateId = new mongoose.Types.ObjectId()
    const chain = createFindChain([{
      _id: candidateId,
      name: 'Taylor Reed',
      email: 'taylor@example.com',
      phone: '555-0101',
      skills: ['Node.js'],
      experience: 4,
      noticePeriod: 30,
      stage: 'Interview',
      jobId: new mongoose.Types.ObjectId(),
    }])
    jest.spyOn(Candidate, 'find').mockReturnValue(chain)

    const create = jest.fn()
      .mockResolvedValueOnce({
        choices: [{
          message: {
            role: 'assistant',
            tool_calls: [{
              id: 'tool-call-1',
              type: 'function',
              function: {
                name: 'searchCandidates',
                arguments: '{"skills":["Node.js"],"limit":1}',
              },
            }],
          },
        }],
      })
      .mockResolvedValueOnce({
        choices: [{ message: { role: 'assistant', content: 'One matching candidate is at interview stage.' } }],
      })
    const client = { chat: { completions: { create } } }

    await expect(answerRecruitmentQuestion('Find Node.js candidates', { client }))
      .resolves.toMatchObject({
        answer: 'One matching candidate is at interview stage.',
        sources: [{
          type: 'candidate',
          id: String(candidateId),
          label: 'Candidate: Taylor Reed',
        }],
        toolCalls: [{
          name: 'searchCandidates',
          success: true,
          recordsReturned: 1,
        }],
      })

    const toolMessage = create.mock.calls[1][0].messages.find((message) => message.role === 'tool')
    expect(toolMessage.content).toContain('"resultNumber":1')
    expect(toolMessage.content).not.toContain('Taylor Reed')
    expect(toolMessage.content).not.toContain('taylor@example.com')
    expect(toolMessage.content).not.toContain(String(candidateId))
    expect(create.mock.calls[0][0].tools).toBe(recruitmentToolDefinitions)
  })

  test('rejects empty or oversized questions before calling Groq', async () => {
    const create = jest.fn()
    const client = { chat: { completions: { create } } }

    await expect(answerRecruitmentQuestion(' ', { client }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(answerRecruitmentQuestion('x'.repeat(4001), { client }))
      .rejects.toMatchObject({ statusCode: 400 })
    expect(create).not.toHaveBeenCalled()
  })
})
