# HireFlow AI

HireFlow AI is a recruitment management workspace for tracking jobs and candidates, importing reviewed candidate data, and answering recruitment and policy questions with source evidence. Candidate-stage changes proposed by AI remain pending until an authorized person approves them.

## Features

- Recruiter and admin authentication with short-lived JWT access tokens.
- Job and candidate CRUD, candidate search and filtering, and hiring-stage management.
- CSV preview, validation, normalization, and explicit import confirmation.
- Dashboard totals and candidate-stage distribution.
- Authenticated PDF upload, page-wise text extraction, chunk storage, and keyword retrieval with citations.
- Groq assistant tools for live recruitment data and policy-document passages.
- Human-reviewed AI stage proposals; the assistant cannot directly update candidate stages.

## Technology stack

- Frontend: React, Vite, React Router, Axios, and lucide-react.
- Backend: Node.js (22.13 or later), Express, and Mongoose.
- Database: MongoDB.
- AI: Groq SDK and a configurable Groq model.
- Document processing: PDF.js (`pdfjs-dist`) and MongoDB text search.
- Tests: Jest and Supertest.

Document retrieval uses normalized keyword matching and is not embedding-based semantic search.

## Architecture overview

The frontend is a separate Vite application. It calls the Express API through one Axios client and sends the JWT in the `Authorization: Bearer` header. The API authenticates requests and loads the current user from MongoDB before protected routes execute. Controllers validate request data and call focused services for authentication, CSV processing, document retrieval, AI tools, and safe actions.

The AI assistant receives only allowlisted tools. Policy retrieval uses the verified request user's role to scope documents. The AI action tool can create a pending candidate-stage proposal only; the authenticated action API validates approval and checks the candidate's current stage before applying the specific update.

### AI data handling

When AI chat is used, the user's question and tool results needed to answer it are sent to the configured Groq service. Candidate search results include candidate names, IDs, skills, experience, notice period, and stage, but not email addresses or phone numbers. Retrieved policy passages are sent so the model can answer and cite them. Only upload or query information that your organization is authorized to process with that provider.

## Project structure

```text
client/
  src/
    api/                 Axios API client
    auth/                Authentication context and token storage
    components/          Shared UI components
    pages/               Dashboard, jobs, candidates, import, documents, assistant
server/
  scripts/               One-time admin bootstrap
  src/
    config/              MongoDB connection
    controllers/         HTTP request handlers
    middleware/          Authentication, uploads, error handling
    models/              Mongoose schemas
    routes/              Express API routes
    services/            Business logic and AI/document services
    utils/               Validation and HTTP errors
  tests/                 Jest/Supertest tests
```

## Configuration

The backend reads `server/.env`. If it does not exist yet, create it from the example without replacing an existing file:

```powershell
if (-not (Test-Path .\server\.env)) {
  Copy-Item .\server\.env.example .\server\.env
}
```

Set `MONGO_URI` to a reachable MongoDB connection string, `CLIENT_URL` to the exact frontend origin (the example uses `http://localhost:5173`), and replace the example `JWT_SECRET` with a cryptographically random value of at least 32 bytes. `PORT` defaults to `5000` when omitted. `GROQ_API_KEY` is needed to use the AI assistant; `GROQ_MODEL` is optional and defaults to `llama-3.3-70b-versatile`.

The frontend reads its API base URL from `client/.env`. Create it from the example if needed:

```powershell
if (-not (Test-Path .\client\.env)) {
  Copy-Item .\client\.env.example .\client\.env
}
```

Set `VITE_API_URL` to the backend API base URL (for local development, `http://localhost:5000/api`). Restart the Vite dev server after changing frontend environment variables. Production builds must set this variable to the deployed API base URL.

### Environment variables

| Variable | Used by | Required | Purpose |
| --- | --- | --- | --- |
| `MONGO_URI` | Backend | Yes | MongoDB connection string |
| `JWT_SECRET` | Backend | Yes | Random signing secret of at least 32 bytes |
| `CLIENT_URL` | Backend | Yes | Exact allowed frontend origin for CORS |
| `PORT` | Backend | No | HTTP port; defaults to `5000` |
| `NODE_ENV` | Backend | No | Runtime environment |
| `GROQ_API_KEY` | Backend | For AI | Groq API key; never put it in frontend variables |
| `GROQ_MODEL` | Backend | No | Groq model override |
| `VITE_API_URL` | Frontend build | Production | API base URL, including `/api` |
| `ADMIN_EMAIL` | Admin bootstrap only | When bootstrapping | Email for the initial admin account |
| `ADMIN_PASSWORD` | Admin bootstrap only | When bootstrapping | Password for the initial admin account |

Keep real `.env` files and deployment secrets out of Git. The committed `.env.example` files contain placeholders only.

