package io.ionic.starter;

import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * Keep Web UI sizing aligned with Chromium / {@code ionic serve}: ignore Android system font-size
 * scaling inside the WebView (otherwise layouts look oversized vs the browser dev server).
 */
public class MainActivity extends BridgeActivity {

  @Override
  public void onResume() {
    super.onResume();
    applyStableWebSettings();
  }

  private void applyStableWebSettings() {
    Bridge bridge = getBridge();
    if (bridge == null) return;

    WebView webView = bridge.getWebView();
    if (webView == null) return;

    WebSettings settings = webView.getSettings();
    settings.setTextZoom(100);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
  }
}
