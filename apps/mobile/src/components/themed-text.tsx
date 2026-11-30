import { Text, type TextProps, useColorScheme } from "react-native";
import { type TypeVariant, type } from "@/theme";

export type ThemedTextProps = TextProps & {
  variant?: TypeVariant;
};

export function ThemedText({
  variant = "body",
  style,
  ...props
}: ThemedTextProps) {
  // Ensures Android re-resolves dynamic semantic colors when theme changes.
  useColorScheme();
  return <Text style={[type[variant], style]} {...props} />;
}
