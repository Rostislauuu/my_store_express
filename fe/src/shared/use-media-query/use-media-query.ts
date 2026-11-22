import { useCallback, useSyncExternalStore } from "react";

// Whether a CSS media query matches, kept current as the window resizes, e.g. "(min-width: 48rem)".
export const useMediaQuery = (query: string) => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );

  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
};
