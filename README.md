# PlanBox App (Softplan)

A full-stack task management application with a Node.js/Express REST API backed by PostgreSQL (via Docker) and a React + TypeScript front-end.

---

## Back-End

### Structure
The back-end uses Node.js and Express.js as a REST API and is located in the `./api/` directory:

- `./docker-compose.yml` defines the PostgreSQL 17 Docker service (`softplan_db`)
- `./db/init.sql` initializes the database tables (`users`, `tasks`, `task_shares`) and indexes
- `./db/migrate_add_users.sql`, `./db/migrate_add_task_sharing.sql` & `./db/migrate_tasks_id_identity.sql` provide SQL migrations for existing databases
- `./.env.example` provides the template for environment variables (copy to `./.env`)
- `./src/index.js` starts the HTTP server with `app.listen()` on port `3000`
- `./src/server.js` configures Express, CORS, Swagger UI, and mounts all API routes
- `./src/db.js` configures the PostgreSQL connection pool (`pg`)
- `./src/routes/auth.js` handles user registration, login, and profile retrieval
- `./src/routes/users.js` handles user search for task sharing
- `./src/routes/tasks.js` handles task CRUD operations and role-based task sharing
- `./src/middleware/auth.js` validates JWT `Bearer` tokens on protected routes
- `./src/utils/jwt.js` signs and verifies JWT access tokens
- `./src/utils/sanitize.js` sanitizes HTML input/output using `dompurify`
- `./src/swagger.yaml` contains the OpenAPI 3.1 documentation

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended)
- [Docker](https://www.docker.com/) & Docker Compose

### Database Setup (PostgreSQL with Docker)
The database runs in a Docker container defined in `./api/docker-compose.yml` (`postgres:17-alpine`).

> **Important:** The `./api/.env` file is ignored by Git (`.gitignore`). Before starting the Docker database or the API for the first time, you **must** create `./api/.env` by copying `./api/.env.example`.

1. Copy `.env.example` to `.env` inside `./api/`:
   - Linux / macOS / Git Bash:
     ```bash
     cd api
     cp .env.example .env
     ```
   - Windows (CMD / PowerShell):
     ```powershell
     cd api
     copy .env.example .env
     ```
   Adjust the values in `./api/.env` (such as `JWT_SECRET` and database credentials) if needed.
2. Start the PostgreSQL container in the background:
   ```bash
   docker compose up -d
   ```
3. Verify that the container is running and healthy:
   ```bash
   docker compose ps
   ```

Useful Docker commands (run inside `./api/`):
- Stop the database container:
  ```bash
  docker compose down
  ```
- Reset the database volume completely and re-run `db/init.sql` (erases all local data):
  ```bash
  npm run reset
  ```
  *(Equivalent to `docker compose down -v && docker compose up -d`.)*
- Apply the sharing migration to an already-initialized container (PowerShell):
  ```powershell
  Get-Content db/migrate_add_task_sharing.sql | docker exec -i softplan_db psql -U softplan_user -d softplan
  ```

#### Environment Variables (`./api/.env`)
| Variable | Default | Description |
|---|---|---|
| `DB_HOST` | `localhost` | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_NAME` | `softplan` | Database name |
| `DB_USER` | `softplan_user` | Database user |
| `DB_PASSWORD` | `softplan_password` | Database password |
| `JWT_SECRET` | — | Secret key used to sign JWT tokens |
| `JWT_EXPIRES_IN` | `24h` | JWT expiration duration |

#### Database Schema
- **`users`**: `id`, `username` (unique, case-insensitive), `email` (unique), `password_hash` (bcrypt), `created_at`
- **`tasks`**: `id`, `user_id` (creator FK -> `users.id`), `title` (max 100 chars), `description` (max 500 chars), `status` (`todo`, `in-progress`, `done`), `date`, `time`
- **`task_shares`**: `task_id` (FK -> `tasks.id`), `user_id` (FK -> `users.id`), `role` (`admin`, `editor`, `subscriber`), `created_at`

### Installation & Running the API
1. Install dependencies:
   ```bash
   cd api
   npm install
   ```
2. Make sure `./api/.env` exists (copied from `./api/.env.example`) and the Docker PostgreSQL container is running (`docker compose up -d`).
3. Start the API:
   - Production mode:
     ```bash
     npm start
     ```
   - Developer mode (auto-reload with `nodemon`):
     ```bash
     npm run dev
     ```

The API runs on `http://localhost:3000`.
Swagger UI documentation is available at `http://localhost:3000/api-docs/`.

### Features & Endpoints

#### Authentication (`/auth`)
Passwords are hashed with `bcryptjs` before being stored in PostgreSQL, and authentication uses JWT `Bearer` tokens (`Authorization: Bearer <token>`).
- `POST /auth/register`: creates a new account (`username`, `email`, `password`) and returns a JWT token
- `POST /auth/login`: authenticates with `email` and `password` and returns a JWT token
- `GET /auth/me`: returns the currently authenticated user's profile (protected)

#### User Search (`/users`)
- `GET /users/search?q=<query>`: searches other users by partial `username` or `email` match (case-insensitive, protected)

#### Tasks (`/tasks`) — Protected
All `/tasks` routes require a valid JWT token. Users see tasks they created as well as tasks shared with them.
- `GET /tasks`: returns all tasks accessible to the authenticated user (with their effective `role`)
- `GET /tasks/:id`: returns a single accessible task
- `POST /tasks`: creates a new task (the creator automatically has the `admin` role)
- `PATCH /tasks/:id`: updates `title`, `description`, `status`, `date`, and/or `time` (`admin` or `editor` only)
- `DELETE /tasks/:id`: deletes a task (`admin` only)

#### Task Sharing & Roles (`/tasks/:id/shares`) — Protected
- **`admin`**: assigned automatically to the task creator (and can be granted to collaborators). Can view, edit, delete the task, and manage permissions. (The original creator's permissions cannot be downgraded or removed.)
- **`editor`**: can view and edit task fields, but cannot delete the task or modify sharing permissions.
- **`subscriber`**: read-only access to the task and its collaborator list.

Endpoints:
- `GET /tasks/:id/shares`: lists the creator and all collaborators with their roles
- `POST /tasks/:id/shares`: shares a task with another user (by `userId`, `identifier`, `email`, or `username`) and assigns a `role` (`admin` only)
- `PATCH /tasks/:id/shares/:userId`: updates a collaborator's role (`admin` only)
- `DELETE /tasks/:id/shares/:userId`: revokes a collaborator's access (`admin` only)

### Testing
Tests are located in `./api/test/`:
```bash
cd api
npm run test
```
> **Note:** Existing unit tests in `./api/test/` were written for the original JSON-based API and have not yet been updated for PostgreSQL, authentication, and task sharing.

---

## Front-End

### Structure
The front-end uses React with TypeScript and Material UI, located in the `./app/` directory:

- `./src/api.ts` communicates with the back-end API
- `./src/App.tsx` renders the web application
- `./src/Task.ts` defines front-end task types
- `./src/components/TaskList.tsx` displays the list of tasks
- `./src/components/TaskForm.tsx` displays the form for creating a task
- `./src/components/TaskCard.tsx` displays individual task cards
- `./src/components/TextCard.tsx` displays text content on the About page
- `./src/components/WelcomeScreen.tsx` displays the welcome screen
- `./src/components/BottomNav.tsx` displays the bottom navigation bar
- `./src/pages/About.tsx` displays the About page
- `./src/pages/Calendar.tsx` displays the Calendar page
- `./src/pages/List.tsx` displays the List page
- `./public` contains static assets and logos

> **Note:** Front-end integration for user authentication and task sharing has not been implemented yet.

### Installation
```bash
cd app
npm install
```

### Developer Mode
```bash
cd app
npm run dev
```
The web application runs on `http://localhost:5173`.

> **Note:** Start the back-end server on `http://localhost:3000` before launching the front-end locally.

### Build
```bash
cd app
npm run build
```

### Testing
Unit and UI tests use Vitest with React Testing Library (`./app/src/test/` and `./app/src/App.test.tsx`):

- Run all tests once:
  ```bash
  cd app
  npm test
  ```
- Run tests in watch mode:
  ```bash
  cd app
  npm run test:watch
  ```
- Run tests with code coverage (generates console summary, `./app/coverage/index.html`, and `./app/coverage/lcov.info`):
  ```bash
  cd app
  npm run test:coverage
  ```
