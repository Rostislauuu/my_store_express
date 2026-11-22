import { ImageOffIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { productCopy } from "@/shared/products";

type TProductImageProps = {
  /** A picture URL from the API (thumbUrl for lists and cards), or null for none. */
  src: string | null;
  alt: string;
  className?: string;
};

// A square product picture, or a muted box with "No picture" for screen readers.
// Square and object-cover, so a grid of mixed photos stays aligned and doesn't shift as they load.
export const ProductImage = ({ src, alt, className }: TProductImageProps) => {
  if (!src) {
    return (
      <div
        className={cn(
          "flex aspect-square items-center justify-center rounded-lg bg-secondary text-secondary-foreground",
          className,
        )}
      >
        <ImageOffIcon className="size-1/4 max-h-10 max-w-10" aria-hidden />
        <span className="sr-only">{productCopy.noPicture}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn("aspect-square rounded-lg bg-muted object-cover", className)}
    />
  );
};
