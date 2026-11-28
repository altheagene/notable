import { useEffect, useId, useRef } from "react";

/**
 * In-page confirmation, used instead of window.confirm. Built on <dialog>, so the
 * browser handles focus trapping, Escape and the backdrop. The safe choice
 * (cancel) gets focus first.
 */
export function ConfirmDialog({
    open, title, body, confirmLabel, cancelLabel = "Cancel", icon = "bi-exclamation-lg", danger = false, onConfirm, onCancel
}: {
    open: boolean,
    title: string,
    body: string,
    confirmLabel: string,
    cancelLabel?: string,
    icon?: string,
    /** Red confirm button, for actions like logging out or deleting. */
    danger?: boolean,
    onConfirm: () => void,
    onCancel: () => void,
}){
    const ref = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    const bodyId = useId()

    useEffect(() => {
        const dialog = ref.current
        if (!dialog) return
        if (open && !dialog.open) dialog.showModal()
        if (!open && dialog.open) dialog.close()
    }, [open])

    return (
        <dialog
            ref={ref}
            className={`confirm-dialog${danger ? " confirm-dialog-danger" : ""}`}
            role="alertdialog"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            onCancel={(e) => { e.preventDefault(); onCancel() }}
            // A click on the backdrop lands on the <dialog> itself.
            onClick={(e) => { if (e.target === ref.current) onCancel() }}
        >
            {open && <>
                <div className="confirm-icon" aria-hidden="true"><i className={`bi ${icon}`}></i></div>
                <h2 id={titleId}>{title}</h2>
                <p id={bodyId}>{body}</p>
                <div className="confirm-actions">
                    <button type="button" className="confirm-secondary" onClick={onCancel} autoFocus>{cancelLabel}</button>
                    <button type="button" className="confirm-primary" onClick={onConfirm}>{confirmLabel}</button>
                </div>
            </>}
        </dialog>
    )
}

/** A message pinned to the bottom of the screen, used instead of window.alert. */
export function Toast({message, actionLabel, onAction, onClose}: {
    message: string,
    actionLabel?: string,
    onAction?: () => void,
    onClose: () => void,
}){
    return (
        <div className="app-toast" role="alert">
            <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
            <span>{message}</span>
            {actionLabel && onAction &&
                <button type="button" className="app-toast-action" onClick={onAction}>{actionLabel}</button>}
            <button type="button" className="app-toast-close" onClick={onClose} aria-label="Dismiss message">
                <i className="bi bi-x-lg" aria-hidden="true"></i>
            </button>
        </div>
    )
}
