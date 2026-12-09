import mongoose from 'mongoose'

export async function connectDB() {
  const { MONGO_URI } = process.env

  if (!MONGO_URI) {
    throw new Error('Missing required environment variable: MONGO_URI')
  }

  try {
    await mongoose.connect(MONGO_URI)
    console.log(`MongoDB connected: ${mongoose.connection.host}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`MongoDB connection failed: ${message}`, { cause: error })
  }
}
