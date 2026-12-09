import { describe, expect, test } from '@jest/globals'
import {
  chunkPdfPages,
  extractPdfPages,
  hasPdfSignature,
  PDF_CHUNK_OVERLAP,
  PDF_CHUNK_SIZE,
} from '../src/services/pdfDocumentService.js'
import { createPdf } from './pdfFixture.js'

describe('PDF document processing', () => {
  test('extracts readable text page by page and preserves the source page numbers', async () => {
    const pages = await extractPdfPages(createPdf([
      'Candidate has React experience.',
      'Candidate is available in two weeks.',
    ]))

    expect(pages).toEqual([
      { pageNumber: 1, text: 'Candidate has React experience.' },
      { pageNumber: 2, text: 'Candidate is available in two weeks.' },
    ])
  })

  test('validates PDF bytes and rejects malformed content', async () => {
    const malformedPdf = Buffer.from('%PDF-1.4\nThis is not a valid PDF')

    expect(hasPdfSignature(malformedPdf)).toBe(true)
    expect(hasPdfSignature(Buffer.from('not a PDF'))).toBe(false)
    await expect(extractPdfPages(Buffer.from('not a PDF'))).rejects.toMatchObject({
      statusCode: 400,
    })
    await expect(extractPdfPages(malformedPdf)).rejects.toMatchObject({
      statusCode: 400,
    })
  })

  test('rejects PDFs above the page-count limit', async () => {
    const pdf = createPdf(Array.from({ length: 101 }, () => 'policy'))

    await expect(extractPdfPages(pdf)).rejects.toMatchObject({
      statusCode: 413,
      message: 'PDF cannot contain more than 100 pages',
    })
  })

  test('creates bounded overlapping chunks with document IDs and original page numbers', () => {
    const documentId = '507f1f77bcf86cd799439011'
    const uploadedBy = '507f1f77bcf86cd799439099'
    const chunks = chunkPdfPages([
      { pageNumber: 4, text: 'a'.repeat(1600) },
      { pageNumber: 7, text: 'second page' },
    ], documentId, uploadedBy)

    expect(PDF_CHUNK_SIZE).toBe(800)
    expect(PDF_CHUNK_OVERLAP).toBe(150)
    expect(chunks.map(({ chunkIndex, pageNumber, documentId: id, uploadedBy: ownerId }) => ({
      chunkIndex,
      pageNumber,
      documentId: id,
      uploadedBy: ownerId,
    }))).toEqual([
      { chunkIndex: 0, pageNumber: 4, documentId, uploadedBy },
      { chunkIndex: 1, pageNumber: 4, documentId, uploadedBy },
      { chunkIndex: 2, pageNumber: 4, documentId, uploadedBy },
      { chunkIndex: 3, pageNumber: 7, documentId, uploadedBy },
    ])
    expect(chunks[0].text.slice(-PDF_CHUNK_OVERLAP))
      .toBe(chunks[1].text.slice(0, PDF_CHUNK_OVERLAP))
    expect(chunks.every((chunk) => chunk.text.length <= PDF_CHUNK_SIZE)).toBe(true)

    expect(chunkPdfPages([
      { pageNumber: 8, text: '' },
      { pageNumber: 9, text: '   ' },
      { pageNumber: 10, text: 'short' },
    ], documentId, uploadedBy)).toEqual([
      {
        documentId,
        uploadedBy,
        pageNumber: 10,
        chunkIndex: 0,
        text: 'short',
      },
    ])
  })
})
