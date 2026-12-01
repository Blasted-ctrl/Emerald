import { create } from 'zustand';

export type ConfirmOptions = {
  title: string;
  message?: string;
  /** Extra lines, e.g. what will be deleted and what will be kept. */
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type PendingConfirm = ConfirmOptions & { resolve: (ok: boolean) => void };

export type Toast = {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'danger';
};

type OverlayState = {
  confirmRequest: PendingConfirm | null;
  toast: Toast | null;
  resolveConfirm: (ok: boolean) => void;
  dismissToast: (id: number) => void;
};

let toastSeq = 0;

export const useOverlayStore = create<OverlayState>((set, get) => ({
  confirmRequest: null,
  toast: null,
  resolveConfirm: (ok) => {
    const req = get().confirmRequest;
    set({ confirmRequest: null });
    req?.resolve(ok);
  },
  dismissToast: (id) => {
    if (get().toast?.id === id) set({ toast: null });
  },
}));

/** Asks the user to confirm. Resolves false when dismissed. */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const existing = useOverlayStore.getState().confirmRequest;
    existing?.resolve(false);
    useOverlayStore.setState({ confirmRequest: { ...options, resolve } });
  });
}

export function showToast(toast: Omit<Toast, 'id'>): void {
  useOverlayStore.setState({ toast: { ...toast, id: ++toastSeq } });
}

export function showError(error: unknown, fallback = 'Something went wrong'): void {
  const message = error instanceof Error && error.message ? error.message : fallback;
  showToast({ message, tone: 'danger' });
}
