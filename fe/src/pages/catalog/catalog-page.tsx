import { useHealth } from "@/api/health"
import { QueryState } from "@/shared/query-state"

export function CatalogPage() {
  const health = useHealth()

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-start justify-center gap-4 p-4">
      <h1 className="text-3xl font-semibold">My Store</h1>
      <p className="text-muted-foreground">Front-end scaffold is running.</p>
      <QueryState
        query={health}
        errorMessage="API unreachable. Start it with npm run dev:be or docker compose up."
      >
        {(data) => (
          <p>
            API status: <strong>{data.status}</strong>, up{" "}
            {data.uptimeSeconds}s
          </p>
        )}
      </QueryState>
    </main>
  )
}
