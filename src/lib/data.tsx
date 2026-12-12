import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * Tiny invalidation layer: any write bumps a revision number and every
 * `useData` query re-runs. Enough for a single-window local app.
 */
const DataContext = createContext<{ rev: number; bump: () => void }>({ rev: 0, bump: () => {} });

export function DataProvider({ children }: { children: ReactNode }) {
  const [rev, setRev] = useState(0);
  const bump = useCallback(() => setRev((r) => r + 1), []);
  return <DataContext.Provider value={{ rev, bump }}>{children}</DataContext.Provider>;
}

export const useBump = () => useContext(DataContext).bump;
/** Changes with every write, the app's or one from outside (`vity --mcp`). */
export const useRev = () => useContext(DataContext).rev;

export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: string | null } {
  const { rev } = useContext(DataContext);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    load()
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, ...deps]);
  return { data, error };
}
