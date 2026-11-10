import type { ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

type QueryStateProps<T> = {
  /** Matches the shape of a TanStack Query result. */
  query: {
    data: T | undefined
    isError: boolean
    refetch?: () => unknown
  }
  isEmpty?: (data: T) => boolean
  emptyMessage?: ReactNode
  errorMessage?: ReactNode
  loading?: ReactNode
  children: (data: T) => ReactNode
}

export function QueryState<T>({
  query,
  isEmpty,
  emptyMessage = "Nothing here yet.",
  errorMessage = "Something went wrong while loading this.",
  loading,
  children,
}: QueryStateProps<T>) {
  if (query.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col items-start gap-2">
          {errorMessage}
          {query.refetch && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => query.refetch?.()}
            >
              Try again
            </Button>
          )}
        </AlertDescription>
      </Alert>
    )
  }

  if (query.data === undefined) {
    return (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">Loading</span>
        {loading ?? (
          <>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </>
        )}
      </div>
    )
  }

  if (isEmpty?.(query.data)) {
    return <p className="text-muted-foreground">{emptyMessage}</p>
  }

  return <>{children(query.data)}</>
}
