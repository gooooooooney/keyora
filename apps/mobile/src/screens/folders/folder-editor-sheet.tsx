import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { FormField } from "@/components/form-field";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { triggerErrorHaptic, triggerSuccessHaptic } from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, radius, spacing } from "@/theme";

export function FolderEditorSheet({ folderId }: { folderId?: string }) {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const { vault, busy, apply } = useMobileSession();

  const openVault = vault.kind === "open" ? vault : null;
  const existing = useMemo(
    () =>
      folderId && openVault
        ? (openVault.data.folders.find((item) => item.id === folderId) ?? null)
        : null,
    [openVault, folderId],
  );

  const [name, setName] = useState(existing?.name ?? "");

  async function handleSave() {
    if (!openVault) return;
    const trimmed = name.trim();
    if (!trimmed) {
      triggerErrorHaptic();
      return;
    }

    let ok = false;
    if (existing) {
      const meta = openVault.objectRevisions.find(
        (item) => item.id === existing.id && item.kind === "folder",
      );
      if (!meta) return;
      ok = await apply({
        kind: "rename-folder",
        id: meta.id,
        name: trimmed,
        baseRevision: meta.revision,
        baseGenerationId: openVault.generationId,
      });
    } else {
      ok = await apply({
        kind: "create-folder",
        name: trimmed,
      });
    }

    if (ok) {
      triggerSuccessHaptic();
      router.back();
    } else {
      triggerErrorHaptic();
    }
  }

  const sheetBg =
    process.env.EXPO_OS === "ios" ? "transparent" : colors.groupedBackground;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: sheetBg }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
      ]}
    >
      <View style={styles.header}>
        <ThemedText variant="title">
          {existing ? "重命名文件夹" : "新建文件夹"}
        </ThemedText>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: colors.systemFill }]}
        >
          <SymbolIcon
            name="xmark"
            size={15}
            color={colors.label}
            weight="semibold"
          />
        </PressableScale>
      </View>

      <View style={styles.body}>
        <FormField
          label="文件夹名称"
          value={name}
          onChangeText={setName}
          placeholder="例如：工作、云服务、金融"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => void handleSave()}
        />

        <ActionButton
          title={existing ? "保存名称" : "创建文件夹"}
          icon={existing ? "checkmark.circle.fill" : "folder.badge.plus"}
          loading={busy}
          disabled={!name.trim()}
          onPress={() => void handleSave()}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    gap: spacing.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    gap: spacing.md,
  },
});
