import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import request from 'supertest'
import {
  issueTestToken,
  mockAuthenticatedUser,
  testJwtSecret,
  withAuth,
} from './authTestUtils.js'
import HttpError from '../src/utils/HttpError.js'

const createCompletion = jest.fn()
const executeRecruitmentTool = jest.fn()
const recruitmentToolDefinitions = [
  'searchCandidates',
  'searchJobs',
  'getCandidateDetails',
  'getRecruitmentStats',
  'searchPolicyDocuments',
  'proposeCandidateStageUpdate',
].map((name) => ({ type: 'function', function: { name } }))
class MockGroq {
  constructor() {
    this.chat = { completions: { create: createCompletion } }
  }
}

await jest.unstable_mockModule('groq-sdk', () => ({ default: MockGroq }))
await jest.unstable_mockModule('../src/services/recruitmentTools.js', () => ({
  executeRecruitmentTool,
  recruitmentToolDefinitions,
}))

const { default: app } = await import('../src/app.js')
const { default: User } = await import('../src/models/User.js')

function apiRequest(method, path) {
  return withAuth(request(app)[method](path))
}

const candidateId = '507f191e810c19729de860ea'
const jobId = '507f1f77bcf86cd799439011'

function toolCall(name, args, id = 'tool-call') {
  return {
    id,
    type: 'function',
    function: {
      name,
      arguments: typeof args === 'string' ? args : JSON.stringify(args),
    },
  }
}

function completionWithTools(...calls) {
  return { choices: [{ message: { role: 'assistant', tool_calls: calls } }] }
}

function finalCompletion(content) {
  return { choices: [{ message: { role: 'assistant', content } }] }
}

