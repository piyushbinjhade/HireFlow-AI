import mongoose from 'mongoose'

const documentChunkSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    pageNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 800,
    },
  },
  { timestamps: true },
)

documentChunkSchema.index({ documentId: 1, chunkIndex: 1 }, { unique: true })
documentChunkSchema.index({ uploadedBy: 1, documentId: 1 })
documentChunkSchema.index(
  { text: 'text' },
  { name: 'document_chunk_text', default_language: 'none' },
)

const DocumentChunk =
  mongoose.models.DocumentChunk || mongoose.model('DocumentChunk', documentChunkSchema)

export default DocumentChunk
