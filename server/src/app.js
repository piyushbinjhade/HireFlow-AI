import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import morgan from 'morgan'
import candidatesRoutes from './routes/candidatesRoutes.js'
import dashboardRoutes from './routes/dashboardRoutes.js'
import jobsRoutes from './routes/jobsRoutes.js'
import aiRoutes from './routes/aiRoutes.js'
import documentsRoutes from './routes/documentsRoutes.js'
import actionsRoutes from './routes/actionsRoutes.js'
import authRoutes from './routes/authRoutes.js'
import errorHandler from './middleware/errorHandler.js'
import HttpError from './utils/HttpError.js'

const app = express()

app.use(helmet())
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, Boolean(origin && origin === process.env.CLIENT_URL))
    },
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
)
morgan.token('path', (req) => req.path)
app.use(morgan(':method :path :status :response-time ms - :res[content-length]'))
app.use('/api/candidates/import/confirm', express.json({ limit: '6mb' }))
app.use(express.json({ limit: '10kb' }))

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'HireFlow AI API is running',
  })
})

app.use('/api/jobs', jobsRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/candidates', candidatesRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/ai', aiRoutes)
app.use('/api/documents', documentsRoutes)
app.use('/api/actions', actionsRoutes)

app.use((req, res, next) => {
  next(new HttpError(404, 'Route not found'))
})
app.use(errorHandler)

export default app