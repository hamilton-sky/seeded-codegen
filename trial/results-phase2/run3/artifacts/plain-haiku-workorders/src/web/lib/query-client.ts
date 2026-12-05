import { QueryClient } from '@tanstack/react-query';

// One client for the whole app, so pages share a cache and a change can refetch what it made stale.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});
