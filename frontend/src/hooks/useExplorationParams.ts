import { useSearchParams } from "react-router";

type Changes = Record<string, string | readonly string[] | null>;

export function useExplorationParams() {
  const [params, setParams] = useSearchParams();

  // Update dependent filters in one history entry, preserving unrelated keys.
  function updateParams(changes: Changes, { replace = false } = {}) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) {
        next.delete(key);
      } else if (typeof value === "string") {
        next.set(key, value);
      } else {
        next.delete(key);
        for (const item of value) next.append(key, item);
      }
    }

    if (next.toString() !== params.toString()) setParams(next, { replace });
  }

  return { params, updateParams };
}