beforeEach(() => {
  process.env.GROQ_API_KEY = 'test-groq-key'
  process.env.GROQ_MODEL = 'test-model'
  process.env.JWT_SECRET = testJwtSecret
  mockAuthenticatedUser(User)
  createCompletion.mockReset()
  executeRecruitmentTool.mockReset()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('POST /api/ai/chat', () => {
  test('uses Groq tools, returns real record sources, and excludes IDs and names from tool evidence', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { skills: ['React'] }, 'candidate-call'),
      ))
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchJobs', { title: 'Frontend' }, 'job-call'),
      ))
      .mockResolvedValueOnce(finalCompletion('Ada matches the search, and a frontend role is open.'))

    executeRecruitmentTool.mockImplementation(async (name) => {
      if (name === 'searchCandidates') {
        return {
          count: 1,
          limit: 10,
          results: [{
            id: candidateId,
            name: 'Ada Lovelace',
            skills: ['React'],
            experience: 5,
            noticePeriod: 14,
            stage: 'Interview',
            jobId,
          }],
        }
      }

      return {
        count: 1,
        limit: 10,
        results: [{
          id: jobId,
          title: 'Frontend Engineer',
          department: 'Engineering',
          status: 'Open',
        }],
      }
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Find React candidates and open frontend jobs.' })

    expect(response.status).toBe(200)
    expect(response.body.data).toEqual({
      answer: 'Ada matches the search, and a frontend role is open.',
      sources: [
        { type: 'candidate', id: candidateId, label: 'Candidate: Ada Lovelace' },
        { type: 'job', id: jobId, label: 'Job: Frontend Engineer' },
      ],
      toolCalls: [
        { name: 'searchCandidates', success: true, recordsReturned: 1 },
        { name: 'searchJobs', success: true, recordsReturned: 1 },
      ],
      proposals: [],
    })
    expect(createCompletion).toHaveBeenCalledTimes(3)
    expect(createCompletion.mock.calls[0][0].model).toBe('test-model')

    const sentToolResults = createCompletion.mock.calls[1][0].messages
      .filter((message) => message.role === 'tool')
    const candidateToolResult = sentToolResults
      .find((message) => message.tool_call_id === 'candidate-call')
    expect(candidateToolResult.content).toContain(candidateId)
    expect(candidateToolResult.content).toContain('Ada Lovelace')
    expect(candidateToolResult.content).not.toContain('ada@example.com')
  })

  test('disables parallel tools and executes returned tool calls sequentially', async () => {
    process.env.GROQ_MODEL = 'openai/gpt-oss-20b'
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('getRecruitmentStats', {}, 'stats-first'),
        toolCall('getRecruitmentStats', {}, 'stats-second'),
      ))
      .mockResolvedValueOnce(finalCompletion('Statistics were retrieved.'))

    let activeCalls = 0
    let maximumConcurrentCalls = 0
    let nextCallNumber = 0
    const executionOrder = []
    executeRecruitmentTool.mockImplementation(async () => {
      const callNumber = nextCallNumber
      nextCallNumber += 1
      activeCalls += 1
      maximumConcurrentCalls = Math.max(maximumConcurrentCalls, activeCalls)
      executionOrder.push(`start-${callNumber}`)
      await new Promise((resolve) => setTimeout(resolve, 5))
      executionOrder.push(`end-${callNumber}`)
      activeCalls -= 1
      return {
        totalJobs: 0,
        openJobs: 0,
        totalCandidates: 0,
        interviews: 0,
        hired: 0,
        candidatesByStage: {},
      }
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Summarize recruitment statistics.' })

    expect(response.status).toBe(200)
    expect(createCompletion.mock.calls[0][0]).toMatchObject({
      model: 'openai/gpt-oss-20b',
      parallel_tool_calls: false,
    })
    expect(executionOrder).toEqual(['start-0', 'end-0', 'start-1', 'end-1'])
    expect(maximumConcurrentCalls).toBe(1)
  })

  test('reports unavailable when no records are found, regardless of unsupported model claims', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { skills: ['Unmatched'] }),
      ))
      .mockResolvedValueOnce(finalCompletion('There are several matching candidates.'))
    executeRecruitmentTool.mockResolvedValue({ count: 0, limit: 10, results: [] })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Find candidates with a rare skill.' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/could not find enough verified/i)
    expect(response.body.data.sources).toEqual([])
    expect(response.body.data.toolCalls[0]).toMatchObject({
      success: true,
      recordsReturned: 0,
    })
  })

  test('passes retrieved policy passages to Groq and returns their verified citations', async () => {
    const documentId = '507f1f77bcf86cd799439011'
    const chunkId = '507f191e810c19729de860ea'
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchPolicyDocuments', { query: 'parental leave' }, 'policy-call'),
      ))
      .mockResolvedValueOnce(finalCompletion(
        'The handbook allows parental leave after one year.',
      ))
    executeRecruitmentTool.mockResolvedValue({
      count: 1,
      results: [{
        documentId,
        filename: 'Employee Handbook.pdf',
        pageNumber: 4,
        chunkIndex: 2,
        chunkId,
        text: 'Employees may request parental leave after one year.',
        score: 1,
      }],
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'What does the parental leave policy say?' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toContain(
      `[Employee Handbook.pdf, page 4, chunk ${chunkId}]`,
    )
    expect(response.body.data.sources).toContainEqual({
      type: 'document',
      id: documentId,
      documentId,
      filename: 'Employee Handbook.pdf',
      pageNumber: 4,
      chunkId,
      label: `[Employee Handbook.pdf, page 4, chunk ${chunkId}]`,
    })
    expect(executeRecruitmentTool).toHaveBeenCalledWith(
      'searchPolicyDocuments',
      { query: 'parental leave' },
      { user: { id: '507f1f77bcf86cd799439099', name: 'Test Recruiter', email: 'recruiter@example.com', role: 'recruiter' } },
    )

    const toolMessage = createCompletion.mock.calls[1][0].messages
      .find((message) => message.role === 'tool')
    expect(toolMessage.content).toContain('Employees may request parental leave after one year.')
    expect(toolMessage.content).toContain('"pageNumber":4')
    expect(toolMessage.content).toContain('"chunkIndex":')
  })

  test('passes only verified JWT identity to the proposal tool and reports approval is still required', async () => {
    const userId = '507f1f77bcf86cd799439042'
    const token = issueTestToken({ subject: userId })
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall(
          'proposeCandidateStageUpdate',
          { candidateId, newStage: 'Interview' },
          'proposal-call',
        ),
      ))
      .mockResolvedValueOnce(finalCompletion('The candidate was moved to interview.'))
    executeRecruitmentTool.mockResolvedValue({
      actionId: '507f1f77bcf86cd799439012',
      candidateId,
      candidateName: 'Taylor Reed',
      status: 'pending',
      oldStage: 'Applied',
      newStage: 'Interview',
    })

    mockAuthenticatedUser(User, { _id: userId })
    const response = await withAuth(
      request(app).post('/api/ai/chat'),
      { token },
    )
      .send({ message: `Propose an interview stage for candidate ${candidateId}.` })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/pending recruiter\/admin approval/i)
    expect(response.body.data.answer).toMatch(/no candidate stage has been changed/i)
    expect(response.body.data.proposals).toEqual([{
      actionId: '507f1f77bcf86cd799439012',
      candidateId,
      candidateName: 'Taylor Reed',
      oldStage: 'Applied',
      newStage: 'Interview',
      status: 'pending',
    }])
    expect(executeRecruitmentTool).toHaveBeenCalledWith(
      'proposeCandidateStageUpdate',
      { candidateId, newStage: 'Interview' },
      { user: { id: userId, name: 'Test Recruiter', email: 'recruiter@example.com', role: 'recruiter' } },
    )
    const proposalToolMessage = createCompletion.mock.calls[1][0].messages
      .find((message) => message.role === 'tool')
    expect(proposalToolMessage.content).not.toContain(candidateId)
    expect(proposalToolMessage.content).not.toContain('Taylor Reed')
    expect(proposalToolMessage.content).not.toContain('507f1f77bcf86cd799439012')
    expect(createCompletion.mock.calls[0][0].tools.map((tool) => tool.function.name))
      .not.toContain('approveAction')
  })

  test('searches by name, waits for the unique result, then returns proposal metadata', async () => {
    const candidateId = '507f191e810c19729de860ea'
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { name: 'Clan' }, 'candidate-search'),
      ))
      .mockResolvedValueOnce(completionWithTools(
        toolCall(
          'proposeCandidateStageUpdate',
          { candidateId, newStage: 'Interview' },
          'stage-proposal',
        ),
      ))
      .mockResolvedValueOnce(finalCompletion('The candidate was moved to interview.'))
    executeRecruitmentTool.mockImplementation(async (name, args) => {
      if (name === 'searchCandidates') {
        expect(args).toEqual({ name: 'Clan' })
        return {
          count: 1,
          limit: 2,
          results: [{
            id: candidateId,
            name: 'Clan Reed',
            skills: ['React'],
            experience: 3,
            noticePeriod: 14,
            stage: 'Applied',
            jobId: null,
          }],
        }
      }

      expect(name).toBe('proposeCandidateStageUpdate')
      expect(args).toEqual({ candidateId, newStage: 'Interview' })
      return {
        actionId: '507f1f77bcf86cd799439012',
        candidateId,
        candidateName: 'Clan Reed',
        status: 'pending',
        oldStage: 'Applied',
        newStage: 'Interview',
      }
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Move Clan to interview stage' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/Clan Reed from Applied to Interview/i)
    expect(response.body.data.answer).toMatch(/pending recruiter\/admin approval/i)
    expect(response.body.data.answer).toMatch(/no candidate stage has been changed/i)
    expect(response.body.data.proposals).toEqual([{
      actionId: '507f1f77bcf86cd799439012',
      candidateId,
      candidateName: 'Clan Reed',
      oldStage: 'Applied',
      newStage: 'Interview',
      status: 'pending',
    }])
    expect(executeRecruitmentTool.mock.calls.map(([name]) => name)).toEqual([
      'searchCandidates',
      'proposeCandidateStageUpdate',
    ])
    const candidateSearchResult = createCompletion.mock.calls[1][0].messages
      .find((message) => message.role === 'tool' && message.tool_call_id === 'candidate-search')
    expect(candidateSearchResult.content).toContain(candidateId)
    expect(candidateSearchResult.content).toContain('Clan Reed')
    expect(createCompletion.mock.calls[0][0].messages[0].content)
      .toMatch(/first call searchCandidates with the supplied name and wait for its result/i)
    expect(createCompletion.mock.calls[0][0].parallel_tool_calls).toBe(false)
  })

  test('does not return the generic fallback for a stage request when Groq skips tool calls', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {})
    createCompletion.mockResolvedValueOnce(
      finalCompletion('I could not find enough verified recruitment information to answer that.'),
    )

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Move Clan to interview stage' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/could not verify the candidate/i)
    expect(response.body.data.answer).not.toMatch(/could not find enough verified/i)
    expect(response.body.data.proposals).toEqual([])
    expect(response.body.data.toolCalls).toEqual([])
    expect(warning).toHaveBeenCalledWith(
      'AI stage-change request returned without tool calls',
      { model: 'test-model' },
    )
  })

  test('asks the recruiter to check the name when no candidate matches', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { name: 'Clan' }, 'candidate-search'),
      ))
      .mockResolvedValueOnce(finalCompletion('I could not find enough verified recruitment information.'))
    executeRecruitmentTool.mockResolvedValue({ count: 0, limit: 2, results: [] })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Move Clan to interview stage' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/couldn't find a candidate named "Clan"/i)
    expect(response.body.data.answer).toMatch(/check the candidate's name/i)
    expect(response.body.data.proposals).toEqual([])
    expect(executeRecruitmentTool).toHaveBeenCalledTimes(1)
  })

  test('does not propose when multiple candidates match the supplied name', async () => {
    const candidates = [
      { id: candidateId, name: 'Clan Reed', stage: 'Applied' },
      { id: '507f1f77bcf86cd799439011', name: 'Clan Wright', stage: 'Screening' },
    ]
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { name: 'Clan' }, 'candidate-search'),
      ))
      .mockResolvedValueOnce(completionWithTools(
        toolCall(
          'proposeCandidateStageUpdate',
          { candidateId, newStage: 'Interview' },
          'stage-proposal',
        ),
      ))
      .mockResolvedValueOnce(finalCompletion('The candidate was moved to interview.'))
    executeRecruitmentTool.mockResolvedValue({
      count: 2,
      limit: 2,
      results: candidates.map((candidate) => ({
        ...candidate,
        skills: [],
        experience: 0,
        noticePeriod: null,
        jobId: null,
      })),
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Move Clan to interview stage' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/multiple candidates match "Clan"/i)
    expect(response.body.data.answer).toMatch(/identify the correct candidate/i)
    expect(response.body.data.proposals).toEqual([])
    expect(executeRecruitmentTool).toHaveBeenCalledTimes(1)
    expect(response.body.data.toolCalls[1]).toMatchObject({
      name: 'proposeCandidateStageUpdate',
      success: false,
      error: 'Unique candidate search required',
    })
  })

  test('explains proposal creation failure without claiming a proposal exists', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { name: 'Clan' }, 'candidate-search'),
      ))
      .mockResolvedValueOnce(completionWithTools(
        toolCall(
          'proposeCandidateStageUpdate',
          { candidateId, newStage: 'Interview' },
          'stage-proposal',
        ),
      ))
      .mockResolvedValueOnce(finalCompletion('The candidate was moved to interview.'))
    executeRecruitmentTool.mockImplementation(async (name) => {
      if (name === 'searchCandidates') {
        return {
          count: 1,
          limit: 2,
          results: [{
            id: candidateId,
            name: 'Clan Reed',
            skills: [],
            experience: 0,
            noticePeriod: null,
            stage: 'Applied',
            jobId: null,
          }],
        }
      }
      throw new HttpError(409, 'Candidate is already in Interview')
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Move Clan to interview stage' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/Candidate is already in Interview/i)
    expect(response.body.data.answer).toMatch(/No proposal was created/i)
    expect(response.body.data.answer).not.toMatch(/pending your approval/i)
    expect(response.body.data.proposals).toEqual([])
    expect(response.body.data.toolCalls[1]).toMatchObject({
      name: 'proposeCandidateStageUpdate',
      success: false,
    })
  })

  test('requires authentication before the AI can invoke any tools', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall(
          'proposeCandidateStageUpdate',
          { candidateId, newStage: 'Interview' },
          'proposal-call',
        ),
      ))
      .mockResolvedValueOnce(finalCompletion('The candidate was moved to interview.'))
    const response = await request(app).post('/api/ai/chat')
      .send({ message: `Propose an interview stage for candidate ${candidateId}.` })

    expect(response.status).toBe(401)
    expect(createCompletion).not.toHaveBeenCalled()
    expect(executeRecruitmentTool).not.toHaveBeenCalled()
  })

  test('overrides unsupported policy claims when mixed retrieval finds no policy passages', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { skills: ['React'] }, 'candidate-call'),
        toolCall('searchPolicyDocuments', { query: 'remote work allowance' }, 'policy-call'),
      ))
      .mockResolvedValueOnce(finalCompletion(
        'A React candidate is available. The company allows unlimited remote work.',
      ))
    executeRecruitmentTool.mockImplementation(async (name) => {
      if (name === 'searchCandidates') {
        return {
          count: 1,
          limit: 10,
          results: [{
            id: candidateId,
            name: 'Ada Lovelace',
            skills: ['React'],
            experience: 5,
            noticePeriod: 14,
            stage: 'Interview',
            jobId,
          }],
        }
      }
      return { count: 0, results: [] }
    })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'What is the remote work policy?' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(
      /policy information is unavailable in the uploaded documents/i,
    )
    expect(response.body.data.answer).not.toContain('unlimited remote work')
    expect(response.body.data.answer).not.toContain('A React candidate')
    expect(response.body.data.toolCalls).toEqual([
      { name: 'searchCandidates', success: true, recordsReturned: 1 },
      { name: 'searchPolicyDocuments', success: true, recordsReturned: 0 },
    ])
  })

  test('does not execute unknown tools or malformed arguments', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('arbitraryDatabaseOperation', {}, 'unknown-call'),
        toolCall('searchCandidates', '{malformed-json}', 'invalid-call'),
      ))
      .mockResolvedValueOnce(finalCompletion('The data has been changed.'))

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Update the candidate record.' })

    expect(response.status).toBe(200)
    expect(executeRecruitmentTool).not.toHaveBeenCalled()
    expect(response.body.data.answer).toMatch(/could not find enough verified/i)
    expect(response.body.data.toolCalls).toEqual([
      {
      name: 'arbitraryDatabaseOperation',
      success: false,
      recordsReturned: 0,
      error: 'Unsupported tool',
      },
      {
        name: 'searchCandidates',
        success: false,
        recordsReturned: 0,
        error: 'Malformed tool arguments',
      },
    ])
  })

  test('validates the request message and rejects extra fields', async () => {
    const missingMessage = await apiRequest('post', '/api/ai/chat').send({})
    const extraField = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Show stats', debug: true })

    expect(missingMessage.status).toBe(400)
    expect(extraField.status).toBe(400)
    expect(createCompletion).not.toHaveBeenCalled()
  })

  test('returns a clear rate-limit response when Groq rejects the request', async () => {
    createCompletion.mockRejectedValueOnce({ status: 429 })

    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Show recruitment stats.' })

    expect(response.status).toBe(429)
    expect(response.body.message).toMatch(/rate limited/i)
  })

  test('logs safe Groq diagnostics while preserving the generic client error', async () => {
    const sensitiveQuestion = `Find Ada Lovelace ${candidateId} ada@example.com`
    const groqError = new Error(`400 invalid request for ${sensitiveQuestion} Bearer gsk_testsecret`)
    groqError.name = 'BadRequestError'
    groqError.status = 400
    groqError.error = {
      code: 'invalid_request_error',
      type: 'invalid_request_error',
      message: sensitiveQuestion,
    }
    groqError.headers = {
      get: (name) => {
        if (name === 'x-request-id') return 'req-safe-123'
        if (name === 'authorization') return 'Bearer do-not-log'
        return null
      },
    }

    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    createCompletion.mockRejectedValueOnce(groqError)
    const response = await apiRequest('post', '/api/ai/chat')
      .send({ message: sensitiveQuestion })
    const diagnosticLog = errorLog.mock.calls.find(
      ([message]) => message === 'Groq chat completion failed',
    )
    errorLog.mockRestore()

    expect(response.status).toBe(502)
    expect(response.body.message).toBe('The AI service could not complete the request.')
    expect(diagnosticLog[1]).toMatchObject({
      name: 'BadRequestError',
      status: 400,
      code: 'invalid_request_error',
      type: 'invalid_request_error',
      requestId: 'req-safe-123',
    })
    const serializedDiagnostics = JSON.stringify(diagnosticLog[1])
    for (const sensitiveValue of ['Ada', 'Lovelace', candidateId, 'ada@example.com', 'gsk_testsecret', 'do-not-log']) {
      expect(serializedDiagnostics).not.toContain(sensitiveValue)
    }
  })

  test('handles empty Groq responses and iteration limits explicitly', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    createCompletion.mockResolvedValueOnce({ choices: [] })
    const emptyResponse = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Show recruitment stats.' })
    errorLog.mockRestore()

    expect(emptyResponse.status).toBe(502)

    createCompletion.mockReset()
    for (let index = 0; index < 4; index += 1) {
      createCompletion.mockResolvedValueOnce(completionWithTools(
        toolCall('getRecruitmentStats', {}, `stats-${index}`),
      ))
    }
    executeRecruitmentTool.mockResolvedValue({
      totalJobs: 0,
      openJobs: 0,
      totalCandidates: 0,
      interviews: 0,
      hired: 0,
      candidatesByStage: {},
    })

    const iterationLimit = await apiRequest('post', '/api/ai/chat')
      .send({ message: 'Show recruitment stats.' })

    expect(iterationLimit.status).toBe(502)
    expect(iterationLimit.body.message).toMatch(/tool-call iterations/i)
    expect(executeRecruitmentTool).toHaveBeenCalledTimes(3)
  })
})
