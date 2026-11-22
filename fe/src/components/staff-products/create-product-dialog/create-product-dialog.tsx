import { useCallback, useRef, useState } from "react";
import { PlusIcon } from "lucide-react";

import type { TApiCreatedProduct } from "@/api/products";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProductAddEditForm, type TProductFormStatus } from "@/components/staff-products/product-add-edit-form";
import { productCopy } from "@/shared/products";

type TCreateProductDialogProps = {
  onCreated: (product: TApiCreatedProduct) => void;
};

// "Create item" and its modal (ITEMS_DFA 1.4). It can't be closed while saving, and closing
// it with changes asks first. Each opening starts a fresh form.
export const CreateProductDialog = ({ onCreated }: TCreateProductDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  // Read when a close is requested; kept in a ref so typing doesn't re-render the dialog.
  const formStatus = useRef<TProductFormStatus>({ isDirty: false, isSubmitting: false });

  const handleStatusChange = useCallback((status: TProductFormStatus) => {
    formStatus.current = status;
  }, []);

  const requestClose = () => {
    if (formStatus.current.isSubmitting) return;
    if (formStatus.current.isDirty) setIsConfirmingDiscard(true);
    else setIsOpen(false);
  };

  const handleOpenChange = (open: boolean) => {
    if (open) {
      formStatus.current = { isDirty: false, isSubmitting: false };
      setIsOpen(true);
    } else {
      requestClose();
    }
  };

  const handleCreated = (product: TApiCreatedProduct) => {
    formStatus.current = { isDirty: false, isSubmitting: false };
    setIsOpen(false);
    onCreated(product);
  };

  const handleDiscard = () => {
    setIsConfirmingDiscard(false);
    setIsOpen(false);
  };

  return (
    <>
      <Button type="button" onClick={() => handleOpenChange(true)} data-testid="create-product-button">
        <PlusIcon data-icon="inline-start" aria-hidden />
        {productCopy.createItem}
      </Button>

      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{productCopy.createItem}</DialogTitle>
            <DialogDescription>It goes on sale as soon as you create it.</DialogDescription>
          </DialogHeader>
          {isOpen && (
            <ProductAddEditForm
              onSuccess={handleCreated}
              onCancel={requestClose}
              onStatusChange={handleStatusChange}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={isConfirmingDiscard} onOpenChange={setIsConfirmingDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this item?</AlertDialogTitle>
            <AlertDialogDescription>What you've entered and the pictures you chose will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDiscard}>
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
