import type { TApiUser } from "@/api/auth";

export type TRegisterFormProps = {
  onSuccess: (user: TApiUser) => void;
};
