import { useEffect, useRef, useState } from "react";

export type TTokenStatus = "pending" | "success" | "error";

// Submits a one-time token once on mount. The ref stops StrictMode's double
// mount from sending (and consuming) the token twice.
export const useTokenSubmit = (token: string | null) => {
  const [status, setStatus] = useState<TTokenStatus>(token ? "pending" : "error");
  const isSubmittedRef = useRef(false);

  useEffect(() => {
    if (!token || isSubmittedRef.current) return;
    isSubmittedRef.current = true;
    // UI only for now: stands in for the POST so the pending state is visible.
    // No cleanup on purpose: StrictMode's re-run must not cancel the only submit.
    window.setTimeout(() => setStatus("success"), 900);
  }, [token]);

  return status;
};
