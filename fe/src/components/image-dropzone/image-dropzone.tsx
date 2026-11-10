import { useDropzone } from "react-dropzone"

import { cn } from "@/lib/utils"

type ImageDropzoneProps = {
  onFiles: (files: File[]) => void
  maxFiles?: number
  maxSizeBytes?: number
  disabled?: boolean
}

export function ImageDropzone({
  onFiles,
  maxFiles = 1,
  maxSizeBytes,
  disabled = false,
}: ImageDropzoneProps) {
  const { getRootProps, getInputProps, isDragActive, fileRejections } =
    useDropzone({
      accept: { "image/*": [] },
      maxFiles,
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
            disabled && "cursor-not-allowed opacity-50"
          ),
        })}
      >
        <input {...getInputProps()} />
        {isDragActive
          ? "Drop to add"
          : `Drag ${maxFiles === 1 ? "an image" : "images"} here, or click to choose`}
      </div>
      {fileRejections.length > 0 && (
        <ul role="alert" className="text-sm text-destructive">
          {fileRejections.map(({ file, errors }) => (
            <li key={file.name}>
              {file.name}: {errors.map((error) => error.message).join(", ")}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
