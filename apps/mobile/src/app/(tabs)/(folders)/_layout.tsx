import { Stack } from "expo-router/stack";
import { useReducedMotion } from "react-native-reanimated";
import { colors } from "@/theme";

export default function FoldersStackLayout() {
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
      <Stack.Screen name="index" options={{ title: "文件夹" }} />
      <Stack.Screen
        name="[folderId]"
        options={{ headerLargeTitleEnabled: false }}
      />
    </Stack>
  );
}
