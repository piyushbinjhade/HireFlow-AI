import 'dotenv/config'
import app from './src/app.js'
import { connectDB } from './src/config/db.js'

const port = process.env.PORT || 5000

async function startServer() {
  try {
    if (!process.env.CLIENT_URL) {
      throw new Error('Missing required environment variable: CLIENT_URL')
    }

    await connectDB()

    const server = app.listen(port, () => {
      console.log(`HireFlow AI API listening on port ${port}`)
    })

    server.on('error', (error) => {
      console.error(`HTTP server failed to start: ${error.message}`)
      process.exit(1)
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Server startup failed: ${message}`)
    process.exit(1)
  }
}

startServer()