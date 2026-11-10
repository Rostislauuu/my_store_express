import { useState } from "react"
import { MinusIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

type QuantityStepperProps = {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  disabled?: boolean
  label?: string
}

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = Number.POSITIVE_INFINITY,
  disabled = false,
  label = "Quantity",
}: QuantityStepperProps) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = (next: number) => {
    const clamped = Math.min(Math.max(next, min), max)
    if (clamped !== value) onChange(clamped)
  }

  const commitDraft = () => {
    if (draft === null) return
    const parsed = Number.parseInt(draft, 10)
    if (!Number.isNaN(parsed)) commit(parsed)
    setDraft(null)
  }

  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Decrease ${label.toLowerCase()}`}
        disabled={disabled || value <= min}
        onClick={() => commit(value - 1)}
      >
        <MinusIcon />
      </Button>
      <Input
        inputMode="numeric"
        aria-label={label}
        className="w-14 text-center"
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            commitDraft()
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Increase ${label.toLowerCase()}`}
        disabled={disabled || value >= max}
        onClick={() => commit(value + 1)}
      >
        <PlusIcon />
      </Button>
    </div>
  )
}
