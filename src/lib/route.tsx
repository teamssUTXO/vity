import { createContext, useCallback, useContext, useState } from "react";
import type { ReactNode } from "react";
import type { Place } from "./notes";

export type Route =
  | { view: "today" }
  | { view: "calendar" }
  | { view: "alerts" }
  | { view: "review" }
  | { view: "mcp" }
  | { view: "settings"; tab?: "general" | "ai" }
  | { view: "trash" }
  | { view: "place"; place: Place }
  | { view: "page"; id: number; place: Place };

type Nav = {
  route: Route;
  go: (r: Route) => void;
  back: () => void;
  /** Space the user is "in", used as default target for new pages. */
  place: Place;
};

const RouteContext = createContext<Nav | null>(null);

export function RouteProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([{ view: "today" }]);
  const route = stack[stack.length - 1];

  const go = useCallback((r: Route) => {
    setStack((s) => {
      const top = s[s.length - 1];
      if (JSON.stringify(top) === JSON.stringify(r)) return s;
      return [...s.slice(-30), r];
    });
  }, []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);

  const place: Place = route.view === "place" || route.view === "page" ? route.place : "inbox";
  return <RouteContext.Provider value={{ route, go, back, place }}>{children}</RouteContext.Provider>;
}

export function useRoute(): Nav {
  const ctx = useContext(RouteContext);
  if (!ctx) throw new Error("useRoute must be used inside <RouteProvider>");
  return ctx;
}

export const samePlace = (a: Place, b: Place) => a === b;
