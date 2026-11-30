import { type ReactNode, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "@/theme";
import { type AppSymbolName, SymbolIcon } from "./symbol-icon";
import { ThemedText } from "./themed-text";

export type MenuAction = {
  id?: string;
  label: string;
  onPress: () => void;
  icon?: AppSymbolName;
  selected?: boolean;
  destructive?: boolean;
};

type Menu = { title: string; actions: MenuAction[]; preview?: ReactNode };

export function useActionMenu() {
  const [menu, setMenu] = useState<Menu | null>(null);

  return {
    menu,
    open(next: Menu) {
      Keyboard.dismiss();
      setMenu(next);
    },
    close() {
      setMenu(null);
    },
  };
}

export function ActionMenu({
  menu,
  close,
}: {
  menu: Menu | null;
  close: () => void;
}) {
  const insets = useSafeAreaInsets();
  const pendingAction = useRef<(() => void) | null>(null);

  function finishDismissal() {
    const action = pendingAction.current;
    pendingAction.current = null;
    action?.();
  }

  return (
    <Modal
      visible={menu !== null}
      transparent
      animationType="none"
      onRequestClose={close}
      onDismiss={finishDismissal}
    >
      <View
        style={[styles.overlay, { paddingBottom: insets.bottom + spacing.sm }]}
      >
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={close}
        />
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          style={[
            styles.panel,
            { backgroundColor: colors.secondaryGroupedBackground },
          ]}
        >
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
            {menu?.preview ?? (
              <ThemedText
                accessibilityRole="header"
                variant="headline"
                style={styles.heading}
              >
                {menu?.title}
              </ThemedText>
            )}
            {menu?.actions.map((action) => (
              <Pressable
                key={action.id ?? action.label}
                accessibilityRole={
                  action.selected === undefined ? "button" : "radio"
                }
                accessibilityState={
                  action.selected === undefined
                    ? undefined
                    : { checked: action.selected }
                }
                onPress={() => {
                  if (pendingAction.current) return;
                  if (process.env.EXPO_OS === "ios") {
                    pendingAction.current = action.onPress;
                    close();
                  } else {
                    close();
                    action.onPress();
                  }
                }}
                style={[styles.row, { borderColor: colors.separator }]}
              >
                <ThemedText
                  variant="body"
                  style={
                    action.destructive
                      ? { color: colors.destructive }
                      : undefined
                  }
                >
                  {action.label}
                </ThemedText>
                {action.selected || action.icon ? (
                  <SymbolIcon
                    name={
                      action.selected
                        ? "checkmark"
                        : (action.icon ?? "checkmark")
                    }
                    size={18}
                    color={
                      action.destructive ? colors.destructive : colors.label
                    }
                  />
                ) : null}
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={close}
              style={[styles.row, { borderColor: colors.separator }]}
            >
              <ThemedText variant="body">取消</ThemedText>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: spacing.md,
  },
  panel: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "80%",
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  heading: { padding: spacing.md },
  row: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
});
