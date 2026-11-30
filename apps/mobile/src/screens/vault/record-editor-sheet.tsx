import { Host, Slider, Switch } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { objectIdSchema } from "@keyora/core/crypto/protocol";
import { generatePassword } from "@keyora/core/domain/password";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { ActionMenu, useActionMenu } from "@/components/action-menu";
import { FormField } from "@/components/form-field";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerErrorHaptic,
  triggerLightImpact,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import {
  loadRotationReminder,
  saveRotationReminder,
} from "@/storage/reminders";
import { colors, radius, spacing, useBrandColors } from "@/theme";

const UNASSIGNED_FOLDER = "__none__";
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export function RecordEditorSheet({
  recordId,
  initialFolderId,
}: {
  recordId?: string;
  initialFolderId?: string;
}) {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const { vault, busy, themeMode, apply } = useMobileSession();
  const actionMenu = useActionMenu();
  const { scheme, brand } = useBrandColors(themeMode);

  const openVault = vault.kind === "open" ? vault : null;
  const existingRecord = useMemo(
    () =>
      recordId && openVault
        ? (openVault.data.records.find((item) => item.id === recordId) ?? null)
        : null,
    [openVault, recordId],
  );

  const [name, setName] = useState(existingRecord?.name ?? "");
  const [username, setUsername] = useState(existingRecord?.username ?? "");
  const [password, setPassword] = useState(existingRecord?.password ?? "");
  const [website, setWebsite] = useState(existingRecord?.website ?? "");
  const [notes, setNotes] = useState(existingRecord?.notes ?? "");
  const [folderId, setFolderId] = useState<string>(
    existingRecord?.folderId ?? initialFolderId ?? UNASSIGNED_FOLDER,
  );
  const [favorite, setFavorite] = useState(existingRecord?.favorite ?? false);
  const [showPassword, setShowPassword] = useState(false);

  // Password generator controls (@expo/ui Slider + Switch)
  const [genLength, setGenLength] = useState(20);
  const [includeSymbols, setIncludeSymbols] = useState(true);

  // Local rotation reminder (@expo/ui/community/datetime-picker)
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderDate, setReminderDate] = useState(
    () => new Date(Date.now() + NINETY_DAYS_MS),
  );
  const [showAndroidDatePicker, setShowAndroidDatePicker] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!existingRecord) return;
    let active = true;
    void loadRotationReminder(existingRecord.id).then((saved) => {
      if (active && saved) {
        setReminderEnabled(true);
        setReminderDate(saved);
      }
    });
    return () => {
      active = false;
    };
  }, [existingRecord]);

  function handleGenerate() {
    triggerLightImpact();
    const sets: ("lower" | "upper" | "digits" | "symbols")[] = includeSymbols
      ? ["lower", "upper", "digits", "symbols"]
      : ["lower", "upper", "digits"];
    setPassword(generatePassword(Math.round(genLength), sets));
    setShowPassword(true);
  }

  async function handleSubmit() {
    if (!openVault) return;
    if (!name.trim()) {
      triggerErrorHaptic();
      setLocalError("请输入账号名称。");
      return;
    }
    if (!password) {
      triggerErrorHaptic();
      setLocalError("请输入密码或使用下方生成器创建强密码。");
      return;
    }
    setLocalError(null);
    const id = objectIdSchema.parse(existingRecord?.id ?? crypto.randomUUID());
    const ok = await apply({
      kind: "save-record",
      id,
      baseRevision: existingRecord?.revision ?? null,
      draft: {
        name: name.trim(),
        username: username.trim(),
        password,
        website: website.trim(),
        notes,
        folderId: folderId === UNASSIGNED_FOLDER ? null : folderId,
        favorite,
      },
      baseGenerationId: openVault.generationId,
      baseKeyRevision: openVault.keyRevision,
    });
    if (ok) {
      await saveRotationReminder(id, reminderEnabled ? reminderDate : null);
      triggerSuccessHaptic();
      router.back();
    } else {
      triggerErrorHaptic();
    }
  }

  const folders = openVault?.data.folders ?? [];
  const sheetBg =
    process.env.EXPO_OS === "ios" ? "transparent" : colors.groupedBackground;

  // Keep sheetHeader inside ScrollView so RNSScreen formSheet frame correction
  // does not overlap or clip the top bar, and let iOS adjust keyboard insets natively.
  return (
    <ScrollView
      style={[styles.sheetRoot, { backgroundColor: sheetBg }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
      ]}
    >
      <View style={styles.sheetHeader}>
        <ThemedText variant="title">
          {existingRecord ? "编辑账号" : "新建账号"}
        </ThemedText>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="取消编辑"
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

      {localError ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.errorBanner,
            { backgroundColor: brand.destructiveSoft },
          ]}
        >
          <SymbolIcon
            name="exclamationmark.circle.fill"
            size={16}
            color={colors.destructive}
          />
          <ThemedText
            variant="footnote"
            selectable
            style={{ color: colors.destructive, flex: 1 }}
          >
            {localError}
          </ThemedText>
        </View>
      ) : null}

      <FormField
        label="名称 *"
        value={name}
        onChangeText={setName}
        placeholder="例如 GitHub、Apple ID、企业邮箱"
      />

      <FormField
        label="用户名 / 邮箱"
        value={username}
        onChangeText={setUsername}
        placeholder="输入登录账号"
        autoCapitalize="none"
        autoCorrect={false}
      />

      <FormField
        label="密码 *"
        value={password}
        onChangeText={setPassword}
        placeholder="输入或随机生成高强度密码"
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        mono
        rightSlot={
          <View style={styles.inlineActions}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "隐藏密码" : "显示密码"}
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.inlineLink}
            >
              <SymbolIcon
                name={showPassword ? "eye.slash" : "eye"}
                size={15}
                color={colors.secondaryLabel}
              />
              <ThemedText variant="caption">
                {showPassword ? "隐藏" : "显示"}
              </ThemedText>
            </PressableScale>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="生成强密码"
              onPress={handleGenerate}
              style={styles.inlineLink}
            >
              <SymbolIcon name="wand.and.stars" size={15} color={colors.tint} />
              <ThemedText variant="caption" style={{ color: colors.tint }}>
                随机生成
              </ThemedText>
            </PressableScale>
          </View>
        }
      />

      <GlassSurface cornerRadius={radius.md} style={styles.nativeControlCard}>
        <View style={styles.controlHeader}>
          <ThemedText variant="caption">密码生成器参数</ThemedText>
          <ThemedText variant="mono" style={styles.lengthBadge}>
            {Math.round(genLength)} 位
          </ThemedText>
        </View>

        <Host
          matchContents={{ vertical: true }}
          colorScheme={scheme}
          style={styles.sliderHost}
        >
          <Slider
            value={genLength}
            min={12}
            max={40}
            step={1}
            onValueChange={(next) => {
              const rounded = Math.round(next);
              if (rounded !== Math.round(genLength)) {
                triggerSelectionHaptic();
              }
              setGenLength(rounded);
            }}
          />
        </Host>

        <Host
          matchContents={{ vertical: true }}
          colorScheme={scheme}
          style={styles.fullWidthHost}
        >
          <Switch
            label="包含特殊符号 (!@#$)"
            value={includeSymbols}
            onValueChange={(next) => {
              triggerSelectionHaptic();
              setIncludeSymbols(next);
            }}
          />
        </Host>
      </GlassSurface>

      <FormField
        label="网址"
        value={website}
        onChangeText={setWebsite}
        placeholder="https://example.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />

      <GlassSurface cornerRadius={radius.md} style={styles.nativeControlCard}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="选择所属文件夹"
          style={styles.dateRow}
          onPress={() =>
            actionMenu.open({
              title: "所属文件夹",
              actions: [
                { id: UNASSIGNED_FOLDER, name: "未分类" },
                ...folders,
              ].map((folder) => ({
                id: folder.id,
                label: folder.name,
                selected: folder.id === folderId,
                onPress: () => {
                  triggerSelectionHaptic();
                  setFolderId(folder.id);
                },
              })),
            })
          }
        >
          <ThemedText variant="footnote">所属文件夹</ThemedText>
          <ThemedText variant="footnote">
            {folders.find((folder) => folder.id === folderId)?.name ?? "未分类"}
          </ThemedText>
        </PressableScale>

        <View
          style={[styles.hairline, { backgroundColor: colors.separator }]}
        />

        <Host
          matchContents={{ vertical: true }}
          colorScheme={scheme}
          style={styles.fullWidthHost}
        >
          <Switch
            label="加入收藏"
            value={favorite}
            onValueChange={(next) => {
              triggerSelectionHaptic();
              setFavorite(next);
            }}
          />
        </Host>

        <View
          style={[styles.hairline, { backgroundColor: colors.separator }]}
        />

        <Host
          matchContents={{ vertical: true }}
          colorScheme={scheme}
          style={styles.fullWidthHost}
        >
          <Switch
            label="定期轮换提醒（仅本机）"
            value={reminderEnabled}
            onValueChange={(next) => {
              triggerSelectionHaptic();
              setReminderEnabled(next);
            }}
          />
        </Host>

        {reminderEnabled ? (
          <View style={styles.dateRow} onTouchStart={Keyboard.dismiss}>
            <ThemedText variant="footnote">计划轮换日期</ThemedText>
            {process.env.EXPO_OS === "ios" ? (
              <DateTimePicker
                value={reminderDate}
                mode="date"
                display="compact"
                minimumDate={new Date()}
                locale="zh_CN"
                onValueChange={(_event, date) => {
                  triggerSelectionHaptic();
                  setReminderDate(date);
                }}
              />
            ) : (
              <>
                <ActionButton
                  title={reminderDate.toLocaleDateString("zh-CN")}
                  variant="secondary"
                  size="sm"
                  icon="calendar"
                  onPress={() => setShowAndroidDatePicker(true)}
                />
                {showAndroidDatePicker ? (
                  <DateTimePicker
                    value={reminderDate}
                    mode="date"
                    minimumDate={new Date()}
                    onValueChange={(_event, date) => {
                      setShowAndroidDatePicker(false);
                      setReminderDate(date);
                    }}
                    onDismiss={() => setShowAndroidDatePicker(false)}
                  />
                ) : null}
              </>
            )}
          </View>
        ) : null}
      </GlassSurface>

      <FormField
        label="备注"
        value={notes}
        onChangeText={setNotes}
        placeholder="安全问题、备用恢复码或其他说明"
        multiline
      />

      <ActionButton
        title={existingRecord ? "加密并保存修改" : "加密并保存账号"}
        icon="lock.shield.fill"
        loading={busy}
        onPress={() => void handleSubmit()}
      />
      <ActionMenu menu={actionMenu.menu} close={actionMenu.close} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheetRoot: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  sheetHeader: {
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
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  inlineActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  inlineLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  nativeControlCard: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  fullWidthHost: {
    width: "100%",
  },
  sliderHost: {
    width: "100%",
    minHeight: 36,
  },
  controlHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  lengthBadge: {
    fontSize: 13,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
