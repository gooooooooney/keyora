import * as ScreenCapture from "expo-screen-capture";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { WasmArgon2Host } from "./crypto/WasmArgon2Host";
import { LoginScreen } from "./screens/LoginScreen";
import { UnlockScreen } from "./screens/UnlockScreen";
import { VaultScreen } from "./screens/VaultScreen";
import { useMobileSession } from "./session/use-mobile-session";
import { resolvePalette } from "./theme/tokens";

function RootContent() {
  const systemScheme = useColorScheme();
  const {
    phase,
    vault,
    themeMode,
    preventScreenCapture,
    bootstrap,
    handleAppBackground,
    handleAppForeground,
  } = useMobileSession();

  const { palette, isDark } = resolvePalette(themeMode, systemScheme);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "background" || nextState === "inactive") {
        handleAppBackground();
      } else if (nextState === "active") {
        void handleAppForeground();
      }
    });
    return () => subscription.remove();
  }, [handleAppBackground, handleAppForeground]);

  useEffect(() => {
    if (
      preventScreenCapture &&
      (vault.kind === "open" || vault.kind === "recovery")
    ) {
      void ScreenCapture.preventScreenCaptureAsync();
      return () => {
        void ScreenCapture.allowScreenCaptureAsync();
      };
    }
    void ScreenCapture.allowScreenCaptureAsync();
    return undefined;
  }, [preventScreenCapture, vault.kind]);

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <WasmArgon2Host />
      {phase === "booting" ? (
        <View style={[styles.booting, { backgroundColor: palette.background }]}>
          <ActivityIndicator size="small" color={palette.text} />
          <Text style={[styles.bootingText, { color: palette.textMuted }]}>
            正在恢复安全会话…
          </Text>
        </View>
      ) : phase === "signed-out" ? (
        <LoginScreen palette={palette} />
      ) : vault.kind === "open" ? (
        <VaultScreen vault={vault} palette={palette} />
      ) : (
        <UnlockScreen palette={palette} />
      )}
    </>
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <RootContent />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  booting: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  bootingText: {
    fontSize: 14,
  },
});
