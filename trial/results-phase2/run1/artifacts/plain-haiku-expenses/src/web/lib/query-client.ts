import { QueryClient } from "@tanstack/react-query";

// One client for the whole UI. Errors are shown on the page, so no silent retries.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
