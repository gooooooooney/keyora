import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { FormField } from "@/components/form-field";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import {
  SendCodeButton,
  useResendCooldown,
} from "@/components/send-code-button";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, radius, spacing, useBrandColors } from "@/theme";

type PasswordMode = "password" | "otp";

const PASSWORD_MODES: { value: PasswordMode; label: string }[] = [
  { value: "password", label: "使用当前密码修改" },
  { value: "otp", label: "通过邮箱验证码设置/重置" },
];

function ModeSwitch({
  mode,
  onChange,
}: {
  mode: PasswordMode;
  onChange: (mode: PasswordMode) => void;
}) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel="登录密码修改方式"
      style={[styles.modeSwitch, { backgroundColor: colors.systemFill }]}
    >
      {PASSWORD_MODES.map((option) => {
        const active = mode === option.value;
        return (
          <PressableScale
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            onPress={() => {
              triggerSelectionHaptic();
              onChange(option.value);
            }}
            style={[
              styles.modeOption,
              active && { backgroundColor: colors.secondaryGroupedBackground },
            ]}
          >
            <ThemedText
              variant="footnote"
              style={{
                color: active ? colors.label : colors.secondaryLabel,
                fontWeight: active ? "600" : "400",
              }}
            >
              {option.label}
            </ThemedText>
          </PressableScale>
        );
      })}
    </View>
  );
}

