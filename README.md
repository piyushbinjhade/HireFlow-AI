# HireFlow AI

HireFlow AI is a recruitment workspace built with React, Vite, Express, and MongoDB. The project includes the dashboard, job and candidate management, and a reviewed CSV candidate import workflow. Authentication is not implemented yet.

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

Set `MONGO_URI` to a reachable MongoDB connection string and `CLIENT_URL` to the frontend origin (the example uses `http://localhost:5173`). `PORT` defaults to `5000` when omitted. The API does not require the example JWT or Groq values in this phase.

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

## API

- `POST /api/jobs`, `GET /api/jobs`, and `GET|PUT|DELETE /api/jobs/:id`
- `POST /api/candidates`, `GET /api/candidates`, and `GET|PUT|DELETE /api/candidates/:id`
- `PATCH /api/candidates/:id/stage` for enum-validated stage changes
- `POST /api/candidates/import/preview` and `POST /api/candidates/import/confirm` for CSV candidate imports
- `GET /api/dashboard/stats` for hiring totals and candidate counts by stage

Job lists support `search` and `status` filters. Candidate lists support `search`, `stage`, and `jobId` filters plus `page` and `limit` pagination (default 1 and 20; maximum limit 100). Responses use `success`, `message`, and `data` fields. Deleting a job with linked candidates returns `409` to avoid orphaning their references.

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

Run the backend tests from `server/` with:

```powershell
npm test
```
