'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Stops a save from running twice.
 *
 * State alone can't stop a double tap: two clicks (or a click and Enter) can
 * both run before React re-renders with `busy = true`. The ref flips
 * synchronously, so the second call sees it and bails.
 *
 * Usage:
 *   const { busy, run } = useSaveLock();
 *   const handleSave = () => run(async () => { ...await action... });
 *   <Modal busy={busy} ...>  <Button disabled={busy}>
 *
 * Inside `run`, close the modal as soon as the save succeeds and refresh lists
 * with `void queryClient.invalidateQueries(...)` rather than awaiting them —
 * waiting on the refetch keeps the form open on a slow connection, which is
 * when people tap again.
 */
export function useSaveLock() {
  const lockRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, run };
}