export function AccountSecurityScreen() {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const { brand } = useBrandColors();
  const {
    account,
    serverUrl,
    sendOtp,
    sendAccountEmailVerificationOtp,
    verifyAccountEmail,
    changeLoginPassword,
    resetAccountPasswordWithOtp,
  } = useMobileSession();

  const email = account?.user.email ?? "";
  const emailVerified = account?.user.emailVerified ?? false;

  // 区块 1：邮箱验证
  const [verificationOtp, setVerificationOtp] = useState("");
  const [verifySending, setVerifySending] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const verifyCooldown = useResendCooldown();

  // 区块 2：登录密码
  const [passwordMode, setPasswordMode] = useState<PasswordMode>("password");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [resetOtp, setResetOtp] = useState("");
  const [otpNewPassword, setOtpNewPassword] = useState("");
  const [otpConfirmPassword, setOtpConfirmPassword] = useState("");
  const [otpSendBusy, setOtpSendBusy] = useState(false);
  const [otpResetBusy, setOtpResetBusy] = useState(false);
  const resetCooldown = useResendCooldown();

  const mismatch =
    confirmPassword.length > 0 && confirmPassword !== newPassword;
  const otpMismatch =
    otpConfirmPassword.length > 0 && otpConfirmPassword !== otpNewPassword;

  async function handleSendVerificationOtp() {
    if (verifySending || !email) return;
    setVerifySending(true);
    try {
      const ok = await sendAccountEmailVerificationOtp();
      if (ok) {
        verifyCooldown.start();
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      setVerifySending(false);
    }
  }

  async function handleVerifyEmail() {
    if (verificationOtp.length !== 6 || verifyBusy) return;
    setVerifyBusy(true);
    try {
      const ok = await verifyAccountEmail(verificationOtp);
      if (ok) {
        setVerificationOtp("");
        verifyCooldown.reset();
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleChangePassword() {
    if (passwordBusy || !currentPassword || newPassword.length < 12 || mismatch)
      return;
    setPasswordBusy(true);
    try {
      const ok = await changeLoginPassword(currentPassword, newPassword);
      if (ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      setPasswordBusy(false);
    }
  }

  async function handleSendResetOtp() {
    if (otpSendBusy || !email) return;
    setOtpSendBusy(true);
    try {
      const ok = await sendOtp(serverUrl, email, "forget-password");
      if (ok) {
        resetCooldown.start();
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      setOtpSendBusy(false);
    }
  }

  async function handleResetPasswordWithOtp() {
    if (
      otpResetBusy ||
      resetOtp.length !== 6 ||
      otpNewPassword.length < 12 ||
      otpMismatch
    )
      return;
    setOtpResetBusy(true);
    try {
      const ok = await resetAccountPasswordWithOtp(resetOtp, otpNewPassword);
      if (ok) {
        setResetOtp("");
        setOtpNewPassword("");
        setOtpConfirmPassword("");
        resetCooldown.reset();
        triggerSuccessHaptic();
        // 全部会话已被撤销，store 已切回登录页；关闭表单弹窗兜底。
        if (router.canDismiss()) router.dismiss();
      } else {
        triggerErrorHaptic();
      }
    } finally {
      setOtpResetBusy(false);
    }
  }

  const sheetBg =
    process.env.EXPO_OS === "ios" ? "transparent" : colors.groupedBackground;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: sheetBg }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <ThemedText variant="title">邮箱验证与登录密码</ThemedText>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="关闭账户安全设置"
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

      <GlassSurface cornerRadius={radius.lg} style={styles.card}>
        <View style={styles.sectionTitle}>
          <ThemedText variant="headline">邮箱验证</ThemedText>
          <View
            accessibilityLabel={emailVerified ? "邮箱已验证" : "邮箱未验证"}
            style={[
              styles.badge,
              {
                backgroundColor: emailVerified
                  ? brand.successSoft
                  : colors.systemFill,
              },
            ]}
          >
            <ThemedText
              variant="caption"
              style={{
                color: emailVerified ? colors.success : colors.secondaryLabel,
                fontWeight: "600",
              }}
            >
              {emailVerified ? "已验证" : "未验证"}
            </ThemedText>
          </View>
        </View>
        <ThemedText variant="footnote" selectable>
          {email || "未登录"}
        </ThemedText>
        {emailVerified ? (
          <ThemedText variant="footnote" style={styles.note}>
            该邮箱已完成验证，可用于验证码登录、密码重置及接收安全提醒。
          </ThemedText>
        ) : (
          <>
            <ThemedText variant="footnote" style={styles.note}>
              输入邮箱收到的 6 位验证码完成验证，验证码 10 分钟内有效。
            </ThemedText>
            <FormField
              label="验证码"
              value={verificationOtp}
              onChangeText={(value) =>
                setVerificationOtp(value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="6 位数字验证码"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              maxLength={6}
              autoCorrect={false}
              rightSlot={
                <SendCodeButton
                  label="发送验证码"
                  sending={verifySending}
                  secondsLeft={verifyCooldown.secondsLeft}
                  disabled={!email}
                  onPress={() => void handleSendVerificationOtp()}
                />
              }
              mono
            />
            <ActionButton
              title={verifyBusy ? "正在验证…" : "完成验证"}
              icon="checkmark.shield.fill"
              variant="secondary"
              loading={verifyBusy}
              disabled={verificationOtp.length !== 6}
              onPress={() => void handleVerifyEmail()}
            />
          </>
        )}
      </GlassSurface>

      <GlassSurface cornerRadius={radius.lg} style={styles.card}>
        <View style={styles.sectionTitle}>
          <ThemedText variant="headline">登录密码</ThemedText>
        </View>
        <ThemedText variant="footnote" style={styles.note}>
          登录密码与密码库主密码相互独立，修改登录密码不会影响密码库内容；重置成功后所有设备需重新登录。
        </ThemedText>

        <ModeSwitch mode={passwordMode} onChange={setPasswordMode} />

        {passwordMode === "password" ? (
          <>
            <FormField
              label="当前登录密码"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              placeholder="输入当前登录密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
            />
            <FormField
              label="新登录密码"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="至少 12 个字符"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              helper="至少 12 个字符。修改成功后，其他设备的会话会退出。"
            />
            <FormField
              label="确认新登录密码"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="再次输入新登录密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              helper={mismatch ? "两次输入的新密码不一致。" : undefined}
            />
            <ActionButton
              title={passwordBusy ? "正在更新…" : "更新登录密码"}
              icon="key.fill"
              loading={passwordBusy}
              disabled={!currentPassword || newPassword.length < 12 || mismatch}
              onPress={() => void handleChangePassword()}
            />
          </>
        ) : (
          <>
            <FormField
              label="账户邮箱"
              value={email}
              editable={false}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
            <FormField
              label="验证码"
              value={resetOtp}
              onChangeText={(value) =>
                setResetOtp(value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="6 位数字验证码"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              maxLength={6}
              autoCorrect={false}
              rightSlot={
                <SendCodeButton
                  label="发送重置验证码"
                  sending={otpSendBusy}
                  secondsLeft={resetCooldown.secondsLeft}
                  disabled={!email}
                  onPress={() => void handleSendResetOtp()}
                />
              }
              mono
            />
            <FormField
              label="新登录密码"
              value={otpNewPassword}
              onChangeText={setOtpNewPassword}
              placeholder="至少 12 个字符"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              helper="至少 12 个字符。适用于首次通过邮箱验证码免密登录、尚未设置登录密码的账户。"
            />
            <FormField
              label="确认新登录密码"
              value={otpConfirmPassword}
              onChangeText={setOtpConfirmPassword}
              placeholder="再次输入新登录密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              helper={otpMismatch ? "两次输入的新密码不一致。" : undefined}
            />
            <ActionButton
              title={otpResetBusy ? "正在重置…" : "重置登录密码"}
              icon="key.fill"
              loading={otpResetBusy}
              disabled={
                resetOtp.length !== 6 ||
                otpNewPassword.length < 12 ||
                otpMismatch
              }
              onPress={() => void handleResetPasswordWithOtp()}
            />
          </>
        )}
      </GlassSurface>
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
    gap: spacing.md,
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
  card: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  sectionTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  note: {
    color: colors.secondaryLabel,
  },
  modeSwitch: {
    flexDirection: "row",
    padding: 2,
    borderRadius: radius.full,
    gap: 2,
  },
  modeOption: {
    flex: 1,
    minHeight: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
});
