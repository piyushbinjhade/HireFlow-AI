import mongoose from 'mongoose'

const candidateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Candidate name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Candidate email is required'],
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    phone: {
      type: String,
      trim: true,
    },
    skills: {
      type: [{ type: String, trim: true, minlength: 1 }],
      default: [],
    },
    experience: {
      type: Number,
      min: [0, 'Experience cannot be negative'],
      default: 0,
    },
    currentCompany: {
      type: String,
      trim: true,
    },
    noticePeriod: {
      type: Number,
      min: [0, 'Notice period cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Notice period must be a whole number of days',
      },
    },
    resumeUrl: {
      type: String,
      trim: true,
      validate: {
        validator(value) {
          if (!value) return true

          try {
            return ['http:', 'https:'].includes(new URL(value).protocol)
          } catch {
            return false
          }
        },
        message: 'Resume URL must be a valid HTTP or HTTPS URL',
      },
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
    },
    stage: {
      type: String,
      enum: ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected'],
      default: 'Applied',
    },
  },
  { timestamps: true },
)

candidateSchema.index({ email: 1 })
candidateSchema.index({ stage: 1 })
candidateSchema.index({ jobId: 1 })

const Candidate =
  mongoose.models.Candidate || mongoose.model('Candidate', candidateSchema)

export default Candidate
