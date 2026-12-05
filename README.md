# Taskflow AI

A full-stack task workspace with a LangGraph-powered assistant, built with React, NestJS and PostgreSQL. The assistant can list, create and update only the signed-in user's tasks.

## Features

- **Auth:** register and login with bcrypt-hashed passwords and JWT access tokens (Passport JWT strategy).
- **Tasks CRUD:** create, list, view, update and delete tasks, scoped to the logged-in user, so users can never access each other's data.
- **Filtering and pagination:** filter by status and priority, search by title (`ILIKE`), paginated results with totals.
- **Summary endpoint:** task counts per status using a SQL `GROUP BY`.
- **Validation:** DTOs with `class-validator`; unknown fields are rejected.
- **PostgreSQL design:** UUID keys, enum columns, a composite index on `(ownerId, status)`, cascade delete.
- **API docs:** Swagger UI at `/docs`.
- **Health check:** `/api/health` verifies the database connection.
- **AI assistant:** LangGraph agent with task tools, powered by an OpenAI chat model.
- **AI task breakdown:** generates a validated 2–6 step proposal for a task; each step is reviewed and explicitly added by the user.
- **Web app:** responsive React workspace with authentication, task management and AI chat.
- **Testing:** unit tests for the service layer with Jest and a mocked repository.
- **DevOps:** Dockerfile (multi-stage), docker-compose with PostgreSQL, GitHub Actions CI.

## Tech stack

React · Vite · TypeScript · NestJS 10 · LangChain · LangGraph · OpenAI · PostgreSQL 16 · TypeORM · Passport JWT · Swagger · Docker

## Run locally

```bash
Copy-Item .env.example .env
docker compose up -d db
npm install
npm --prefix web install
npm run start:dev
npm run start:web
```

Open the web app at `http://localhost:5173`; the API is at `http://localhost:3000/api` and Swagger docs at `http://localhost:3000/docs`. For AI chat, add an OpenAI API key to `.env` as `OPENAI_API_KEY`.

Or run the full stack in Docker:

```bash
Copy-Item .env.example .env
docker compose up --build
```

The Docker web service is available at `http://localhost:5173`.

## API

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Create an account, returns a JWT |
| POST | `/api/auth/login` | Log in, returns a JWT |
| GET | `/api/tasks?status=&priority=&search=&page=&limit=` | List your tasks |
| GET | `/api/tasks/summary` | Count of tasks per status |
| GET | `/api/tasks/:id` | Get one task |
| POST | `/api/tasks` | Create a task |
| PATCH | `/api/tasks/:id` | Update a task |
| DELETE | `/api/tasks/:id` | Delete a task |
| POST | `/api/assistant/chat` | Chat with the authenticated task assistant |
| POST | `/api/assistant/breakdown` | Generate a human-reviewed task breakdown (`{ "taskId": "<uuid>" }`) |
| GET | `/api/health` | Health and database check |

Send the token as `Authorization: Bearer <token>` on task endpoints.

## Tests

```bash
npm run build
npm test
npm ci --prefix web
npm --prefix web run build
```

The CI workflow builds and tests the API and type-checks/builds the web app. Assistant breakdown proposals are tested for owner scoping and structured generation.

## Notes

`DB_SYNC=true` auto-creates tables for local development. For production, turn it off and use TypeORM migrations.
