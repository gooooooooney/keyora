import { Host, Switch } from "@expo/ui";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { ActionButton } from "@/components/action-button";
import { FormField } from "@/components/form-field";
import { GlassSurface } from "@/components/glass-surface";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, radius, spacing, useBrandColors } from "@/theme";

export function UnlockScreen() {
  useColorScheme();
  const {
    account,
    vault,
    busy,
    busyMessage,
    biometric,
    biometricEnabled,
    themeMode,
    unlock,
    unlockWithBiometrics,
    prepareSetup,
    confirmSetup,
    reconcile,
    copySecret,
    signOut,
  } = useMobileSession();

  const { scheme, brand } = useBrandColors(themeMode);

  const [masterPassword, setMasterPassword] = useState("");
  const [confirmMaster, setConfirmMaster] = useState("");
  const [recoverySuffix, setRecoverySuffix] = useState("");
  const [enableBiometricOnUnlock, setEnableBiometricOnUnlock] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const autoPromptedRef = useRef(false);

  const canUseBiometrics =
    vault.kind === "locked" && biometric.available && biometricEnabled;

  useEffect(() => {
    if (!canUseBiometrics) {
      autoPromptedRef.current = false;
      return;
    }
    if (autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void unlockWithBiometrics();
  }, [canUseBiometrics, unlockWithBiometrics]);

  async function handleUnlock() {
    if (!masterPassword) return;
    setLocalError(null);
    const secret = masterPassword;
    setMasterPassword("");
    await unlock(secret, {
      enableBiometric: biometric.available
        ? biometricEnabled || enableBiometricOnUnlock
        : false,
    });
  }

  async function handlePrepareSetup() {
    if (masterPassword.length < 12) {
      triggerErrorHaptic();
      setLocalError("主密码长度至少为 12 位。");
      return;
    }
    if (masterPassword !== confirmMaster) {
      triggerErrorHaptic();
      setLocalError("两次输入的主密码不一致。");
      return;
    }
    setLocalError(null);
    const secret = masterPassword;
    setMasterPassword("");
    setConfirmMaster("");
    await prepareSetup(secret);
  }

  async function handleConfirmSetup() {
    setLocalError(null);
    await confirmSetup(recoverySuffix);
  }

  const biometricIcon = biometric.hasFace ? "faceid" : "touchid";

  const biometricHint =
    biometric.hasFace && biometric.hasFingerprint
      ? "优先使用人脸识别，支持指纹回退，同时保留主密码解锁。"
      : biometric.available
        ? `支持使用${biometric.label}快速解锁，同时始终保留主密码解锁。`
        : "主密码仅在本地设备通过 Argon2id 派生解密密钥，永不发送到服务器。";

  return (
    <KeyboardAvoidingView
      behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined}
      style={[styles.flex, { backgroundColor: colors.groupedBackground }]}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <GlassSurface cornerRadius={radius.lg} style={styles.accountCard}>
          <View style={[styles.avatar, { backgroundColor: colors.systemFill }]}>
            <SymbolIcon
              name="person.crop.circle"
              size={22}
              color={colors.label}
            />
          </View>
          <View style={styles.flex}>
            <ThemedText variant="caption">当前已登录账户</ThemedText>
            <ThemedText variant="headline" numberOfLines={1}>
              {account?.user.email ?? "Keyora 用户"}
            </ThemedText>
          </View>
        </GlassSurface>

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
              style={{ flex: 1, color: colors.destructive }}
            >
              {localError}
            </ThemedText>
          </View>
        ) : null}

        {vault.kind === "locked" ? (
          <GlassSurface cornerRadius={radius.lg} style={styles.formCard}>
            <ThemedText variant="footnote">{biometricHint}</ThemedText>

            {canUseBiometrics ? (
              <View style={styles.biometricGroup}>
                <ActionButton
                  title={
                    busy && busyMessage
                      ? busyMessage
                      : `使用${biometric.label}解锁`
                  }
                  icon={biometricIcon}
                  loading={busy}
                  onPress={() => {
                    void unlockWithBiometrics().then((ok) => {
                      if (ok) triggerSuccessHaptic();
                    });
                  }}
                />
                <View style={styles.dividerRow}>
                  <View
                    style={[
                      styles.dividerLine,
                      { backgroundColor: colors.separator },
                    ]}
                  />
                  <ThemedText variant="caption">或使用主密码</ThemedText>
                  <View
                    style={[
                      styles.dividerLine,
                      { backgroundColor: colors.separator },
                    ]}
                  />
                </View>
              </View>
            ) : null}

            <FormField
              label="主密码"
              value={masterPassword}
              onChangeText={setMasterPassword}
              placeholder="输入你的主密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={() => void handleUnlock()}
            />

            {biometric.available && !biometricEnabled ? (
              <Host matchContents colorScheme={scheme}>
                <Switch
                  label={`解锁后开启${biometric.label}快速解锁`}
                  value={enableBiometricOnUnlock}
                  onValueChange={(next) => {
                    triggerSelectionHaptic();
                    setEnableBiometricOnUnlock(next);
                  }}
                />
              </Host>
            ) : null}

            <ActionButton
              title={
                busy && busyMessage
                  ? busyMessage
                  : canUseBiometrics
                    ? "使用主密码解锁"
                    : "解锁密码库"
              }
              variant={canUseBiometrics ? "secondary" : "primary"}
              icon="lock.open.fill"
              loading={busy}
              disabled={!masterPassword}
              onPress={() => void handleUnlock()}
            />
          </GlassSurface>
        ) : null}

        {vault.kind === "absent" ? (
          <GlassSurface cornerRadius={radius.lg} style={styles.formCard}>
            <ThemedText variant="title3">初始化新密码库</ThemedText>
            <ThemedText variant="footnote">
              该账户尚未创建密码库。请设置至少 12
              位高强度主密码（与账户登录密码分开）。
            </ThemedText>
            <FormField
              label="设置主密码"
              value={masterPassword}
              onChangeText={setMasterPassword}
              placeholder="至少 12 位主密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <FormField
              label="确认主密码"
              value={confirmMaster}
              onChangeText={setConfirmMaster}
              placeholder="再次输入主密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <ActionButton
              title={busy && busyMessage ? busyMessage : "生成恢复密钥"}
              icon="key.fill"
              loading={busy}
              disabled={!masterPassword || !confirmMaster}
              onPress={() => void handlePrepareSetup()}
            />
          </GlassSurface>
        ) : null}

        {vault.kind === "recovery" ? (
          <GlassSurface cornerRadius={radius.lg} style={styles.formCard}>
            <ThemedText variant="title3">保存恢复密钥</ThemedText>
            <ThemedText variant="footnote">
              忘记主密码时只能凭此恢复密钥找回密码库。请立即离线妥善保存，再输入后
              8 位确认创建。
            </ThemedText>

            <View
              style={[
                styles.recoveryBox,
                {
                  backgroundColor: colors.secondarySystemBackground,
                  borderColor: brand.hairline,
                },
              ]}
            >
              <ThemedText variant="mono" selectable>
                {vault.recoveryKey}
              </ThemedText>
              <ActionButton
                title="复制恢复密钥"
                variant="secondary"
                size="sm"
                icon="doc.on.doc"
                onPress={() => void copySecret(vault.recoveryKey, "恢复密钥")}
              />
            </View>

            <FormField
              label="输入恢复密钥后 8 位确认"
              value={recoverySuffix}
              onChangeText={setRecoverySuffix}
              placeholder="输入最后 8 个字符"
              autoCapitalize="none"
              autoCorrect={false}
              mono
            />

            {vault.write === "unknown" ? (
              <ActionButton
                title="核对并重试建库"
                icon="arrow.clockwise"
                loading={busy}
                onPress={() => void reconcile(true)}
              />
            ) : (
              <ActionButton
                title={busy && busyMessage ? busyMessage : "确认已保存并创建"}
                icon="checkmark.shield.fill"
                loading={busy}
                disabled={recoverySuffix.trim().length !== 8}
                onPress={() => void handleConfirmSetup()}
              />
            )}
          </GlassSurface>
        ) : null}

        <View style={styles.footerActions}>
          <ActionButton
            title="网络诊断"
            variant="ghost"
            size="sm"
            icon="network"
            onPress={() => router.push("/diagnostics")}
          />
          <ActionButton
            title="退出登录"
            variant="ghost"
            size="sm"
            icon="rectangle.portrait.and.arrow.right"
            disabled={busy}
            onPress={() => void signOut()}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  accountCard: {
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderCurve: "continuous",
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
  formCard: {
    padding: spacing.md,
    gap: spacing.md,
  },
  biometricGroup: {
    gap: spacing.smMd,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  recoveryBox: {
    borderWidth: 1,
    borderRadius: radius.md,
    borderCurve: "continuous",
    padding: spacing.md,
    gap: spacing.smMd,
  },
  footerActions: {
    flexDirection: "row",
    justifyContent: "center",
    gap: spacing.md,
  },
});
