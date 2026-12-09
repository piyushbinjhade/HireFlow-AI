# HireFlow AI

HireFlow AI is a recruitment workspace built with React, Vite, Express, and MongoDB. It includes authenticated job and candidate management, reviewed CSV candidate import, policy PDF processing, and an AI assistant.

## Project structure

- `client/` - React + Vite frontend
- `server/` - Express API and MongoDB connection

## Configuration

The backend reads `server/.env`. If it does not exist yet, create it from the example without replacing an existing file:

```powershell
if (-not (Test-Path .\server\.env)) {
  Copy-Item .\server\.env.example .\server\.env
}
```

Set `MONGO_URI` to a reachable MongoDB connection string, `CLIENT_URL` to the frontend origin (the example uses `http://localhost:5173`), and replace the example `JWT_SECRET` with a cryptographically random value of at least 32 characters. `PORT` defaults to `5000` when omitted. The Groq values are needed only when using the AI assistant.

The frontend reads its API base URL from `client/.env`. Create it from the example if needed:

```powershell
if (-not (Test-Path .\client\.env)) {
  Copy-Item .\client\.env.example .\client\.env
}
```

Set `VITE_API_URL` to the backend API base URL (for local development, `http://localhost:5000/api`). Restart the Vite dev server after changing frontend environment variables.

## Run locally

Open two PowerShell terminals from the project root.

Backend:

```powershell
Set-Location .\server
npm install
npm run dev
```

Frontend:

```powershell
Set-Location .\client
npm install
npm run dev
```

The API health endpoint is `http://localhost:5000/api/health`.

### Authentication

`POST /api/auth/register` creates recruiter accounts only. `POST /api/auth/login` issues a short-lived bearer token, and `GET /api/auth/me` returns the authenticated user. Recruitment and document APIs require authentication. Bootstrap the initial admin once using `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the process environment, then run `npm run bootstrap:admin` from `server/`. Public registration cannot create admins.

## API

- `POST /api/jobs`, `GET /api/jobs`, and `GET|PUT|DELETE /api/jobs/:id`
- `POST /api/candidates`, `GET /api/candidates`, and `GET|PUT|DELETE /api/candidates/:id`
- `PATCH /api/candidates/:id/stage` for enum-validated stage changes
- `POST /api/candidates/import/preview` and `POST /api/candidates/import/confirm` for CSV candidate imports
- `GET /api/dashboard/stats` for hiring totals and candidate counts by stage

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

Preview accepts `multipart/form-data` with a single `.csv` file in the `file` field. The upload is held in memory only, limited to 2 MB and 5,000 candidate rows. The CSV must include `name` and `email`; supported columns are `name`, `email`, `phone`, `skills`, `experience`, `currentCompany`, `noticePeriod`, and `jobId`. Skills may be separated by commas or semicolons.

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
