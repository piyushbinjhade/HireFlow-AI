import { afterEach, describe, expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import Document from '../src/models/Document.js'
import DocumentChunk from '../src/models/DocumentChunk.js'
import {
  normalizeKeywords,
  retrieveDocumentPassages,
} from '../src/services/documentRetrievalService.js'

afterEach(() => {
  jest.restoreAllMocks()
})

function makeQuery(result) {
  const query = {
    sort: jest.fn(),
    select: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn(),
  }
  query.sort.mockReturnValue(query)
  query.select.mockReturnValue(query)
  query.limit.mockReturnValue(query)
  query.lean.mockResolvedValue(result)
  return query
}

describe('Document retrieval', () => {
  test('normalizes query words and removes duplicate terms', () => {
    expect(normalizeKeywords('  React, REACT and Node.js  ')).toEqual([
      'react',
      'and',
      'node',
      'js',
    ])
  })

  test('ranks exact normalized keyword matches and returns document/page/chunk sources', async () => {
    const documentId = new mongoose.Types.ObjectId()
    const fullMatchId = new mongoose.Types.ObjectId()
    const partialMatchId = new mongoose.Types.ObjectId()
    const chunkQuery = makeQuery([
      {
        _id: fullMatchId,
        documentId,
        pageNumber: 3,
        chunkIndex: 2,
        text: 'React is used for backend systems.',
      },
      {
        _id: partialMatchId,
        documentId,
        pageNumber: 1,
        chunkIndex: 0,
        text: 'React interface experience.',
      },
    ])
    const documentQuery = makeQuery([{
      _id: documentId,
      filename: 'generated.pdf',
      originalName: 'resume.pdf',
    }])
    const chunkFind = jest.spyOn(DocumentChunk, 'find').mockReturnValue(chunkQuery)
    const documentFind = jest.spyOn(Document, 'find').mockReturnValue(documentQuery)

    const results = await retrieveDocumentPassages('React backend')

    expect(chunkFind).toHaveBeenCalledWith({
      $text: { $search: 'react backend' },
    })
    expect(chunkQuery.sort).toHaveBeenCalledWith({ score: { $meta: 'textScore' } })
    expect(chunkQuery.limit).toHaveBeenCalledWith(500)
    expect(documentFind).toHaveBeenCalledWith({
      _id: { $in: [documentId] },
      processingStatus: 'completed',
    })
    expect(results).toEqual([
      {
        documentId: String(documentId),
        filename: 'resume.pdf',
        pageNumber: 3,
        chunkId: String(fullMatchId),
        text: 'React is used for backend systems.',
        score: 1,
      },
      {
        documentId: String(documentId),
        filename: 'resume.pdf',
        pageNumber: 1,
        chunkId: String(partialMatchId),
        text: 'React interface experience.',
        score: 0.5,
      },
    ])
  })

  test('validates query size and bounds the requested result count', async () => {
    await expect(retrieveDocumentPassages('   ')).rejects.toMatchObject({ statusCode: 400 })
    await expect(retrieveDocumentPassages('react', 11)).rejects.toMatchObject({
      statusCode: 400,
    })
    const tooManyTerms = Array.from({ length: 21 }, (_, index) => `keyword${index}`).join(' ')
    expect(() => normalizeKeywords(tooManyTerms)).toThrow(
      'Search query cannot contain more than 20 keywords',
    )
  })
})
