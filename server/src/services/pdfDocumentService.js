import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import HttpError from '../utils/HttpError.js'

export const PDF_CHUNK_SIZE = 800
export const PDF_CHUNK_OVERLAP = 150

const maxPdfPages = 100
const maxExtractedCharacters = 2_000_000
const headerSearchLength = 1024

export function hasPdfSignature(buffer) {
  if (!Buffer.isBuffer(buffer)) return false
  const header = buffer.subarray(0, headerSearchLength).toString('latin1')
  return header.includes('%PDF-')
}

function extractPageText(items) {
  return items
    .map((item) => {
      if (typeof item.str !== 'string') return ''
      return `${item.str}${item.hasEOL ? '\n' : ' '}`
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

export async function extractPdfPages(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || !hasPdfSignature(buffer)) {
    throw new HttpError(400, 'Uploaded file does not contain a valid PDF signature')
  }

  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    stopAtErrors: true,
  })

  try {
    const pdf = await loadingTask.promise
    if (pdf.numPages > maxPdfPages) {
      throw new HttpError(413, `PDF cannot contain more than ${maxPdfPages} pages`)
    }

    const pages = []
    let extractedCharacters = 0

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const text = extractPageText(content.items)
      extractedCharacters += text.length
      if (extractedCharacters > maxExtractedCharacters) {
        throw new HttpError(413, 'PDF contains too much extractable text to process')
      }

      pages.push({ pageNumber, text })
      page.cleanup()
    }

    return pages
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Uploaded file is not a valid or readable PDF')
  } finally {
    await loadingTask.destroy()
  }
}

export function chunkPdfPages(pages, documentId, uploadedBy) {
  const chunks = []
  let chunkIndex = 0
  const step = PDF_CHUNK_SIZE - PDF_CHUNK_OVERLAP

  for (const page of pages) {
    const text = page.text.trim()
    if (!text) continue

    for (let start = 0; start < text.length; start += step) {
      const chunkText = text.slice(start, start + PDF_CHUNK_SIZE).trim()
      if (chunkText) {
        chunks.push({
          documentId,
          uploadedBy,
          pageNumber: page.pageNumber,
          chunkIndex,
          text: chunkText,
        })
        chunkIndex += 1
      }

      if (start + PDF_CHUNK_SIZE >= text.length) break
    }
  }

  return chunks
}
