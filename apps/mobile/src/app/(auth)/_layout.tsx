import { Stack } from "expo-router/stack";
import { useReducedMotion } from "react-native-reanimated";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors } from "@/theme";

export default function AuthLayout() {
  const { phase } = useMobileSession();
  const reducedMotion = useReducedMotion();

  return (
    <Stack
      screenOptions={{
        animation: reducedMotion ? "fade" : "default",
        headerTransparent: process.env.EXPO_OS === "ios",
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerLargeStyle: { backgroundColor: "transparent" },
        headerTitleStyle: { color: colors.label as string },
        headerLargeTitleEnabled: true,
        headerBlurEffect: "none",
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Protected guard={phase === "signed-out"}>
        <Stack.Screen name="login" options={{ title: "Keyora" }} />
      </Stack.Protected>
      <Stack.Protected guard={phase === "signed-in"}>
        <Stack.Screen name="unlock" options={{ title: "解锁密码库" }} />
      </Stack.Protected>
    </Stack>
  );
}
