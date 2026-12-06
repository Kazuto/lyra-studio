/**
 * Whether a dialog is open (shadcn Dialog or AlertDialog, rendered by reka-ui). Shortcuts stand back
 * while one is, as they did for a native <dialog open>.
 */
export function modalOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null;
}
