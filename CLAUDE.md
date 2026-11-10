# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`my_store` is a small e-commerce store whose core feature is a shopping cart with stock awareness. It's an npm-workspaces monorepo with `fe` (React) and `api` (Express, not created yet).

Requirements, the roadmap and the progress tracker are in `.docs/IMPLEMENTATION_GUIDE.md`. Read the relevant section before building a feature, and keep it updated when a decision changes.

The front end runs on port 3000 and the API will run on port 8000.

## Commands

Requires Node 22.12 or newer. If `node -v` is older, prefix commands with `PATH="/usr/local/bin:$PATH"`, where Node 22 is installed on this machine.

Run from the repo root:

```bash
npm run dev      # front end on http://localhost:3000 (strict port, fails if taken)
npm run build    # type-checks with tsc -b, then builds
npm run lint     # oxlint
```

- There's one lockfile, at the root. Add packages with `npm install -w fe <package>`, never from inside `fe/`.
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

### TypeScript

`erasableSyntaxOnly` and `verbatimModuleSyntax` are on, so don't use `enum`, and use `import type` for types.

## Skills

Project skills are in `.claude/skills/`:

- `form-create-refactor` — use for every form. It defines the file layout, data loading, and server-error handling.
- `vercel-react-best-practices` — written for React and Next.js. This is a Vite single-page app, so skip the `server-` rules and other Next.js-specific advice, and read its SWR guidance as React Query.
