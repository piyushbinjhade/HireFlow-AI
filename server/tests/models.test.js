import { describe, expect, test } from '@jest/globals'
import Candidate from '../src/models/Candidate.js'
import Job from '../src/models/Job.js'

async function getValidationErrors(document) {
  try {
    await document.validate()
  } catch (error) {
    if (error.name !== 'ValidationError') throw error
    return error.errors
  }

  return {}
}

describe('Mongoose models', () => {
  test('applies Job defaults and rejects invalid required and enum values', async () => {
    const job = new Job({ title: ' Platform Engineer ' })
    await job.validate()

    expect(job.title).toBe('Platform Engineer')
    expect(job.status).toBe('Open')
    expect(job.requirements).toEqual([])
    expect(Job.schema.options.timestamps).toBe(true)

    const errors = await getValidationErrors(
      new Job({ title: ' ', employmentType: 'Temporary', status: 'Paused' }),
    )
    expect(errors.title).toBeDefined()
    expect(errors.employmentType).toBeDefined()
    expect(errors.status).toBeDefined()
  })

  test('normalizes Candidate email and applies defaults', async () => {
    const candidate = new Candidate({
      name: 'Taylor Reed',
      email: '  TAYLOR@EXAMPLE.COM  ',
    })
    await candidate.validate()

    expect(candidate.email).toBe('taylor@example.com')
    expect(candidate.experience).toBe(0)
    expect(candidate.skills).toEqual([])
    expect(candidate.stage).toBe('Applied')
    expect(Candidate.schema.options.timestamps).toBe(true)
  })

  test('rejects invalid Candidate email, numeric values, URL, and stage', async () => {
    const errors = await getValidationErrors(
      new Candidate({
        name: 'Taylor Reed',
        email: 'not-an-email',
        experience: -1,
        noticePeriod: 2.5,
        resumeUrl: 'file:///resume.pdf',
        stage: 'Promoted',
      }),
    )

    for (const field of ['email', 'experience', 'noticePeriod', 'resumeUrl', 'stage']) {
      expect(errors[field]).toBeDefined()
    }
  })

  test('defines indexes for candidate email, stage, and jobId', () => {
    const indexedFields = Candidate.schema.indexes().map(([fields]) => Object.keys(fields)[0])

    expect(indexedFields).toEqual(expect.arrayContaining(['email', 'stage', 'jobId']))
  })
})
