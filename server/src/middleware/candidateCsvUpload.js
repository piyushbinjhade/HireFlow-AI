import multer from 'multer'
import path from 'node:path'
import HttpError from '../utils/HttpError.js'

const allowedMimeTypes = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
])

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter(req, file, callback) {
    const extension = path.extname(file.originalname || '').toLowerCase()
    const mimeType = (file.mimetype || '').toLowerCase()

    if (extension !== '.csv' || !allowedMimeTypes.has(mimeType)) {
      callback(new HttpError(400, 'Upload a CSV file with a .csv filename'))
      return
    }

    callback(null, true)
  },
})

export default upload.single('file')
