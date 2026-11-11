import { Skeleton } from "@/components/ui/skeleton";

// Shown while the first route loaders run, e.g. the session check on /account.
export const PageSkeleton = () => (
  <div role="status" className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-12">
    <span className="sr-only">Loading</span>
    <Skeleton className="h-8 w-48" />
    <Skeleton className="h-5 w-72" />
    <Skeleton className="h-40 w-full" />
  </div>
);
