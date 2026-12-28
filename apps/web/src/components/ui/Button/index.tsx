// Adapted from Flowtory's shadcn/ui button. Keep Workhub's existing Tailwind variants.
import { Slot } from "@radix-ui/react-slot";
import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const buttonVariants = cva(
  "focus-visible:ring-2 disabled:pointer-events-none",
  {
    variants: { variant: { default: "primary", outline: "btn", ghost: "p-2" } },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  variant,
  className,
  asChild = false,
  onClick,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      className={twMerge(clsx(buttonVariants({ variant }), className))}
      {...props}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        onClick?.(event);
      }}
    />
  );
}
