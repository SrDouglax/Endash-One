import { useEffect, useId, useRef, type ReactNode } from "react";

export interface DialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly size?: "sm" | "lg";
  readonly role?: "dialog" | "alertdialog";
  readonly describedBy?: string;
  readonly hideTitle?: boolean;
}

export function Dialog({ open, title, onClose, children, size = "sm", role = "dialog", describedBy, hideTitle = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      closeRef.current();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, []);

  return (
    <dialog
      ref={ref}
      className={`ed-dialog ed-dialog--${size}`}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open ? (
        <div className="ed-dialog__surface">
          <h2 id={titleId} className={hideTitle ? "ed-visually-hidden" : "ed-dialog__title"}>
            {title}
          </h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
