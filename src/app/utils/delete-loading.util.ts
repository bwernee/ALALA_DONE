import { LoadingController } from '@ionic/angular';

async function withBlockingSpinner<T>(
  loadingCtrl: LoadingController,
  work: () => Promise<T>,
  message: string
): Promise<T> {
  const loading = await loadingCtrl.create({
    message,
    spinner: 'crescent',
    cssClass: 'alala-app-loading',
    backdropDismiss: false,
  });
  await loading.present();
  try {
    return await work();
  } finally {
    try {
      await loading.dismiss();
    } catch {
      /* ignore */
    }
  }
}

/** Show a blocking “Deleting…” overlay while async delete work runs; always dismisses in `finally`. */
export async function withDeletingSpinner<T>(
  loadingCtrl: LoadingController,
  work: () => Promise<T>,
  message = 'Deleting…'
): Promise<T> {
  return withBlockingSpinner(loadingCtrl, work, message);
}

/** Show a blocking “Saving…” overlay while async save/edit work runs. */
export async function withSavingSpinner<T>(
  loadingCtrl: LoadingController,
  work: () => Promise<T>,
  message = 'Saving…'
): Promise<T> {
  return withBlockingSpinner(loadingCtrl, work, message);
}
