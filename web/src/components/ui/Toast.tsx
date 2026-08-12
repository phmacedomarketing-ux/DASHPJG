import { useEffect } from 'react'

export type ToastType = 'success' | 'error'

export interface ToastState {
  message: string
  type: ToastType
}

const TYPE_CLASSES: Record<ToastType, string> = {
  success: 'bg-success-500 text-white',
  error: 'bg-danger-500 text-white',
}

export function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(onClose, 3000)
    return () => clearTimeout(timer)
  }, [toast, onClose])

  if (!toast) return null

  return (
    <div
      role="status"
      className={`fixed right-4 top-4 z-50 rounded-md px-4 py-2.5 text-sm font-medium shadow-lg ${TYPE_CLASSES[toast.type]}`}
    >
      {toast.message}
    </div>
  )
}
