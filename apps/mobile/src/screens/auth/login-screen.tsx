import { router } from "expo-router";
import {
  type ComponentRef,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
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
import { AmbientBackdrop } from "@/components/ambient-backdrop";
import { CryptoStatusBar } from "@/components/crypto-status-bar";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { SegmentedControl } from "@/components/segmented-control";
import {
  SendCodeButton,
  useResendCooldown,
} from "@/components/send-code-button";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { VaultEmblem } from "@/components/vault-emblem";
import { testServerHealth } from "@/debug/network-log";
import {
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useMobileSession } from "@/session/use-mobile-session";
import { normalizeServerUrl } from "@/storage/secure";
import {
  colors,
  EASE_OUT,
  motion,
  radius,
  spacing,
  type,
  useBrandColors,
} from "@/theme";
import appConfig from "../../../app.json";

const HERO_ENTER = FadeInDown.duration(motion.base).easing(EASE_OUT);

type LoginMode = "password" | "otp";
type LoginView = LoginMode | "forgot";

function SecureInputRow({
  inputRef,
  label,
  value,
  onChange,
  placeholder,
  contentType,
  returnKeyType = "done",
  onSubmit,
}: {
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  contentType: "password" | "newPassword";
  returnKeyType?: "done" | "go" | "next";
  onSubmit?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const isIOS = process.env.EXPO_OS === "ios";
  return (
    <View style={styles.inputRow}>
      <ThemedText variant="subhead" style={styles.rowLabel}>
        {label}
      </ThemedText>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.tertiaryLabel as string}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={isIOS ? contentType : undefined}
        autoComplete={
          isIOS
            ? undefined
            : contentType === "newPassword"
              ? "new-password"
              : "current-password"
        }
        returnKeyType={returnKeyType}
        onSubmitEditing={() => onSubmit?.()}
        style={[styles.rowInput, type.callout, { color: colors.label }]}
      />
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={visible ? "隐藏密码" : "显示密码"}
        onPress={() => setVisible((previous) => !previous)}
        style={styles.inlineIconBtn}
      >
        <SymbolIcon
          name={visible ? "eye.slash" : "eye"}
          size={17}
          color={colors.secondaryLabel}
        />
      </PressableScale>
    </View>
  );
}

export function LoginScreen() {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const reducedMotion = useReducedMotion();
  const {
    serverUrl: savedUrl,
    themeMode,
    busy,
    busyMessage,
    signIn,
    sendOtp,
    signInWithOtp,
    resetPasswordWithOtp,
  } = useMobileSession();
  const { brand, scheme } = useBrandColors(themeMode);

  const defaultOrigin =
    typeof appConfig.expo?.extra?.apiOrigin === "string"
      ? appConfig.expo.extra.apiOrigin
      : "";

  const [view, setView] = useState<LoginView>("password");
  const [serverUrl, setServerUrl] = useState(savedUrl || defaultOrigin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [editingServer, setEditingServer] = useState(
    !savedUrl && !defaultOrigin,
  );
  const [testing, setTesting] = useState(false);
  const [healthBanner, setHealthBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const loginCooldown = useResendCooldown();
  const resetCooldown = useResendCooldown();

  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const otpRef = useRef<ComponentRef<typeof TextInput>>(null);
  const newPasswordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (savedUrl) setServerUrl(savedUrl);
  }, [savedUrl]);

  const isIOS = process.env.EXPO_OS === "ios";
  const trimmedEmail = email.trim();

  function switchView(next: LoginView) {
    if (next === view) return;
    triggerSelectionHaptic();
    setView(next);
    setOtpCode("");
    setNewPassword("");
    setConfirmPassword("");
    loginCooldown.reset();
    resetCooldown.reset();
  }

  const canSubmitPassword = Boolean(
    serverUrl.trim() && trimmedEmail && password,
  );
  const canSubmitOtp = Boolean(
    serverUrl.trim() && trimmedEmail && otpCode.length === 6,
  );
  const passwordMismatch =
    confirmPassword.length > 0 && confirmPassword !== newPassword;
  const canSubmitReset = Boolean(
    serverUrl.trim() &&
      trimmedEmail &&
      otpCode.length === 6 &&
      newPassword.length >= 12 &&
      !passwordMismatch,
  );
  const canSendOtp = Boolean(trimmedEmail);

  async function handleSubmit() {
    if (!canSubmitPassword || busy) return;
    Keyboard.dismiss();
    setHealthBanner(null);
    await signIn(serverUrl, email, password);
  }

  async function handleOtpSubmit() {
    if (!canSubmitOtp || busy) return;
    Keyboard.dismiss();
    setHealthBanner(null);
    await signInWithOtp(serverUrl, trimmedEmail, otpCode);
  }

  async function handleResetSubmit() {
    if (!canSubmitReset || busy) return;
    Keyboard.dismiss();
    setHealthBanner(null);
    const ok = await resetPasswordWithOtp(
      serverUrl,
      trimmedEmail,
      otpCode,
      newPassword,
    );
    if (ok) {
      triggerSuccessHaptic();
      setPassword("");
      setOtpCode("");
      setNewPassword("");
      setConfirmPassword("");
      resetCooldown.reset();
      setView("password");
    } else {
      triggerErrorHaptic();
    }
  }

  async function handleSendOtp(purpose: "sign-in" | "forget-password") {
    if (!canSendOtp || otpSending || resetSending) return;
    const isReset = purpose === "forget-password";
    if (isReset) setResetSending(true);
    else setOtpSending(true);
    try {
      const ok = await sendOtp(serverUrl, trimmedEmail, purpose);
      if (ok) {
        if (isReset) resetCooldown.start();
        else loginCooldown.start();
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      if (isReset) setResetSending(false);
      else setOtpSending(false);
    }
  }

  async function handleQuickHealthTest() {
    if (!serverUrl.trim() || testing) return;
    setTesting(true);
    setHealthBanner(null);
    try {
      const normalized = normalizeServerUrl(serverUrl);
      const result = await testServerHealth(normalized);
      setHealthBanner({ ok: result.ok, message: result.detail });
      if (result.ok) {
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      setHealthBanner({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  }

  const displayHost = serverUrl
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  const modeOptions: { value: LoginMode; label: string }[] = [
    { value: "password", label: "密码登录" },
    { value: "otp", label: "验证码登录" },
  ];

  const busyTitle = busy && busyMessage ? busyMessage : null;
  const actionTitle =
    view === "forgot"
      ? (busyTitle ?? "重置登录密码")
      : view === "otp"
        ? (busyTitle ?? "使用验证码登录")
        : (busyTitle ?? "继续登录");
  const actionDisabled =
    view === "forgot"
      ? !canSubmitReset
      : view === "otp"
        ? !canSubmitOtp
        : !canSubmitPassword;
  const actionPress =
    view === "forgot"
      ? () => void handleResetSubmit()
      : view === "otp"
        ? () => void handleOtpSubmit()
        : () => void handleSubmit();
  const viewNote =
    view === "forgot"
      ? "仅重置登录密码，不会更改密码库主密码；重置成功后所有设备需重新登录。"
      : view === "otp"
        ? "受邀用户首次登录可直接使用邮箱验证码。"
        : "登录后需再输入主密码在本地派生密钥，服务端始终仅保存密文。";

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: brand.stageBackground,
          paddingTop: insets.top,
        },
      ]}
    >
      <AmbientBackdrop variant="stage" themeMode={themeMode} />

      <View style={styles.topBar}>
        <GlassSurface
          interactive
          accentBorder
          cornerRadius={radius.full}
          style={styles.topPillSurface}
        >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="测试服务器连接"
            onPress={() => void handleQuickHealthTest()}
            disabled={!serverUrl.trim() || testing}
            style={styles.topPill}
          >
            {testing ? (
              <ActivityIndicator size="small" color={brand.techCyan} />
            ) : (
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: healthBanner
                      ? healthBanner.ok
                        ? colors.success
                        : colors.destructive
                      : brand.liveDot,
                  },
                ]}
              />
            )}
            <SymbolIcon
              name="antenna.radiowaves.left.and.right"
              size={13}
              color={brand.techCyan}
            />
            <ThemedText
              variant="telemetry"
              numberOfLines={1}
              style={{ color: colors.label, letterSpacing: 0.2 }}
            >
              {displayHost || "配置服务器"}
            </ThemedText>
          </PressableScale>
        </GlassSurface>

        <View style={styles.topActions}>
          <GlassSurface interactive accentBorder cornerRadius={radius.full}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={
                editingServer ? "收起服务器设置" : "修改服务器地址"
              }
              onPress={() => setEditingServer((previous) => !previous)}
              style={styles.topIconBtn}
            >
              <SymbolIcon
                name="server.rack"
                size={15}
                color={editingServer ? brand.techCyan : colors.label}
              />
            </PressableScale>
          </GlassSurface>

          <GlassSurface interactive accentBorder cornerRadius={radius.full}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="网络诊断"
              onPress={() => router.push("/diagnostics")}
              style={styles.topIconBtn}
            >
              <SymbolIcon name="network" size={15} color={colors.label} />
            </PressableScale>
          </GlassSurface>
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
            <VaultEmblem
              icon={view === "forgot" ? "lock.shield.fill" : "key.fill"}
              size={72}
              iconSize={30}
              themeMode={themeMode}
            />
            <ThemedText variant="largeTitle" style={styles.heroTitle}>
              Keyora
            </ThemedText>
            <ThemedText variant="subhead" style={styles.heroSubtitle}>
              端到端加密的个人密码库
            </ThemedText>
            <View style={styles.telemetryWrap}>
              <CryptoStatusBar
                label="E2EE · AES-256-GCM · ARGON2ID"
                themeMode={themeMode}
              />
            </View>
          </Animated.View>

          {healthBanner ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.banner,
                {
                  backgroundColor: healthBanner.ok
                    ? brand.successSoft
                    : brand.destructiveSoft,
                },
              ]}
            >
              <SymbolIcon
                name={
                  healthBanner.ok
                    ? "checkmark.circle.fill"
                    : "exclamationmark.circle.fill"
                }
                size={16}
                color={healthBanner.ok ? colors.success : colors.destructive}
              />
              <ThemedText
                variant="footnote"
                selectable
                style={{
                  flex: 1,
                  color: healthBanner.ok ? colors.success : colors.destructive,
                }}
              >
                {healthBanner.message}
              </ThemedText>
            </View>
          ) : null}

          {view !== "forgot" ? (
            <SegmentedControl
              accessibilityLabel="登录方式"
              options={modeOptions}
              value={view}
              onChange={switchView}
              colorScheme={scheme}
            />
          ) : null}

          <GlassSurface
            accentBorder
            cornerRadius={radius.xl}
            style={styles.groupedForm}
          >
            {editingServer ? (
              <>
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.rowLabel}>
                    服务器
                  </ThemedText>
                  <TextInput
                    value={serverUrl}
                    onChangeText={setServerUrl}
                    placeholder="https://keyora.gooney.app"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => emailRef.current?.focus()}
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                </View>
                <View
                  style={[
                    styles.hairline,
                    { backgroundColor: colors.separator },
                  ]}
                />
              </>
            ) : null}

            <View style={styles.inputRow}>
              <ThemedText variant="subhead" style={styles.rowLabel}>
                邮箱
              </ThemedText>
              <TextInput
                ref={emailRef}
                value={email}
                onChangeText={setEmail}
                placeholder="name@example.com"
                placeholderTextColor={colors.tertiaryLabel as string}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={isIOS ? "default" : "email-address"}
                textContentType={isIOS ? "username" : undefined}
                autoComplete={isIOS ? undefined : "username"}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() =>
                  view === "password"
                    ? passwordRef.current?.focus()
                    : otpRef.current?.focus()
                }
                style={[styles.rowInput, type.callout, { color: colors.label }]}
              />
            </View>

            <View
              style={[styles.hairline, { backgroundColor: colors.separator }]}
            />

            {view === "password" ? (
              <SecureInputRow
                inputRef={passwordRef}
                label="密码"
                value={password}
                onChange={setPassword}
                placeholder="输入账户登录密码"
                contentType="password"
                returnKeyType="go"
                onSubmit={() => void handleSubmit()}
              />
            ) : (
              <>
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.rowLabel}>
                    验证码
                  </ThemedText>
                  <TextInput
                    ref={otpRef}
                    value={otpCode}
                    onChangeText={(value) =>
                      setOtpCode(value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="6 位数字验证码"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    maxLength={6}
                    returnKeyType={view === "forgot" ? "next" : "go"}
                    submitBehavior="submit"
                    onSubmitEditing={() =>
                      view === "forgot"
                        ? newPasswordRef.current?.focus()
                        : void handleOtpSubmit()
                    }
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                  <SendCodeButton
                    label={view === "forgot" ? "发送重置验证码" : "发送验证码"}
                    sending={view === "forgot" ? resetSending : otpSending}
                    secondsLeft={
                      view === "forgot"
                        ? resetCooldown.secondsLeft
                        : loginCooldown.secondsLeft
                    }
                    disabled={!canSendOtp}
                    onPress={() =>
                      void handleSendOtp(
                        view === "forgot" ? "forget-password" : "sign-in",
                      )
                    }
                  />
                </View>

                {view === "forgot" ? (
                  <>
                    <View
                      style={[
                        styles.hairline,
                        { backgroundColor: colors.separator },
                      ]}
                    />
                    <SecureInputRow
                      inputRef={newPasswordRef}
                      label="新密码"
                      value={newPassword}
                      onChange={setNewPassword}
                      placeholder="至少 12 个字符"
                      contentType="newPassword"
                      returnKeyType="next"
                      onSubmit={() => confirmRef.current?.focus()}
                    />
                    <View
                      style={[
                        styles.hairline,
                        { backgroundColor: colors.separator },
                      ]}
                    />
                    <SecureInputRow
                      inputRef={confirmRef}
                      label="确认"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      placeholder="再次输入新登录密码"
                      contentType="newPassword"
                      returnKeyType="go"
                      onSubmit={() => void handleResetSubmit()}
                    />
                  </>
                ) : null}
              </>
            )}
          </GlassSurface>

          {view === "forgot" ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="返回登录"
              onPress={() => switchView("password")}
              style={styles.linkRow}
            >
              <ThemedText
                variant="footnote"
                style={{ color: colors.tint, fontWeight: "600" }}
              >
                返回登录
              </ThemedText>
            </PressableScale>
          ) : (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="忘记登录密码"
              onPress={() => switchView("forgot")}
              style={styles.linkRow}
            >
              <ThemedText
                variant="footnote"
                style={{ color: colors.tint, fontWeight: "600" }}
              >
                忘记登录密码？
              </ThemedText>
            </PressableScale>
          )}

          <ThemedText variant="footnote" style={styles.footnote}>
            {viewNote}
          </ThemedText>
          {view === "forgot" && passwordMismatch ? (
            <ThemedText
              variant="footnote"
              accessibilityRole="alert"
              style={[styles.footnote, { color: colors.destructive }]}
            >
              两次输入的新密码不一致。
            </ThemedText>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: brand.surfaceGlass,
              borderTopColor: brand.techBorder,
              paddingBottom: keyboardOpen
                ? spacing.smMd
                : Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <ActionButton
            title={actionTitle}
            icon={view === "forgot" ? "key.fill" : "lock.open.fill"}
            loading={busy}
            disabled={actionDisabled}
            onPress={actionPress}
          />
          {!keyboardOpen ? (
            <ThemedText variant="telemetry" style={styles.dockMeta}>
              ZERO-KNOWLEDGE VAULT · LOCAL KEY DERIVATION
            </ThemedText>
          ) : null}
        </View>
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
  topPillSurface: {
    maxWidth: "66%",
  },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.smMd,
    height: 34,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  topIconBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  hero: {
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  telemetryWrap: {
    marginTop: spacing.xs,
  },
  heroTitle: {
    textAlign: "center",
  },
  heroSubtitle: {
    textAlign: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  groupedForm: {
    paddingVertical: spacing.xs,
  },
  inputRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    gap: spacing.smMd,
  },
  rowLabel: {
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
  linkRow: {
    alignItems: "center",
    paddingVertical: spacing.xs,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md,
  },
  footnote: {
    textAlign: "center",
    paddingHorizontal: spacing.sm,
  },
  bottomDock: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  dockMeta: {
    textAlign: "center",
    opacity: 0.72,
  },
});
