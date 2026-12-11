import { ActivityIndicator, StyleSheet, View } from "react-native";
import { colors, radius, spacing, useBrandColors } from "@/theme";
import { ActionButton } from "./action-button";
import { type AppSymbolName, SymbolIcon } from "./symbol-icon";
import { ThemedText } from "./themed-text";

export function StateView({
  kind,
  icon,
  title,
  message,
  actionTitle,
  onAction,
  secondaryActionTitle,
  onSecondaryAction,
}: {
  kind: "loading" | "empty" | "error";
  icon?: AppSymbolName;
  title: string;
  message?: string;
  actionTitle?: string;
  onAction?: () => void;
  secondaryActionTitle?: string;
  onSecondaryAction?: () => void;
}) {
  const { brand } = useBrandColors();

  const resolvedIcon: AppSymbolName =
    icon ??
    (kind === "error"
      ? "exclamationmark.triangle.fill"
      : kind === "empty"
        ? "tray"
        : "lock.shield.fill");

  const iconTint = kind === "error" ? colors.destructive : brand.techCyan;
  const iconBg = kind === "error" ? brand.destructiveSoft : brand.techSoft;
  const iconBorder = kind === "error" ? colors.destructive : brand.techBorder;

  return (
    <View
      style={styles.container}
      accessibilityRole={kind === "error" ? "alert" : undefined}
    >
      <View
        style={[
          styles.iconBadge,
          { backgroundColor: iconBg, borderColor: iconBorder },
        ]}
      >
        {kind === "loading" ? (
          <ActivityIndicator size="small" color={brand.techCyan} />
        ) : (
          <SymbolIcon name={resolvedIcon} size={24} color={iconTint} />
        )}
      </View>

      <ThemedText variant="headline" style={styles.title}>
        {title}
      </ThemedText>

      {message ? (
        <ThemedText
          variant="subhead"
          selectable={kind === "error"}
          style={styles.message}
        >
          {message}
        </ThemedText>
      ) : null}

      {actionTitle && onAction ? (
        <View style={styles.actions}>
          <ActionButton title={actionTitle} size="sm" onPress={onAction} />
          {secondaryActionTitle && onSecondaryAction ? (
            <ActionButton
              title={secondaryActionTitle}
              variant="secondary"
              size="sm"
              onPress={onSecondaryAction}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  title: {
    textAlign: "center",
  },
  message: {
    textAlign: "center",
    maxWidth: 300,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
