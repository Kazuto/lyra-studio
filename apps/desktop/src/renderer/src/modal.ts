/**
 * Whether a dialog is open (shadcn Dialog or AlertDialog, rendered by reka-ui). Shortcuts stand back
 * while one is, as they did for a native <dialog open>. A popover is a dialog too, but not a modal one:
 * Space still plays while it is open.
 */
export function modalOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"][data-state="open"]:not([data-slot="popover-content"]), [role="alertdialog"][data-state="open"]',
    ) !== null
  );
}
