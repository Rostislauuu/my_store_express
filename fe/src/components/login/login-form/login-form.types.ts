import type { TApiUser } from "@/api/auth";

export type TLoginFormProps = {
  onSuccess: (user: TApiUser) => void;
};
