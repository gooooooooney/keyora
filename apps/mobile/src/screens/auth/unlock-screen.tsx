import { Host, Switch } from "@expo/ui";
import { router } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import Animated, {
  FadeInDown,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useMobileSession } from "@/session/use-mobile-session";
import {
  colors,
  EASE_OUT,
  motion,
  radius,
  shadows,
  spacing,
  type,
  useBrandColors,
} from "@/theme";

const HERO_ENTER = FadeInDown.duration(motion.base).easing(EASE_OUT);

export function UnlockScreen() {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const reducedMotion = useReducedMotion();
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
  const [showMaster, setShowMaster] = useState(false);
  const [enableBiometricOnUnlock, setEnableBiometricOnUnlock] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const autoPromptedRef = useRef(false);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);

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
    if (!masterPassword || busy) return;
    Keyboard.dismiss();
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
    if (busy) return;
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
    Keyboard.dismiss();
    await prepareSetup(secret);
  }

  async function handleConfirmSetup() {
    if (busy) return;
    setLocalError(null);
    Keyboard.dismiss();
    await confirmSetup(recoverySuffix);
  }

  const biometricIcon = biometric.hasFace ? "faceid" : "touchid";

  const heroTitle =
    vault.kind === "absent"
      ? "初始化密码库"
      : vault.kind === "recovery"
        ? "保存恢复密钥"
        : "密码库已锁定";

  const heroIcon =
    vault.kind === "absent"
      ? "lock.shield.fill"
      : vault.kind === "recovery"
        ? "key.fill"
        : "lock.fill";

  const primaryDock = (() => {
    if (vault.kind === "locked") {
      return (
        <View style={styles.dockStack}>
          {masterPassword ? (
            <ActionButton
              title={busy && busyMessage ? busyMessage : "使用主密码解锁"}
              icon="lock.open.fill"
              loading={busy}
              onPress={() => void handleUnlock()}
            />
          ) : canUseBiometrics ? (
            <ActionButton
              title={
                busy && busyMessage ? busyMessage : `使用${biometric.label}解锁`
              }
              icon={biometricIcon}
              loading={busy}
              onPress={() => {
                void unlockWithBiometrics().then((ok) => {
                  if (ok) triggerSuccessHaptic();
                });
              }}
            />
          ) : (
            <ActionButton
              title={busy && busyMessage ? busyMessage : "解锁密码库"}
              icon="lock.open.fill"
              loading={busy}
              disabled={!masterPassword}
              onPress={() => void handleUnlock()}
            />
          )}
        </View>
      );
    }

    if (vault.kind === "absent") {
      return (
        <ActionButton
          title={busy && busyMessage ? busyMessage : "生成恢复密钥"}
          icon="key.fill"
          loading={busy}
          disabled={!masterPassword || !confirmMaster}
          onPress={() => void handlePrepareSetup()}
        />
      );
    }

    if (vault.kind === "recovery") {
      return vault.write === "unknown" ? (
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
      );
    }

    return null;
  })();

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.groupedBackground,
          paddingTop: insets.top,
        },
      ]}
    >
      <View style={styles.topBar}>
        <View
          style={[
            styles.accountPill,
            {
              backgroundColor: colors.secondaryGroupedBackground,
              borderColor: brand.hairline,
            },
          ]}
        >
          <SymbolIcon
            name="person.crop.circle"
            size={15}
            color={colors.secondaryLabel}
          />
          <ThemedText variant="caption" numberOfLines={1}>
            {account?.user.email ?? "Keyora 账户"}
          </ThemedText>
        </View>

        <View style={styles.topActions}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="网络诊断"
            onPress={() => router.push("/diagnostics")}
            style={[
              styles.topIconBtn,
              {
                backgroundColor: colors.secondaryGroupedBackground,
                borderColor: brand.hairline,
              },
            ]}
          >
            <SymbolIcon name="network" size={16} color={colors.label} />
          </PressableScale>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="退出登录"
            disabled={busy}
            onPress={() => void signOut()}
            style={[
              styles.topIconBtn,
              {
                backgroundColor: colors.secondaryGroupedBackground,
                borderColor: brand.hairline,
              },
            ]}
          >
            <SymbolIcon
              name="rectangle.portrait.and.arrow.right"
              size={16}
              color={colors.label}
            />
          </PressableScale>
        </View>
      </View>

      <KeyboardAvoidingView
        behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.scrollContent}
        >
          <Animated.View
            entering={reducedMotion ? undefined : HERO_ENTER}
            style={styles.hero}
          >
            <View
              style={[
                styles.emblem,
                {
                  backgroundColor: brand.accent,
                  boxShadow: shadows.raised,
                },
              ]}
            >
              <SymbolIcon
                name={heroIcon}
                size={26}
                color={brand.accentContrast}
                weight="semibold"
              />
            </View>
            <ThemedText variant="title" style={styles.heroTitle}>
              {heroTitle}
            </ThemedText>
            <ThemedText variant="footnote" style={styles.heroSubtitle}>
              {vault.kind === "absent"
                ? "请设置至少 12 位高强度主密码，与登录密码分开。"
                : vault.kind === "recovery"
                  ? "忘记主密码时仅能凭此恢复密钥找回，请离线妥善保存。"
                  : "主密码仅在本机派生解密密钥，绝不离开你的设备。"}
            </ThemedText>
          </Animated.View>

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
            <View style={styles.formStack}>
              <View
                style={[
                  styles.groupedForm,
                  {
                    backgroundColor: colors.secondaryGroupedBackground,
                    borderColor: brand.hairline,
                    boxShadow: shadows.card,
                  },
                ]}
              >
                <View style={styles.inputRow}>
                  <SymbolIcon
                    name="key"
                    size={17}
                    color={colors.secondaryLabel}
                  />
                  <TextInput
                    value={masterPassword}
                    onChangeText={setMasterPassword}
                    placeholder="输入主密码解锁"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    secureTextEntry={!showMaster}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="go"
                    onSubmitEditing={() => void handleUnlock()}
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={
                      showMaster ? "隐藏主密码" : "显示主密码"
                    }
                    onPress={() => setShowMaster((prev) => !prev)}
                    style={styles.inlineIconBtn}
                  >
                    <SymbolIcon
                      name={showMaster ? "eye.slash" : "eye"}
                      size={17}
                      color={colors.secondaryLabel}
                    />
                  </PressableScale>
                  {canUseBiometrics ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`使用${biometric.label}解锁`}
                      onPress={() => {
                        void unlockWithBiometrics().then((ok) => {
                          if (ok) triggerSuccessHaptic();
                        });
                      }}
                      style={styles.inlineIconBtn}
                    >
                      <SymbolIcon
                        name={biometricIcon}
                        size={19}
                        color={colors.tint}
                      />
                    </PressableScale>
                  ) : null}
                </View>

                {biometric.available && !biometricEnabled ? (
                  <>
                    <View
                      style={[
                        styles.hairline,
                        { backgroundColor: colors.separator },
                      ]}
                    />
                    <View style={styles.switchRow}>
                      <Host
                        matchContents={{ vertical: true }}
                        colorScheme={scheme}
                        style={styles.fullWidthHost}
                      >
                        <Switch
                          label={`解锁后开启${biometric.label}快速解锁`}
                          value={enableBiometricOnUnlock}
                          onValueChange={(next) => {
                            triggerSelectionHaptic();
                            setEnableBiometricOnUnlock(next);
                          }}
                        />
                      </Host>
                    </View>
                  </>
                ) : null}
              </View>
            </View>
          ) : null}

          {vault.kind === "absent" ? (
            <View style={styles.formStack}>
              <View
                style={[
                  styles.groupedForm,
                  {
                    backgroundColor: colors.secondaryGroupedBackground,
                    borderColor: brand.hairline,
                    boxShadow: shadows.card,
                  },
                ]}
              >
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.setupLabel}>
                    主密码
                  </ThemedText>
                  <TextInput
                    value={masterPassword}
                    onChangeText={setMasterPassword}
                    placeholder="至少 12 位字符"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    secureTextEntry={!showMaster}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                    onSubmitEditing={() => confirmRef.current?.focus()}
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={
                      showMaster ? "隐藏主密码" : "显示主密码"
                    }
                    onPress={() => setShowMaster((prev) => !prev)}
                    style={styles.inlineIconBtn}
                  >
                    <SymbolIcon
                      name={showMaster ? "eye.slash" : "eye"}
                      size={17}
                      color={colors.secondaryLabel}
                    />
                  </PressableScale>
                </View>
                <View
                  style={[
                    styles.hairline,
                    { backgroundColor: colors.separator },
                  ]}
                />
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.setupLabel}>
                    确认
                  </ThemedText>
                  <TextInput
                    ref={confirmRef}
                    value={confirmMaster}
                    onChangeText={setConfirmMaster}
                    placeholder="再次输入主密码"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    secureTextEntry={!showMaster}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={() => void handlePrepareSetup()}
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                </View>
              </View>

              <ThemedText variant="caption" style={styles.strengthHint}>
                当前长度：{masterPassword.length} / 12 位
              </ThemedText>
            </View>
          ) : null}

          {vault.kind === "recovery" ? (
            <View style={styles.formStack}>
              <View
                style={[
                  styles.recoveryCard,
                  {
                    backgroundColor: colors.secondaryGroupedBackground,
                    borderColor: brand.hairline,
                    boxShadow: shadows.card,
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

              <View
                style={[
                  styles.groupedForm,
                  {
                    backgroundColor: colors.secondaryGroupedBackground,
                    borderColor: brand.hairline,
                    boxShadow: shadows.card,
                  },
                ]}
              >
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.setupLabel}>
                    后 8 位
                  </ThemedText>
                  <TextInput
                    value={recoverySuffix}
                    onChangeText={setRecoverySuffix}
                    placeholder="输入恢复密钥最后 8 位确认"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={() => void handleConfirmSetup()}
                    style={[
                      styles.rowInput,
                      type.mono,
                      { color: colors.label },
                    ]}
                  />
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {primaryDock ? (
          <View
            style={[
              styles.bottomDock,
              {
                backgroundColor: colors.groupedBackground,
                borderTopColor: brand.hairline,
                paddingBottom: keyboardOpen
                  ? spacing.smMd
                  : Math.max(insets.bottom, spacing.md),
              },
            ]}
          >
            {primaryDock}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  accountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.smMd,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    maxWidth: "68%",
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  topIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  hero: {
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  emblem: {
    width: 64,
    height: 64,
    borderRadius: radius.xl,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  heroTitle: {
    textAlign: "center",
  },
  heroSubtitle: {
    textAlign: "center",
    maxWidth: 300,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  formStack: {
    gap: spacing.smMd,
  },
  groupedForm: {
    borderRadius: radius.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    overflow: "hidden",
  },
  inputRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    gap: spacing.smMd,
  },
  setupLabel: {
    width: 52,
    color: colors.label,
    fontWeight: "500",
  },
  rowInput: {
    flex: 1,
    paddingVertical: spacing.smMd,
  },
  inlineIconBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md,
  },
  switchRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smMd,
  },
  fullWidthHost: {
    width: "100%",
  },
  strengthHint: {
    paddingHorizontal: spacing.xs,
    fontVariant: ["tabular-nums"],
  },
  recoveryCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: "continuous",
    padding: spacing.md,
    gap: spacing.smMd,
  },
  bottomDock: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dockStack: {
    gap: spacing.sm,
  },
});
