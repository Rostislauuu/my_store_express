# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`my_store` is a small e-commerce store whose core feature is a shopping cart with stock awareness. It's an npm-workspaces monorepo with `fe` (React + TypeScript) and `be` (Express 5 API, plain JavaScript, CommonJS).

Requirements, the roadmap and the progress tracker are in `.docs/IMPLEMENTATION_GUIDE.md`. Read the relevant section before building a feature, and keep it updated when a decision changes.

The front end runs on port 3000 and the API on port 8000. Postgres (5432) and Redis (6379) run in Docker.

## Commands

Requires Node 22.12 or newer. If `node -v` is older, prefix commands with `PATH="/usr/local/bin:$PATH"`, where Node 22 is installed on this machine.

Run from the repo root:

```bash
npm run dev       # be and fe together on the host (concurrently)
npm run dev:fe    # front end only, http://localhost:3000 (strict port, fails if taken)
npm run dev:be    # be only, http://localhost:8000, restarts on change, loads the root .env
npm run build     # fe: type-checks with tsc -b, then builds
npm run lint      # oxlint in every workspace
docker compose up -d   # postgres, redis and be (dev target, src bind-mounted)
```

- Day-to-day: `docker compose up -d`, then `npm run dev:fe`. The compose `be` service takes port 8000, so stop it (`docker compose stop be`) before running `dev:be` on the host.
- There's one lockfile, at the root. Add packages with `npm install -w fe <package>` or `-w be`, never from inside a workspace folder.
- Env: copy `.env.example` to `.env` at the root. Compose and `dev:be` both read it; nothing reads `process.env` outside `be/src/config/env.js`.
- `be/Dockerfile` builds from the repo root (`docker build -f be/Dockerfile .`) because the lockfile is there. Targets: `dev` and `prod`.
- No test runner is set up yet. The guide plans Vitest, React Testing Library and MSW for components, and Playwright for one end-to-end race.
- Two lint warnings in `components/ui/badge` and `components/ui/button` come from generated shadcn code and are expected.

## Front-end architecture

`main.tsx` renders `App`, which wraps `RouterProvider` in `Providers` (React Query). Under `fe/src/`:

- `app/` — top-level wiring only: providers, route table, layout shell
- `api/` — `apiClient` (Axios) and API calls
- `components/ui/` — shadcn elements
- `components/` — reusable composed components
- `shared/` — helpers such as `Money` and `QueryState`
- `features/<auth|catalog|cart|checkout|staff>/` — pages and feature code

Imports run one way: `app` → `features` → `components` and `shared`. Nothing imports `app`.

### Component folders

Every component gets its own kebab-case folder containing `<name>.tsx` and an `index.ts` with `export * from "./<name>"`, so imports stay short (`@/components/ui/button`).

`npx shadcn@latest add <name>` (run from `fe/`) writes flat files instead. After adding, move each new file into its folder with an `index.ts`, and delete any flat duplicates it re-creates for dependencies, because a flat `button.tsx` takes priority over the `button/` folder on import. Use `--overwrite` if it stops at a prompt, then check that the duplicates can be removed.

### UI rules

- Use the shadcn default theme and Tailwind utilities only. The only CSS file is the generated `src/index.css`, and `components/ui/` code stays as generated.
- Every data view handles loading, empty and error states through `QueryState`.
- Status is never shown by colour alone, and pages must work at phone width.

### Data and API

- The front end calls the API cross-origin on purpose. Don't add a Vite proxy, because real CORS is part of what's being practised.
- The session JWT lives in an `httpOnly` cookie, never `localStorage`. `apiClient` sends credentials, and its base URL comes from `VITE_API_URL`.
- Prices are integer cents, displayed through `Money`. Times arrive in UTC and display in the browser's timezone.
- Cart and availability queries use `staleTime: 0`, and the catalog uses about 60 seconds. Cart mutations are never optimistic: refetch after success, because only the server decides the resulting state.
- Countdowns use the server's `expiresAt` and `serverNow`, never the browser clock's absolute time.

### TypeScript (fe)

`erasableSyntaxOnly` and `verbatimModuleSyntax` are on, so don't use `enum`, and use `import type` for types.

## Back-end architecture

Under `be/`, `src/app.js` exports `createApp()` and never listens, so tests can use Supertest. Only `src/server.js` calls `listen`, and it closes cleanly on SIGTERM. Planned layout (guide section 4): `config/`, `middleware/`, `models/`, `lib/`, `jobs/`, and `modules/<name>/` with route → controller → service.

- CORS uses an explicit origin allowlist from `CORS_ORIGINS` with `credentials: true`, because the session cookie is sent cross-origin.
- Error responses use one shape: `{ "error": { "code", "message", ... } }`.
- Sequelize uses migrations only, never `sync()`. Under CommonJS, pin `chai@4` and `chai-http@4` (5+ are ESM-only).

## Skills

Project skills are in `.claude/skills/`:

- `form-create-refactor` — use for every form. It defines the file layout, data loading, and server-error handling.
- `vercel-react-best-practices` — written for React and Next.js. This is a Vite single-page app, so skip the `server-` rules and other Next.js-specific advice, and read its SWR guidance as React Query.
