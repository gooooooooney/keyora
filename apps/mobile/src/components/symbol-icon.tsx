import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ComponentProps } from "react";
import { type ColorValue, useColorScheme } from "react-native";
import { colors } from "@/theme";

type MaterialName = ComponentProps<typeof MaterialIcons>["name"];

const SYMBOL_MAP = {
  "key.fill": "key",
  key: "vpn-key",
  "lock.fill": "lock",
  "lock.open.fill": "lock-open",
  "lock.shield.fill": "verified-user",
  "checkmark.shield.fill": "verified-user",
  "exclamationmark.triangle.fill": "warning",
  "exclamationmark.circle.fill": "error",
  "star.fill": "star",
  star: "star-border",
  "folder.fill": "folder",
  folder: "folder-open",
  "folder.badge.plus": "create-new-folder",
  trash: "delete-outline",
  "trash.fill": "delete",
  "arrow.uturn.backward": "restore",
  plus: "add",
  "doc.on.doc": "content-copy",
  eye: "visibility",
  "eye.slash": "visibility-off",
  "wand.and.stars": "auto-fix-high",
  safari: "open-in-new",
  pencil: "edit",
  gearshape: "settings",
  "gearshape.fill": "settings",
  magnifyingglass: "search",
  "chevron.right": "chevron-right",
  "arrow.clockwise": "refresh",
  faceid: "face",
  touchid: "fingerprint",
  network: "wifi",
  "antenna.radiowaves.left.and.right": "network-check",
  "rectangle.portrait.and.arrow.right": "logout",
  "xmark.circle.fill": "cancel",
  xmark: "close",
  checkmark: "check",
  "checkmark.circle.fill": "check-circle",
  calendar: "event",
  ellipsis: "more-horiz",
  "ellipsis.circle": "more-horiz",
  "person.crop.circle": "account-circle",
  "server.rack": "dns",
  "eye.slash.fill": "visibility-off",
  clock: "schedule",
  "paintbrush.fill": "palette",
  tray: "inbox",
  "slider.horizontal.3": "tune",
} as const satisfies Record<string, MaterialName>;

export type AppSymbolName = keyof typeof SYMBOL_MAP;

export function SymbolIcon({
  name,
  size = 20,
  color = colors.label,
  weight = "medium",
}: {
  name: AppSymbolName;
  size?: number;
  color?: ColorValue;
  weight?: SymbolViewProps["weight"];
}) {
  useColorScheme();

  if (process.env.EXPO_OS === "ios") {
    return (
      <SymbolView
        name={name as SymbolViewProps["name"]}
        size={size}
        weight={weight}
        tintColor={color}
        resizeMode="scaleAspectFit"
      />
    );
  }

  return (
    <MaterialIcons
      name={SYMBOL_MAP[name]}
      size={size}
      color={color as string}
    />
  );
}
