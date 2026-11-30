import { Stack } from "expo-router/stack";
import { useReducedMotion } from "react-native-reanimated";
import { useMobileSession } from "@/session/use-mobile-session";

export default function AuthLayout() {
  const { phase } = useMobileSession();
  const reducedMotion = useReducedMotion();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: reducedMotion ? "fade" : "default",
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Protected guard={phase === "signed-out"}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={phase === "signed-in"}>
        <Stack.Screen name="unlock" />
      </Stack.Protected>
    </Stack>
  );
}
