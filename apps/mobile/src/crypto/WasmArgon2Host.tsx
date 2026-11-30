import { type ComponentType, type Ref, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewProps,
} from "react-native-webview";
import { ARGON2_WASM_UMD } from "./argon2-wasm-source";
import {
  handleWasmArgon2Message,
  registerWasmArgon2Dispatcher,
} from "./wasm-argon2-bridge";

const NativeWebView = WebView as unknown as ComponentType<
  WebViewProps & { ref?: Ref<WebView> }
>;

const ARGON2_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval';" />
</head>
<body>
<script>${ARGON2_WASM_UMD}</script>
<script>
(function () {
  function fromB64Url(str) {
    var b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function toB64Url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  }
  function post(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }
  window.__keyoraRunArgon2 = async function (req) {
    var pw = null;
    var salt = null;
    var derived = null;
    try {
      pw = fromB64Url(req.password);
      salt = fromB64Url(req.salt);
      derived = await window.hashwasm.argon2id({
        password: pw,
        salt: salt,
        iterations: req.iterations,
        parallelism: req.parallelism,
        memorySize: req.memoryKiB,
        hashLength: req.hashLength,
        outputType: 'binary'
      });
      post({ id: req.id, ok: true, result: toB64Url(derived) });
    } catch (err) {
      post({ id: req.id, ok: false, error: err && err.message ? String(err.message) : String(err) });
    } finally {
      if (pw) pw.fill(0);
      if (salt) salt.fill(0);
      if (derived) derived.fill(0);
    }
  };
  post({ type: 'ready' });
})();
</script>
</body>
</html>`;

export function WasmArgon2Host() {
  const ref = useRef<WebView>(null);

  useEffect(() => {
    registerWasmArgon2Dispatcher((payloadJson) => {
      ref.current?.injectJavaScript(
        `window.__keyoraRunArgon2 && window.__keyoraRunArgon2(${payloadJson}); true;`,
      );
    });
    return () => {
      registerWasmArgon2Dispatcher(null);
    };
  }, []);

  function onMessage(event: WebViewMessageEvent) {
    handleWasmArgon2Message(event.nativeEvent.data);
  }

  return (
    <View style={styles.hidden} pointerEvents="none">
      <NativeWebView
        ref={ref}
        source={{ html: ARGON2_HTML, baseUrl: "https://localhost" }}
        originWhitelist={["*"]}
        javaScriptEnabled
        incognito
        onMessage={onMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    left: -100,
    top: -100,
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: "hidden",
  },
});