## Run locally

Prerequisites: Node.js 22.13 or later and a reachable MongoDB database. Create the local environment files as described above, then open two PowerShell terminals from the project root.

Backend:

```powershell
Set-Location .\server
npm ci
npm run dev
```

Frontend:

```powershell
Set-Location .\client
npm ci
npm run dev
```

The API health endpoint is `http://localhost:5000/api/health`.

## Demo walkthrough

1. Register a recruiter account at `http://localhost:5173/login`.
2. Create a job, add a candidate, and use the candidate table to update a stage.
3. Use **Import Candidates** to preview a CSV, review validation feedback, and confirm valid rows.
4. Upload a text-based policy PDF in **Documents**.
5. Ask the assistant a question about current candidates or jobs, then ask a policy question and check its filename/page/chunk citations.
6. Ask the assistant to propose a candidate-stage change. Verify the proposal card appears and use **Approve** or **Reject** explicitly; the candidate is not changed before approval.

The repository does not include demo credentials or sample production data. An initial admin can be provisioned once with the bootstrap script described below.

### Authentication

`POST /api/auth/register` creates recruiter accounts only. `POST /api/auth/login` issues a short-lived bearer token, and `GET /api/auth/me` returns the authenticated user. Recruitment and document APIs require authentication. Bootstrap the initial admin once using `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the process environment, then run `npm run bootstrap:admin` from `server/`. Public registration cannot create admins.

## API

- `POST /api/auth/register`, `POST /api/auth/login`, and authenticated `GET /api/auth/me`
- `POST /api/jobs`, `GET /api/jobs`, and `GET|PUT|DELETE /api/jobs/:id`
- `POST /api/candidates`, `GET /api/candidates`, and `GET|PUT|DELETE /api/candidates/:id`
- `PATCH /api/candidates/:id/stage` for enum-validated stage changes
- `POST /api/candidates/import/preview` and `POST /api/candidates/import/confirm` for CSV candidate imports
- `GET /api/dashboard/stats` for hiring totals and candidate counts by stage
- Authenticated `POST /api/ai/chat` for recruitment and policy-document questions
- Authenticated `POST /api/documents/upload`, `GET /api/documents`, `POST /api/documents/search`, and `DELETE /api/documents/:id`
- Authenticated `POST /api/actions/propose`, `GET /api/actions/pending`, `POST /api/actions/:id/approve`, and `POST /api/actions/:id/reject`

Job lists support `search` and `status` filters. Candidate lists support `search`, `stage`, and `jobId` filters plus `page` and `limit` pagination (default 1 and 20; maximum limit 100). Responses use `success`, `message`, and `data` fields. Deleting a job with linked candidates returns `409` to avoid orphaning their references.

### Human-approved AI actions

The assistant may call the allowlisted `proposeCandidateStageUpdate` tool, which creates a pending candidate stage proposal only. The tool accepts a candidate ID and a stage from the Candidate model enum; it cannot approve or directly execute a change.

All action endpoints require an authenticated recruiter or admin bearer token:

- `POST /api/actions/propose` with `{ "candidateId": "...", "newStage": "Interview" }`
- `GET /api/actions/pending`
- `POST /api/actions/:id/approve`
- `POST /api/actions/:id/reject` with an optional `{ "reason": "..." }`

Candidate records have no per-user owner field, so recruiters and admins share workspace-wide candidate access, consistent with the existing candidate APIs. Approval atomically claims only a pending action and updates the candidate only when its current stage still equals the proposal's recorded `oldValue`. Repeated approvals and stale proposals conflict; stale proposals are marked failed. Rejection changes only the proposal. Audit events record the verified user and each lifecycle transition. The legacy `candidate_stage_change` action type remains readable so existing pending proposals can still be reviewed; new proposals use `updateCandidateStage`.

### Candidate CSV import

Preview accepts `multipart/form-data` with a single `.csv` file in the `file` field. The upload is held in memory only, limited to 2 MB and 5,000 candidate rows. The CSV must include `name` and `email`; supported columns are `name`, `email`, `phone`, `skills`, `experience`, `currentCompany`, `noticePeriod`, and `jobId`. Skills may be separated by commas or semicolons. The downloadable sample CSV includes intentionally messy candidate values and blank job IDs to demonstrate cleaning without assigning candidates to a job.

`jobId` is optional: omit the column or leave its value blank to import an unassigned candidate. If supplied, it must be a well-formed ID for a job that currently exists; malformed and nonexistent IDs remain invalid and are shown in the preview's Job ID column. The server checks job references again during confirmation, and MongoDB generates each candidate's own `_id`.

The preview response returns `data.totalRows`, `data.validRows`, `data.invalidRows`, and `data.rows`. Each row includes its CSV `rowNumber`, normalized `normalizedData`, and `errors` and `warnings` arrays. For example:

```json
{
  "success": true,
  "message": "Candidate CSV preview generated",
  "data": {
    "totalRows": 1,
    "validRows": 1,
    "invalidRows": 0,
    "rows": [{
      "rowNumber": 2,
      "normalizedData": {
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "skills": ["React", "Node.js"],
        "experience": 2,
        "phone": "+15551230000"
      },
      "errors": [],
      "warnings": []
    }]
  }
}
```

Confirm accepts JSON containing the previewed row numbers and normalized data; preview `errors` and `warnings` are not trusted:

```json
{
  "records": [
    {
      "rowNumber": 2,
      "normalizedData": {
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "skills": ["React", "Node.js"],
        "experience": 2
      }
    }
  ]
}
```

The server validates the data, referenced jobs, and duplicate emails again at confirmation. Only rows that pass are inserted. The response includes `importedRows`, `invalidRows`, `failedRows`, and per-row statuses (`imported`, `invalid`, or `failed`). Confirmation reports per-row results; it does not rely on the client to decide which rows are valid.

### Policy PDF documents

Authenticated recruiters can upload, list, search, and delete their own policy PDFs. Admins can list, search, and delete documents across recruiters. Ownership is assigned from the verified JWT user; request-supplied user IDs and roles are not used.

Uploads accept one `.pdf` file with `application/pdf` MIME type, limited to 5 MB and 100 pages. The API also checks the PDF signature, extracts text one page at a time, and rejects malformed, unreadable, encrypted, or textless (scanned) PDFs. Uploaded bytes are processed in memory and are not saved to a public or permanent file directory. Document metadata and extracted chunks are stored separately in MongoDB. Chunks are about 800 characters with 150 characters of overlap and retain page and chunk indexes.

Document retrieval uses normalized keyword matching and transparent lexical scores; it is **not semantic search**. Search returns at most 10 relevant passages with source filename, page, chunk index, and chunk ID. Recruiters can retrieve only their own documents; admins can retrieve across users.

Endpoints (all require a bearer token):

- `POST /api/documents/upload` - multipart form with one `file` field.
- `GET /api/documents?page=1&limit=20` - paginated metadata; recruiters see their own documents and admins see all.
- `POST /api/documents/search` - JSON `{ "query": "notice period policy", "limit": 5 }`; `limit` is optional and capped at 10.
- `DELETE /api/documents/:id` - uploader or admin only.

Upload and delete use MongoDB transactions on replica-set/sharded deployments. On standalone MongoDB, the API attempts compensating cleanup: upload failures remove inserted chunks and metadata, while deletes remove chunks before metadata. If cleanup itself fails, the document is marked `failed` where possible and remains retryable by its owner or an admin; this fallback is not fully atomic.

Documents created before uploader ownership was added have no reliable owner assignment. They remain visible/searchable to admins; no automatic ownership migration is performed.

Run the backend tests from `server/` with:

```powershell
npm test
```

Run frontend checks from `client/` with:

```powershell
npm run lint
npm run build
```

## Deployment

No hosting-provider configuration or deployment is included in this repository. Deploy the API and frontend separately:

1. **API service:** use `server/` as the service root, Node.js 22.13 or later, `npm ci` as the install command, and `npm start` as the start command. Configure `MONGO_URI`, a strong `JWT_SECRET`, the exact public frontend origin in `CLIENT_URL`, and `GROQ_API_KEY` if AI features are enabled. The service uses the platform-provided `PORT` when available. Configure the service health check to call `/api/health`.
2. **MongoDB:** use a production database and a restricted database user. Configure its network access for the API host. The document upload/delete code uses transactions on replica-set or sharded MongoDB deployments; it uses compensating cleanup on standalone MongoDB.
3. **Frontend static host:** use `client/` as the project root, `npm ci` as the install command, `npm run build` as the build command, and `dist/` as the publish directory. Set `VITE_API_URL` to the deployed API URL ending in `/api` at build time. Configure the host's SPA fallback so routes such as `/assistant` and `/documents` serve `index.html`.
4. **CORS and HTTPS:** set `CLIENT_URL` to the exact HTTPS frontend origin (no path or trailing slash). Serve both applications over HTTPS and keep all credentials in the hosting platform's secret/environment settings.
5. **Initial admin:** run the one-time `npm run bootstrap:admin` command from `server/` with `ADMIN_EMAIL` and `ADMIN_PASSWORD` set only in the command environment. Do not expose these values as public runtime configuration or commit them.

`/api/health` confirms that the API process is responding; it does not continuously verify MongoDB readiness after startup. Login rate limiting is in-memory and per API process, so a multi-instance public deployment should use a shared rate-limit store. Deployment and production behavior have not been verified from this repository.
