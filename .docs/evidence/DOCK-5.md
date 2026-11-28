# DOCK-5: access the project and confirm it works

**Card item:** once the containers are running, access the project in a browser or through its endpoints, and confirm that the service works as expected.

Checked on 2026-11-22 against the stack started in DOCK-4. All three containers were running and healthy.

| Check | Command | Result |
|---|---|---|
| API health, including the database | `curl -i http://localhost:8000/health` | `200 OK`, `{"status":"ok","database":"up","uptimeSeconds":11,…}` |
| API docs (Swagger UI) | `curl -o /dev/null -w '%{http_code}' http://localhost:8000/api/docs/` | `200` |
| A real endpoint reading Postgres | `curl 'http://localhost:8000/api/v1/products?pageSize=2'` | `200` with two products, including picture URLs served from the `uploads` volume |
| Postgres directly, inside its container | `docker compose exec postgres psql -U my_store -d my_store -tAc "select count(*) from products"` | `32` |
| Redis directly, inside its container | `docker compose exec redis redis-cli ping` | `PONG` |

The API in the `be` container reaches Postgres by its service name (`DB_HOST: postgres`) on the compose network. The host reaches every service through the published ports. The data comes from the `postgres-data` volume, so it survived the containers being recreated.

To see it in a browser, open `http://localhost:8000/api/docs` (Swagger UI) or `http://localhost:8000/health`.
