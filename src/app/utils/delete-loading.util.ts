import { LoadingController } from '@ionic/angular';

/** Show a blocking “Deleting…” overlay while async delete work runs; always dismisses in `finally`. */
export async function withDeletingSpinner<T>(
  loadingCtrl: LoadingController,
  work: () => Promise<T>,
  message = 'Deleting…'
): Promise<T> {
  const loading = await loadingCtrl.create({
    message,
    spinner: 'crescent',
    backdropDismiss: false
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
