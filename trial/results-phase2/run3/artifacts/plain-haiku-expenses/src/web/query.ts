import { QueryClient } from '@tanstack/react-query';

/** The one QueryClient every page shares. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});
