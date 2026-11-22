import { useCallback } from "react";
import { XIcon } from "lucide-react";
import { Controller } from "react-hook-form";

import { ImageDropzone } from "@/components/image-dropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError } from "@/components/ui/field";

import {
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  PRODUCT_IMAGE_TYPES,
} from "../../product-add-edit-form.schema";
import type { TProductSectionProps } from "../../product-add-edit-form.types";
import { useProductAddEditFormContext } from "../../use-product-add-edit-form";

const ACCEPT = Object.fromEntries(PRODUCT_IMAGE_TYPES.map((type) => [type, []]));

// A File has no id, so each one gets a number the first time it's seen, kept for as long as the File lives.
const fileKeys = new WeakMap<File, number>();
let nextFileKey = 0;
const fileKey = (file: File) => {
  let key = fileKeys.get(file);
  if (key === undefined) {
    key = nextFileKey++;
    fileKeys.set(file, key);
  }
  return key;
};

type TPicturePreviewProps = {
  file: File;
  isCover: boolean;
  isDisabled: boolean;
  onRemove: () => void;
};

const PicturePreview = ({ file, isCover, isDisabled, onRemove }: TPicturePreviewProps) => {
  /**
   * The local preview URL lives exactly as long as the <img> is attached: made when it attaches,
   * revoked when it detaches. Making it in render or useMemo and revoking it in an effect breaks
   * under StrictMode, which runs the cleanup once and re-attaches with the same, now revoked,
   * URL (net::ERR_FILE_NOT_FOUND). Here every attach makes its own URL.
   */
  const attachPreview = useCallback(
    (img: HTMLImageElement) => {
      const url = URL.createObjectURL(file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file]
  );

  return (
    <li className="relative">
      <img ref={attachPreview} alt={file.name} className="aspect-square w-full rounded-lg border object-cover" />
      {isCover && (
        <Badge variant="secondary" className="absolute bottom-1 left-1">
          Cover
        </Badge>
      )}
      <Button
        type="button"
        variant="secondary"
        size="icon-xs"
        className="absolute top-1 right-1"
        aria-label={`Remove ${file.name}`}
        disabled={isDisabled}
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </li>
  );
};

type TPicturePreviewsProps = {
  files: File[];
  isDisabled: boolean;
  onRemove: (index: number) => void;
};

const PicturePreviews = ({ files, isDisabled, onRemove }: TPicturePreviewsProps) => (
  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Chosen pictures">
    {files.map((file, index) => (
      <PicturePreview
        key={fileKey(file)}
        file={file}
        isCover={index === 0}
        isDisabled={isDisabled}
        onRemove={() => onRemove(index)}
      />
    ))}
  </ul>
);

export const ProductPictures = ({ isDisabled = false }: TProductSectionProps) => {
  const { control } = useProductAddEditFormContext();

  return (
    <Controller
      control={control}
      name="images"
      render={({ field, fieldState }) => {
        const files = field.value;
        const remaining = MAX_PRODUCT_IMAGES - files.length;
        const handleFiles = (added: File[]) => field.onChange([...files, ...added]);
        const handleRemove = (index: number) => field.onChange(files.filter((_, at) => at !== index));

        return (
          <Field data-invalid={fieldState.invalid}>
            {files.length > 0 && <PicturePreviews files={files} isDisabled={isDisabled} onRemove={handleRemove} />}
            {remaining > 0 && (
              <ImageDropzone
                id="images"
                onFiles={handleFiles}
                accept={ACCEPT}
                maxFiles={remaining}
                maxSizeBytes={MAX_PRODUCT_IMAGE_BYTES}
                disabled={isDisabled}
                invalid={fieldState.invalid}
                describedBy={fieldState.invalid ? "images-error" : "images-hint"}
              />
            )}
            {fieldState.invalid ? (
              <FieldError id="images-error" errors={[fieldState.error]} />
            ) : (
              <FieldDescription id="images-hint">
                Optional. JPEG, PNG or WebP, up to 5 MB each, {MAX_PRODUCT_IMAGES} at most. The first is the cover.
              </FieldDescription>
            )}
          </Field>
        );
      }}
    />
  );
};
