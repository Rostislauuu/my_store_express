import { CircleCheckIcon, CircleSlashIcon } from "lucide-react";

import type { TApiStaffProduct } from "@/api/products";
import { ProductImage } from "@/components/product-image";
import { TopBadge } from "@/components/top-badge";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DateTime } from "@/shared/date-time";
import { Money } from "@/shared/money";
import { PRODUCT_STATUS_LABEL, staffStockLabel } from "@/shared/products";

type TProductsTableProps = {
  products: TApiStaffProduct[];
};

// The Items table (ITEMS_DFA 1.3). At phone width the less important columns hide, and the
// table scrolls sideways inside its card (shadcn's Table wraps itself in overflow-x-auto).
export const ProductsTable = ({ products }: TProductsTableProps) => (
  <Table>
    <TableHeader>
      <TableRow>
        <TableHead className="w-14">
          <span className="sr-only">Picture</span>
        </TableHead>
        <TableHead>Name</TableHead>
        <TableHead className="text-right">Price</TableHead>
        <TableHead>Status</TableHead>
        <TableHead className="hidden sm:table-cell">Stock</TableHead>
        <TableHead className="hidden md:table-cell">Added</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {products.map((product) => {
        const isActive = product.status === "active";
        const StatusIcon = isActive ? CircleCheckIcon : CircleSlashIcon;

        return (
          <TableRow key={product.id}>
            <TableCell>
              <ProductImage src={product.image?.thumbUrl ?? null} alt="" className="size-10" />
            </TableCell>
            <TableCell className="max-w-64 whitespace-normal">
              <div className="font-medium">{product.name}</div>
              {product.isTop && <TopBadge className="my-0.5" />}
              {/* The stock column hides on phones, so the stock moves under the name. */}
              <div className="text-xs text-muted-foreground sm:hidden">{staffStockLabel(product)}</div>
              {product.imageCount > 1 && (
                <div className="hidden text-xs text-muted-foreground sm:block">{product.imageCount} pictures</div>
              )}
            </TableCell>
            <TableCell className="text-right">
              <Money cents={product.priceCents} />
            </TableCell>
            <TableCell>
              <Badge variant={isActive ? "secondary" : "outline"}>
                <StatusIcon data-icon="inline-start" aria-hidden />
                {PRODUCT_STATUS_LABEL[product.status]}
              </Badge>
            </TableCell>
            <TableCell className="hidden sm:table-cell">{staffStockLabel(product)}</TableCell>
            <TableCell className="hidden text-muted-foreground md:table-cell">
              <DateTime value={product.createdAt} dateOnly />
            </TableCell>
          </TableRow>
        );
      })}
    </TableBody>
  </Table>
);
