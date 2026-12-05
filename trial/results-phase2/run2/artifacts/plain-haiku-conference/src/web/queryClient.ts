import { QueryClient } from "@tanstack/react-query";

// Every read and change goes through this one client, so pages share the cache.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

// A change can make other resources stale (a speaker's session count, a room's
// sessions), so every change refreshes all three.
export function invalidateAll(): void {
  for (const key of ["speakers", "rooms", "sessions"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}
