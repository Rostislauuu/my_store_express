import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { getApiError, getApiErrorMessage } from "@/api/apply-server-errors";
import { authKeys, resendVerification } from "@/api/auth";

// Shared by the verify-email banner and the profile card.
export const useResendVerification = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: resendVerification,
    onSuccess: (message) => toast.success(message),
    onError: (error) => {
      // Verified in another tab since this page loaded: refresh, and the prompt goes away.
      if (getApiError(error)?.code === "EMAIL_ALREADY_VERIFIED") {
        queryClient.invalidateQueries({ queryKey: authKeys.me });
      }
      toast.error(getApiErrorMessage(error));
    },
  });
};
