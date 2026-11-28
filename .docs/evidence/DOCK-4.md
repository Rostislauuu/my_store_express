# DOCK-4: run the Docker project

**Card item:** go to the project's root directory, find `docker-compose.yml` or the run instructions, and start the containers (usually `docker compose up`).

**Project used:** `my_store` itself, not a cloned third-party project (see DOCK-3). Run on 2026-11-22 from the repo root.

## Environment

```text
$ docker version --format 'client {{.Client.Version}} / server {{.Server.Version}}'
client 20.10.21 / server 20.10.21
$ docker compose version
Docker Compose version v2.13.0
```

## What the compose file defines

`docker-compose.yml` at the repo root:

| Service | Image | Port | Healthcheck | Notes |
|---|---|---|---|---|
| `postgres` | `postgres:17-alpine` | 5432 | `pg_isready` | Named volume `postgres-data` |
| `redis` | `redis:7-alpine` | 6379 | `redis-cli ping` | |
| `be` | built from `be/Dockerfile`, target `dev` | 8000 | `wget /health` | `api` profile only. Waits for both services to be healthy (`depends_on: condition: service_healthy`). `be/src` and `be/db` are bind-mounted; product pictures go to the `uploads` volume |

`be/Dockerfile` has three stages: `base` (manifests), `dev` (all dependencies, `node --watch`) and `prod` (`--omit=dev`, runs as the `node` user). The build context is the repo root, because the only lockfile is there.

## Run

```text
$ docker compose --profile api up -d
 Container my_store-postgres-1  Started
 Container my_store-redis-1  Started
 Container my_store-postgres-1  Healthy
 Container my_store-redis-1  Healthy
 Container my_store-be-1  Started
```

**First attempt failed.** The `be` container started, then crashed with `MODULE_NOT_FOUND` for `swagger-ui-express`, required by `docs.routes.js`. Its image had been built before `swagger-ui-express`, `swagger-jsdoc`, `multer` and `sharp` were added to `be/package.json`. The source is bind-mounted, so the container saw the new code but not the new `node_modules`. `docker compose up` doesn't rebuild an existing image on its own.

**Fix:** rebuild, then start again.

```text
$ docker compose --profile api up -d --build
 Container my_store-be-1  Recreated
 Container my_store-be-1  Started

$ docker compose --profile api ps
NAME                  SERVICE    STATUS              PORTS
my_store-be-1         be         running (healthy)   0.0.0.0:8000->8000/tcp
my_store-postgres-1   postgres   running (healthy)   0.0.0.0:5432->5432/tcp
my_store-redis-1      redis      running (healthy)   0.0.0.0:6379->6379/tcp
```

**Lesson:** after changing `be/package.json`, run `docker compose build be` or pass `--build` (CLAUDE.md, Commands).
