import type { ComponentProps } from "react"
import {
  useController,
  type Control,
  type FieldPath,
  type FieldValues,
} from "react-hook-form"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

type FormInputProps<T extends FieldValues> = Omit<
  ComponentProps<typeof Input>,
  "name" | "value" | "defaultValue" | "onChange" | "onBlur"
> & {
  control: Control<T>
  name: FieldPath<T>
  label: string
}

export function FormInput<T extends FieldValues>({
  control,
  name,
  label,
  id = name,
  ...inputProps
}: FormInputProps<T>) {
  const { field, fieldState } = useController({ control, name })
  const errorId = `${id}-error`

  return (
    <Field data-invalid={fieldState.invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        {...inputProps}
        {...field}
        id={id}
        value={field.value ?? ""}
        aria-invalid={fieldState.invalid}
        aria-describedby={fieldState.invalid ? errorId : undefined}
      />
      {fieldState.invalid && (
        <FieldError id={errorId} errors={[fieldState.error]} />
      )}
    </Field>
  )
}
