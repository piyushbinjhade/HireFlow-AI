import multer from 'multer'
import path from 'node:path'
import HttpError from '../utils/HttpError.js'

const maxFileSize = 5 * 1024 * 1024

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxFileSize,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter(req, file, callback) {
    const extension = path.extname(file.originalname || '').toLowerCase()
    const mimeType = (file.mimetype || '').toLowerCase()

    if (extension !== '.pdf' || mimeType !== 'application/pdf') {
      callback(new HttpError(400, 'Upload a PDF file with a .pdf filename'))
      return
    }

    callback(null, true)
  },
})

const receivePdf = upload.single('file')

export default function uploadPdf(req, res, next) {
  receivePdf(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, 'PDF file must be 5 MB or smaller'))
      return
    }

    if (error?.name === 'MulterError') {
      next(new HttpError(400, 'Upload one PDF file using the file field'))
      return
    }

    next(error)
  })
}
