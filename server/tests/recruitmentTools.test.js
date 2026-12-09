import mongoose from 'mongoose'
import { afterEach, describe, expect, jest, test } from '@jest/globals'
import Candidate from '../src/models/Candidate.js'
import Action from '../src/models/Action.js'
import Document from '../src/models/Document.js'
import DocumentChunk from '../src/models/DocumentChunk.js'
import Job from '../src/models/Job.js'
import HttpError from '../src/utils/HttpError.js'
import {
  executeRecruitmentTool,
  getCandidateDetails,
  getRecruitmentStats,
  recruitmentToolDefinitions,
  searchCandidates,
  searchJobs,
  searchPolicyDocuments,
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

describe('allowlisted recruitment tools', () => {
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

  test('searchCandidates supports partial name matching and checks at least two rows for ambiguity', async () => {
    const candidateId = new mongoose.Types.ObjectId()
    const chain = createFindChain([{
      _id: candidateId,
      name: 'Clan Reed',
      skills: [],
      stage: 'Applied',
    }])
    const find = jest.spyOn(Candidate, 'find').mockReturnValue(chain)

    await expect(searchCandidates({ name: ' Clan ', limit: 1 })).resolves.toMatchObject({
      count: 1,
      limit: 2,
      results: [{ id: String(candidateId), name: 'Clan Reed', stage: 'Applied' }],
    })
    expect(find).toHaveBeenCalledWith({ name: /Clan/i })
    expect(chain.limit).toHaveBeenCalledWith(2)
    expect(chain.select).toHaveBeenCalledWith('_id name skills experience noticePeriod stage jobId')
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

  test('searchPolicyDocuments validates its required query and returns ranked source passages', async () => {
    const documentId = new mongoose.Types.ObjectId()
    const userId = new mongoose.Types.ObjectId()
    const chunkId = new mongoose.Types.ObjectId()
    const chunkChain = createFindChain([{
      _id: chunkId,
      documentId,
      pageNumber: 4,
      chunkIndex: 2,
      uploadedBy: userId,
      text: 'Employees may request parental leave.',
    }])
    const documentChain = createFindChain([{
      _id: documentId,
      filename: 'stored-document.pdf',
      originalName: 'Employee Handbook.pdf',
      uploadedBy: userId,
    }])
    const chunkFind = jest.spyOn(DocumentChunk, 'find').mockReturnValue(chunkChain)
    const documentFind = jest.spyOn(Document, 'find').mockReturnValue(documentChain)

    const user = { id: String(userId), role: 'recruiter' }
    await expect(searchPolicyDocuments({
      query: '  parental   leave ',
    }, { user })).resolves.toEqual({
      count: 1,
      results: [{
        documentId: String(documentId),
        filename: 'Employee Handbook.pdf',
        pageNumber: 4,
        chunkIndex: 2,
        chunkId: String(chunkId),
        text: 'Employees may request parental leave.',
        score: 1,
      }],
    })

    expect(chunkFind).toHaveBeenCalledWith({
      $text: { $search: 'parental leave' },
      uploadedBy: String(userId),
    })
    expect(chunkChain.limit).toHaveBeenCalledWith(500)
    expect(documentFind).toHaveBeenCalledWith({
      _id: { $in: [documentId] },
      processingStatus: 'completed',
      uploadedBy: String(userId),
    })

    await expect(searchPolicyDocuments({}, { user }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(searchPolicyDocuments({ query: 'policy', rawQuery: '{}' }, { user }))
      .rejects.toMatchObject({ statusCode: 400 })

    await expect(searchPolicyDocuments({ query: 'policy', question: 'policy' }, { user }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(searchPolicyDocuments({ query: ' ' }, { user }))
      .rejects.toMatchObject({ statusCode: 400 })

    const policyTool = recruitmentToolDefinitions.find(
      (tool) => tool.function.name === 'searchPolicyDocuments',
    )
    expect(policyTool.function.parameters).toMatchObject({
      type: 'object',
      required: ['query'],
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
        },
      },
    })
  })

  test('dispatch accepts only registered tool names and exposes proposal without approval tools', async () => {
    await expect(executeRecruitmentTool('__proto__', {}))
      .rejects.toBeInstanceOf(HttpError)
    expect(recruitmentToolDefinitions.map((tool) => tool.function.name)).toEqual([
      'searchCandidates',
      'searchJobs',
      'getCandidateDetails',
      'getRecruitmentStats',
      'searchPolicyDocuments',
      'proposeCandidateStageUpdate',
    ])
    expect(recruitmentToolDefinitions.find(
      (tool) => tool.function.name === 'searchPolicyDocuments',
    ).function.parameters.required).toEqual(['query'])
    const toolNames = recruitmentToolDefinitions.map((tool) => tool.function.name)
    expect(toolNames).not.toContain('approveAction')
    expect(toolNames).not.toContain('updateCandidateStage')
    expect(recruitmentToolDefinitions.find(
      (tool) => tool.function.name === 'searchCandidates',
    ).function.parameters.properties.name).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 100,
    })
    expect(recruitmentToolDefinitions.find(
      (tool) => tool.function.name === 'proposeCandidateStageUpdate',
    ).function.parameters).toMatchObject({
      required: ['candidateId', 'newStage'],
      additionalProperties: false,
      properties: {
        candidateId: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
        newStage: { type: 'string', enum: ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected'] },
      },
    })
  })

  test('AI proposal tool creates only a pending action and requires an authenticated actor', async () => {
    const candidateId = new mongoose.Types.ObjectId()
    const actionId = new mongoose.Types.ObjectId()
    const query = {
      select: jest.fn().mockResolvedValue({
        _id: candidateId,
        name: 'Taylor Reed',
        stage: 'Applied',
      }),
    }
    const findById = jest.spyOn(Candidate, 'findById').mockReturnValue(query)
    const candidateUpdate = jest.spyOn(Candidate, 'findOneAndUpdate')
    const save = jest.spyOn(Action.prototype, 'save').mockImplementation(async function () {
      this._id = actionId
      return this
    })

    await expect(executeRecruitmentTool(
      'proposeCandidateStageUpdate',
      { candidateId: String(candidateId), newStage: 'Interview' },
      { user: { id: '507f1f77bcf86cd799439099', role: 'recruiter' } },
    )).resolves.toMatchObject({
      actionId: String(actionId),
      candidateId: String(candidateId),
      candidateName: 'Taylor Reed',
      status: 'pending',
      oldStage: 'Applied',
      newStage: 'Interview',
    })

    const savedAction = save.mock.contexts[0]
    expect(findById).toHaveBeenCalledWith(String(candidateId))
    expect(query.select).toHaveBeenCalledWith('_id name stage')
    expect(String(savedAction.proposedBy)).toBe('507f1f77bcf86cd799439099')
    expect(String(savedAction.auditEvents[0].actorId)).toBe('507f1f77bcf86cd799439099')
    expect(savedAction.auditEvents[0]).toMatchObject({
      event: 'proposed',
      actorRole: 'recruiter',
      metadata: { source: 'ai', oldValue: 'Applied', newValue: 'Interview' },
    })
    expect(candidateUpdate).not.toHaveBeenCalled()

    findById.mockClear()
    save.mockClear()
    await expect(executeRecruitmentTool(
      'proposeCandidateStageUpdate',
      { candidateId: String(candidateId), newStage: 'Interview' },
    )).rejects.toMatchObject({ statusCode: 401 })
    expect(findById).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()

    await expect(executeRecruitmentTool(
      'proposeCandidateStageUpdate',
      { candidateId: String(candidateId), newStage: 'Interview', proposedBy: 'forged-user' },
      { user: { id: '507f1f77bcf86cd799439099', role: 'recruiter' } },
    )).rejects.toMatchObject({ statusCode: 400 })
    expect(findById).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})

describe('Groq tool-calling service', () => {
  test('sends only candidate fields needed for answers and proposal matching to Groq', async () => {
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
    expect(toolMessage.content).toContain('Taylor Reed')
    expect(toolMessage.content).toContain(String(candidateId))
    expect(toolMessage.content).not.toContain('taylor@example.com')
    expect(toolMessage.content).not.toContain('555-0101')
    expect(create.mock.calls[0][0].tools).toBe(recruitmentToolDefinitions)
  })

  test('answers mixed database and policy questions with verified document citations', async () => {
    const documentId = new mongoose.Types.ObjectId()
    const chunkId = new mongoose.Types.ObjectId()
    const chunkChain = createFindChain([{
      _id: chunkId,
      documentId,
      pageNumber: 4,
      chunkIndex: 2,
      text: 'Employees may request parental leave after one year.',
    }])
    const documentChain = createFindChain([{
      _id: documentId,
      filename: 'stored-document.pdf',
      originalName: 'Employee Handbook.pdf',
    }])
    jest.spyOn(DocumentChunk, 'find').mockReturnValue(chunkChain)
    jest.spyOn(Document, 'find').mockReturnValue(documentChain)
    jest.spyOn(Candidate, 'find').mockReturnValue(createFindChain([{
      _id: new mongoose.Types.ObjectId(),
      name: 'Taylor Reed',
      skills: ['React'],
      experience: 4,
      noticePeriod: 14,
      stage: 'Interview',
      jobId: null,
    }]))

    const create = jest.fn()
      .mockResolvedValueOnce({
        choices: [{
          message: {
            role: 'assistant',
            tool_calls: [
              {
                id: 'candidate-call',
                type: 'function',
                function: {
                  name: 'searchCandidates',
                  arguments: '{"skills":["React"]}',
                },
              },
              {
                id: 'policy-call',
                type: 'function',
                function: {
                  name: 'searchPolicyDocuments',
                  arguments: '{"query":"parental leave"}',
                },
              },
            ],
          },
        }],
      })
      .mockResolvedValueOnce({
        choices: [{
          message: {
            role: 'assistant',
            content: 'The candidate is in interviews. The handbook says parental leave may be requested after one year [Invented.pdf, page 99, chunk 000000000000000000000000].',
          },
        }],
      })
    const client = { chat: { completions: { create } } }

    const result = await answerRecruitmentQuestion(
      'Find a React candidate and tell me the parental leave policy.',
      {
        client,
        user: { id: '507f1f77bcf86cd799439099', role: 'recruiter' },
      },
    )

    expect(result.answer).toContain(
      `[Employee Handbook.pdf, page 4, chunk ${String(chunkId)}]`,
    )
    expect(result.answer).toContain('[unverified document citation removed]')
    expect(result.answer).not.toContain('Invented.pdf')
    expect(result.sources).toContainEqual({
      type: 'document',
      id: String(documentId),
      documentId: String(documentId),
      filename: 'Employee Handbook.pdf',
      pageNumber: 4,
      chunkId: String(chunkId),
      label: `[Employee Handbook.pdf, page 4, chunk ${String(chunkId)}]`,
    })
    expect(result.toolCalls).toEqual([
      { name: 'searchCandidates', success: true, recordsReturned: 1 },
      { name: 'searchPolicyDocuments', success: true, recordsReturned: 1 },
    ])

    const toolMessages = create.mock.calls[1][0].messages
      .filter((message) => message.role === 'tool')
    const policyToolResult = toolMessages.find((message) => message.tool_call_id === 'policy-call')
    expect(policyToolResult.content).toContain(String(documentId))
    expect(policyToolResult.content).toContain('Employee Handbook.pdf')
    expect(policyToolResult.content).toContain('"pageNumber":4')
    expect(policyToolResult.content).toContain(String(chunkId))
    expect(create.mock.calls[0][0].parallel_tool_calls).toBe(false)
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
