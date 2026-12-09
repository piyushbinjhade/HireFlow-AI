import mongoose from 'mongoose'

const jobSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Job title is required'],
      trim: true,
    },
    department: {
      type: String,
      trim: true,
    },
    location: {
      type: String,
      trim: true,
    },
    employmentType: {
      type: String,
      enum: ['Full-time', 'Part-time', 'Contract', 'Internship'],
    },
    description: {
      type: String,
      trim: true,
    },
    requirements: {
      type: [{ type: String, trim: true, minlength: 1 }],
      default: [],
    },
    status: {
      type: String,
      enum: ['Open', 'Closed'],
      default: 'Open',
    },
  },
  { timestamps: true },
)

const Job = mongoose.models.Job || mongoose.model('Job', jobSchema)

export default Job
