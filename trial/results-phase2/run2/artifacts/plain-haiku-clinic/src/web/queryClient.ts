import { QueryClient } from "@tanstack/react-query";

// One client for the whole UI, so pages share a cache and a change refetches what it made stale.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
