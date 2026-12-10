"use client";

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidthClass = "sm:max-w-lg",
}: ModalProps) {
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent
        className={cn(
          "border border-border bg-card p-5 text-foreground shadow-sm ring-0",
          maxWidthClass,
        )}
      >
        <DialogHeader className="gap-1 border-b border-border pb-3 pr-7">
          <DialogTitle className="text-sm font-semibold text-foreground">{title}</DialogTitle>
          {subtitle ? (
            <DialogDescription className="text-xs text-muted-foreground">
              {subtitle}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="max-h-[75vh] overflow-y-auto pt-1">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
