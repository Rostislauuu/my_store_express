import { useEffect, useRef, useState } from "react";

export type TTokenStatus = "pending" | "success" | "error";

// Submits a one-time token once on mount. The ref stops StrictMode's double
// mount from sending (and consuming) the token twice.
export const useTokenSubmit = (token: string | null, submit: (token: string) => Promise<unknown>) => {
  const [status, setStatus] = useState<TTokenStatus>(token ? "pending" : "error");
  const isSubmittedRef = useRef(false);
  // The latest submit, without making it an effect dependency.
  const submitRef = useRef(submit);

  useEffect(() => {
    submitRef.current = submit;
  });

  useEffect(() => {
    if (!token || isSubmittedRef.current) return;
    isSubmittedRef.current = true;
    // No cleanup on purpose: StrictMode's re-run must not cancel the only submit.
    submitRef.current(token).then(
      () => setStatus("success"),
      () => setStatus("error"),
    );
  }, [token]);

  return status;
};
