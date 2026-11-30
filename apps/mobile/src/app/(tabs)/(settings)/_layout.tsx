import { Stack } from "expo-router/stack";
import { useReducedMotion } from "react-native-reanimated";
import { colors } from "@/theme";

export default function SettingsStackLayout() {
  const reducedMotion = useReducedMotion();

  return (
    <Stack
      screenOptions={{
        animation: reducedMotion ? "fade" : "default",
        headerTransparent: false,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerStyle: { backgroundColor: colors.groupedBackground as string },
        headerLargeStyle: {
          backgroundColor: colors.groupedBackground as string,
        },
        headerTitleStyle: { color: colors.label as string },
        headerLargeTitleEnabled: true,
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ title: "安全与设置" }} />
    </Stack>
  );
}
