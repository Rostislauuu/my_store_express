import { useState, type ComponentProps, type ReactNode } from "react"
import { EyeClosedIcon, EyeIcon } from "lucide-react"
import {
  useController,
  type Control,
  type FieldPath,
  type FieldValues,
} from "react-hook-form"

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

type FormInputProps<T extends FieldValues> = Omit<
  ComponentProps<typeof Input>,
  "name" | "value" | "defaultValue" | "onChange" | "onBlur"
> & {
  control: Control<T>
  name: FieldPath<T>
  label: string
  description?: ReactNode
}

export function FormInput<T extends FieldValues>({
  control,
  name,
  label,
  description,
  id = name,
  type,
  className,
  ...inputProps
}: FormInputProps<T>) {
  const { field, fieldState } = useController({ control, name })
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const isPassword = type === "password"
  const errorId = `${id}-error`
  const descriptionId = `${id}-description`
  const describedBy = [
    description ? descriptionId : null,
    fieldState.invalid ? errorId : null,
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <Field data-invalid={fieldState.invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <Input
          {...inputProps}
          {...field}
          id={id}
          type={isPassword && isPasswordVisible ? "text" : type}
          className={isPassword ? `pr-10 ${className ?? ""}` : className}
          value={field.value ?? ""}
          aria-invalid={fieldState.invalid}
          aria-describedby={describedBy || undefined}
        />
        {isPassword && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
            aria-label={isPasswordVisible ? "Hide password" : "Show password"}
            aria-pressed={isPasswordVisible}
            aria-controls={id}
            onClick={() => setIsPasswordVisible((isVisible) => !isVisible)}
          >
            {isPasswordVisible ? <EyeClosedIcon /> : <EyeIcon />}
          </Button>
        )}
      </div>
      {description && (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      )}
      {fieldState.invalid && (
        <FieldError id={errorId} errors={[fieldState.error]} />
      )}
    </Field>
  )
}
