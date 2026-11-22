import { useState } from "react";

import type { TApiProductImage } from "@/api/products";
import { ProductImage } from "@/components/product-image";
import { cn } from "@/lib/utils";

type TProductGalleryProps = {
  images: TApiProductImage[];
  name: string;
  isMuted?: boolean;
};

// The product page's pictures: the chosen one at full size (1600 px), whole rather than
// cropped, and a row of thumbnails to choose another. The first picture is the cover.
export const ProductGallery = ({ images, name, isMuted = false }: TProductGalleryProps) => {
  const [selected, setSelected] = useState(0);
  const current = images[selected] ?? images[0];

  if (!current) {
    return <ProductImage src={null} alt={name} className={cn("w-full rounded-xl", isMuted && "opacity-60")} />;
  }

  const count = images.length;

  return (
    <div className="flex flex-col gap-3">
      <img
        key={current.url}
        src={current.url}
        alt={count > 1 ? `${name}, picture ${selected + 1} of ${count}` : name}
        width={current.width}
        height={current.height}
        fetchPriority="high"
        className={cn("aspect-square w-full rounded-xl border bg-muted object-contain", isMuted && "opacity-60")}
      />
      {count > 1 && (
        <ul aria-label="Pictures" className="grid grid-cols-5 gap-2">
          {images.map((image, index) => {
            const isSelected = index === selected;
            return (
              <li key={image.url}>
                {/* The chosen one is framed and full strength; the rest are faded with no frame. */}
                <button
                  type="button"
                  aria-label={`Show picture ${index + 1} of ${count}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelected(index)}
                  className={cn(
                    "block w-full overflow-hidden rounded-lg border-2 transition outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    isSelected ? "border-primary-foreground" : "border-transparent opacity-70 hover:opacity-100",
                  )}
                >
                  <img src={image.thumbUrl} alt="" loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
