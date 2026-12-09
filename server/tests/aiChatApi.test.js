import { beforeEach, describe, expect, jest, test } from '@jest/globals'
import request from 'supertest'

const createCompletion = jest.fn()
const executeRecruitmentTool = jest.fn()
const recruitmentToolDefinitions = [
  'searchCandidates',
  'searchJobs',
  'getCandidateDetails',
  'getRecruitmentStats',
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
  createCompletion.mockReset()
  executeRecruitmentTool.mockReset()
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

    const response = await request(app)
      .post('/api/ai/chat')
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
    })
    expect(createCompletion).toHaveBeenCalledTimes(3)
    expect(createCompletion.mock.calls[0][0].model).toBe('test-model')

    const sentToolResults = createCompletion.mock.calls[1][0].messages
      .filter((message) => message.role === 'tool')
    const candidateToolResult = sentToolResults
      .find((message) => message.tool_call_id === 'candidate-call')
    expect(candidateToolResult.content).not.toContain(candidateId)
    expect(candidateToolResult.content).not.toContain('Ada Lovelace')
  })

  test('reports unavailable when no records are found, regardless of unsupported model claims', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('searchCandidates', { skills: ['Unmatched'] }),
      ))
      .mockResolvedValueOnce(finalCompletion('There are several matching candidates.'))
    executeRecruitmentTool.mockResolvedValue({ count: 0, limit: 10, results: [] })

    const response = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Find candidates with a rare skill.' })

    expect(response.status).toBe(200)
    expect(response.body.data.answer).toMatch(/could not find enough verified/i)
    expect(response.body.data.sources).toEqual([])
    expect(response.body.data.toolCalls[0]).toMatchObject({
      success: true,
      recordsReturned: 0,
    })
  })

  test('does not execute unknown tools or malformed arguments', async () => {
    createCompletion
      .mockResolvedValueOnce(completionWithTools(
        toolCall('arbitraryDatabaseOperation', {}, 'unknown-call'),
        toolCall('searchCandidates', '{malformed-json}', 'invalid-call'),
      ))
      .mockResolvedValueOnce(finalCompletion('The data has been changed.'))

    const response = await request(app)
      .post('/api/ai/chat')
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
    const missingMessage = await request(app).post('/api/ai/chat').send({})
    const extraField = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Show stats', debug: true })

    expect(missingMessage.status).toBe(400)
    expect(extraField.status).toBe(400)
    expect(createCompletion).not.toHaveBeenCalled()
  })

  test('returns a clear rate-limit response when Groq rejects the request', async () => {
    createCompletion.mockRejectedValueOnce({ status: 429 })

    const response = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Show recruitment stats.' })

    expect(response.status).toBe(429)
    expect(response.body.message).toMatch(/rate limited/i)
  })

  test('handles empty Groq responses and iteration limits explicitly', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    createCompletion.mockResolvedValueOnce({ choices: [] })
    const emptyResponse = await request(app)
      .post('/api/ai/chat')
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

    const iterationLimit = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Show recruitment stats.' })

    expect(iterationLimit.status).toBe(502)
    expect(iterationLimit.body.message).toMatch(/tool-call iterations/i)
    expect(executeRecruitmentTool).toHaveBeenCalledTimes(3)
  })
})
