import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export type LoadState<T> = { loading: boolean; data?: T; error?: string };

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Runs `load` when the deps change. While it runs, `loading` is true (the page shows aria-busy).
export function useLoad<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
): [LoadState<T>, Dispatch<SetStateAction<LoadState<T>>>] {
  const [state, setState] = useState<LoadState<T>>({ loading: true });

  useEffect(() => {
    let active = true;
    setState({ loading: true });
    load().then(
      (data) => {
        if (active) setState({ loading: false, data });
      },
      (err: unknown) => {
        if (active) setState({ loading: false, error: messageOf(err) });
      },
    );
    return () => {
      active = false;
    };
    // The caller decides when to reload by passing deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return [state, setState];
}
