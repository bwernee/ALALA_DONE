import { Capacitor } from '@capacitor/core';

/** Preserve user-gesture chain on Android after ion-popover / modal dismiss (same as add-flashcard / video upload). */
export function runAfterOverlayDismiss(action: () => void | Promise<void>, delayMs = 320): void {
  if (Capacitor.isNativePlatform()) {
    window.setTimeout(() => {
      void action();
    }, delayMs);
  } else {
    void action();
  }
}
