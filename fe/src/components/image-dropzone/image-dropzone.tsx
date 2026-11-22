import { useDropzone, type Accept } from "react-dropzone"

import { cn } from "@/lib/utils"

type ImageDropzoneProps = {
  onFiles: (files: File[]) => void
  /** MIME types to accept. Any image by default; the server still checks the bytes. */
  accept?: Accept
  maxFiles?: number
  maxSizeBytes?: number
  disabled?: boolean
  /** id of the file input, for a label or a field's error. */
  id?: string
  invalid?: boolean
  describedBy?: string
}

const formatBytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`

// react-dropzone's own rejection messages name byte counts and MIME lists; these say what to do.
const rejectionMessage = (code: string, { maxFiles, maxSizeBytes }: { maxFiles: number; maxSizeBytes?: number }) => {
  switch (code) {
    case "file-too-large":
      return maxSizeBytes ? `larger than ${formatBytes(maxSizeBytes)}` : "too large"
    case "file-invalid-type":
      return "not a picture this form takes"
    case "too-many-files":
      return `only ${maxFiles} more can be added`
    default:
      return "can't be added"
  }
}

export function ImageDropzone({
  onFiles,
  accept = { "image/*": [] },
  maxFiles = 1,
  maxSizeBytes,
  disabled = false,
  id,
  invalid = false,
  describedBy,
}: ImageDropzoneProps) {
  const { getRootProps, getInputProps, isDragActive, fileRejections } =
    useDropzone({
      accept,
      // react-dropzone treats 0 as "no limit", so the caller hides the zone when nothing more fits.
      maxFiles,
      multiple: maxFiles > 1,
      maxSize: maxSizeBytes,
      disabled,
      onDropAccepted: onFiles,
    })

  return (
    <div className="flex flex-col gap-2">
      <div
        {...getRootProps({
          className: cn(
            "cursor-pointer rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            isDragActive && "border-primary bg-muted",
            invalid && "border-destructive",
            disabled && "cursor-not-allowed opacity-50"
          ),
        })}
      >
        <input {...getInputProps({ id, "aria-invalid": invalid || undefined, "aria-describedby": describedBy })} />
        {isDragActive
          ? "Drop to add"
          : `Drag ${maxFiles === 1 ? "a picture" : "pictures"} here, or click to choose`}
      </div>
      {fileRejections.length > 0 && (
        <ul role="alert" className="text-sm text-destructive">
          {fileRejections.map(({ file, errors }) => (
            <li key={`${file.name}-${file.lastModified}`}>
              {file.name}: {errors.map((error) => rejectionMessage(error.code, { maxFiles, maxSizeBytes })).join(", ")}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
