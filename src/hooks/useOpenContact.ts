'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { normalizeIndianPhone } from '@/lib/whatsapp';

/**
 * Opens a WhatsApp or Call link from a button, and always says something.
 *
 * window.open on its own fails silently when the browser blocks the new tab
 * (common on phones, tablets and installed apps), which looked like a dead
 * button. If the tab is blocked we open the link in this tab instead.
 */
export function useOpenContact() {
  const { showToast } = useToast();

  return useCallback(
    (url: string, phone: string) => {
      const valid = normalizeIndianPhone(phone) !== null;
      const shown = phone?.trim() ? `"${phone.trim()}"` : 'blank';

      if (url.startsWith('tel:')) {
        if (!valid) {
          showToast(`The saved number is ${shown}, so it can't be called. Please fix it.`, 'error');
          return;
        }
        window.location.href = url;
        return;
      }

      showToast(
        valid
          ? 'Opening WhatsApp…'
          : `The saved number is ${shown}. WhatsApp will open, so pick the contact yourself.`,
        valid ? 'info' : 'error'
      );

      const tab = window.open(url, '_blank');
      if (!tab) window.location.href = url;
    },
    [showToast]
  );
}
