import { QueryClient } from "@tanstack/react-query";

/** The one query client: every read and change goes through it, so pages share one cache. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});
