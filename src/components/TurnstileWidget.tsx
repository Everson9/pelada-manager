import { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { spacing } from '@/src/theme/colors';

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface TurnstileWidgetProps {
  siteKey: string;
  action: string;
  onToken: (token: string) => void;
  onExpire?: () => void;
}

function buildHtml(siteKey: string, action: string): string {
  // Minimal page just to host Cloudflare's widget — posts the token back to
  // React Native, since there's no native SDK for Turnstile on iOS/Android.
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    html, body { margin: 0; padding: 0; background: transparent; display: flex; align-items: center; justify-content: center; min-height: 65px; }
  </style>
</head>
<body>
  <div id="cf-turnstile"></div>
  <script>
    window.onloadTurnstileCallback = function () {
      turnstile.render('#cf-turnstile', {
        sitekey: '${siteKey}',
        action: '${action}',
        theme: 'dark',
        size: 'flexible',
        callback: function (token) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'token', token: token }));
        },
        'expired-callback': function () {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'expired' }));
        },
        'error-callback': function () {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error' }));
        }
      });
    };
  </script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onloadTurnstileCallback" async defer></script>
</body>
</html>`;
}

/** Native widget: no Turnstile SDK for iOS/Android exists, so a WebView hosts
 *  the same JS widget Cloudflare ships for web and hands the token back via
 *  postMessage. */
export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  ({ siteKey, action, onToken, onExpire }, ref) => {
    const webviewRef = useRef<WebView>(null);

    useImperativeHandle(ref, () => ({
      reset: () => webviewRef.current?.reload(),
    }));

    function handleMessage(event: WebViewMessageEvent) {
      try {
        const payload = JSON.parse(event.nativeEvent.data) as { type: string; token?: string };
        if (payload.type === 'token' && payload.token) onToken(payload.token);
        else if (payload.type === 'expired') onExpire?.();
      } catch {
        // malformed message from the widget page — ignore, user can retry
      }
    }

    return (
      <View style={styles.wrap}>
        <WebView
          ref={webviewRef}
          source={{ html: buildHtml(siteKey, action), baseUrl: 'https://exemplo.com' }}
          onMessage={handleMessage}
          style={styles.webview}
          scrollEnabled={false}
          originWhitelist={['*']}
        />
      </View>
    );
  }
);

TurnstileWidget.displayName = 'TurnstileWidget';

const styles = StyleSheet.create({
  wrap: { height: 76, width: '100%', marginTop: spacing.lg },
  webview: { width: '100%', height: 76, backgroundColor: 'transparent' },
});
