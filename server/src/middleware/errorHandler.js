import mongoose from 'mongoose'

export default function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error)
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Request body contains invalid JSON',
      data: null,
    })
  }

  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      message: 'Request body is too large',
      data: null,
    })
  }

  if (error.name === 'MulterError') {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE'
    return res.status(tooLarge ? 413 : 400).json({
      success: false,
      message: tooLarge
        ? 'CSV file must be 2 MB or smaller'
        : 'Upload one CSV file using the file field',
      data: null,
    })
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const errors = Object.fromEntries(
      Object.entries(error.errors).map(([field, detail]) => [field, detail.message]),
    )

    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      data: { errors },
    })
  }

  if (error instanceof mongoose.Error.CastError) {
    return res.status(400).json({
      success: false,
      message: `Invalid value for ${error.path}`,
      data: null,
    })
  }

  if (error.code === 11000) {
    return res.status(400).json({
      success: false,
      message: 'A record with that value already exists',
      data: null,
    })
  }

  const statusCode = error.statusCode || 500
  if (statusCode >= 500) {
    console.error('Unhandled API error', {
      name: typeof error.name === 'string' ? error.name : 'Error',
      statusCode,
      code: typeof error.code === 'string' || typeof error.code === 'number'
        ? error.code
        : undefined,
    })
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && !error.exposeMessage
      ? 'An unexpected error occurred'
      : error.message,
    data: error.data ?? null,
  })
}
