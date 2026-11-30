import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { NetworkDiagnosticsModal } from "../components/NetworkDiagnosticsModal";
import { Banner, Button, TextField } from "../components/ui";
import { useMobileSession } from "../session/use-mobile-session";
import type { ColorPalette } from "../theme/tokens";

export function UnlockScreen({ palette }: { palette: ColorPalette }) {
  const {
    account,
    serverUrl,
    vault,
    busy,
    busyMessage,
    error,
    notice,
    biometric,
    biometricEnabled,
    unlock,
    unlockWithBiometrics,
    prepareSetup,
    confirmSetup,
    reconcile,
    copySecret,
    signOut,
    clearFeedback,
  } = useMobileSession();

  const [masterPassword, setMasterPassword] = useState("");
  const [confirmMaster, setConfirmMaster] = useState("");
  const [recoverySuffix, setRecoverySuffix] = useState("");
  const [enableBiometricOnUnlock, setEnableBiometricOnUnlock] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const [diagVisible, setDiagVisible] = useState(false);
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
      setLocalError("主密码长度至少为 12 位。");
      return;
    }
    if (masterPassword !== confirmMaster) {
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

  const biometricPriorityHint =
    biometric.hasFace && biometric.hasFingerprint
      ? "优先使用人脸识别，支持指纹回退，也可随时使用主密码。"
      : biometric.hasFace
        ? `优先使用${biometric.label}快速解锁，也支持主密码解锁。`
        : biometric.hasFingerprint
          ? `未检测到人脸识别，将使用${biometric.label}快速解锁，也支持主密码解锁。`
          : "主密码仅在本地设备派生解密密钥，绝不会发送到服务器。";

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: palette.background }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={[styles.brand, { color: palette.text }]}>Keyora</Text>
            <Text style={[styles.accountText, { color: palette.textMuted }]}>
              {account?.user.email}
            </Text>
          </View>

          {localError ? (
            <Banner
              message={localError}
              kind="error"
              palette={palette}
              onDismiss={() => setLocalError(null)}
            />
          ) : null}
          {error ? (
            <Banner
              message={error}
              kind="error"
              palette={palette}
              onDismiss={clearFeedback}
            />
          ) : null}
          {notice ? (
            <Banner
              message={notice}
              kind="notice"
              palette={palette}
              onDismiss={clearFeedback}
            />
          ) : null}

          {vault.kind === "locked" ? (
            <View style={styles.form}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                解锁密码库
              </Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>
                {biometricPriorityHint}
              </Text>

              {canUseBiometrics ? (
                <View style={styles.biometricBlock}>
                  <Button
                    label={
                      busy && busyMessage
                        ? busyMessage
                        : `使用${biometric.label}解锁`
                    }
                    onPress={() => void unlockWithBiometrics()}
                    loading={busy}
                    palette={palette}
                  />
                  <View style={styles.dividerRow}>
                    <View
                      style={[
                        styles.dividerLine,
                        { backgroundColor: palette.border },
                      ]}
                    />
                    <Text
                      style={[styles.dividerText, { color: palette.textMuted }]}
                    >
                      或使用主密码解锁
                    </Text>
                    <View
                      style={[
                        styles.dividerLine,
                        { backgroundColor: palette.border },
                      ]}
                    />
                  </View>
                </View>
              ) : null}

              <TextField
                label="主密码"
                value={masterPassword}
                onChangeText={setMasterPassword}
                placeholder="输入你的主密码"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={() => void handleUnlock()}
                palette={palette}
              />

              {biometric.available && !biometricEnabled ? (
                <View
                  style={[
                    styles.optInRow,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <Text style={[styles.optInTitle, { color: palette.text }]}>
                      解锁后开启{biometric.label}快速解锁
                    </Text>
                    <Text
                      style={[styles.optInSub, { color: palette.textMuted }]}
                    >
                      主密码永不落盘；仅将解密密钥存入本机安全芯片。
                    </Text>
                  </View>
                  <Switch
                    value={enableBiometricOnUnlock}
                    onValueChange={setEnableBiometricOnUnlock}
                  />
                </View>
              ) : null}

              <Button
                label={
                  busy && busyMessage
                    ? busyMessage
                    : canUseBiometrics
                      ? "使用主密码解锁"
                      : "解锁密码库"
                }
                variant={canUseBiometrics ? "secondary" : "primary"}
                onPress={() => void handleUnlock()}
                loading={busy}
                disabled={!masterPassword}
                palette={palette}
              />
              {busy && busyMessage ? (
                <Text style={[styles.busyHint, { color: palette.textMuted }]}>
                  {busyMessage}
                </Text>
              ) : null}
            </View>
          ) : null}

          {vault.kind === "absent" ? (
            <View style={styles.form}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                初始化新密码库
              </Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>
                该账户尚未创建密码库。请设置高强度主密码（至少 12
                位，与登录密码分开）。
              </Text>
              <TextField
                label="设置主密码"
                value={masterPassword}
                onChangeText={setMasterPassword}
                placeholder="至少 12 位主密码"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                palette={palette}
              />
              <TextField
                label="确认主密码"
                value={confirmMaster}
                onChangeText={setConfirmMaster}
                placeholder="再次输入主密码"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                palette={palette}
              />
              <Button
                label={busy && busyMessage ? busyMessage : "生成恢复密钥"}
                onPress={() => void handlePrepareSetup()}
                loading={busy}
                disabled={!masterPassword || !confirmMaster}
                palette={palette}
              />
            </View>
          ) : null}

          {vault.kind === "recovery" ? (
            <View style={styles.form}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                保存恢复密钥
              </Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>
                忘记主密码时只能通过此恢复密钥找回密码库。请立即离线妥善保存，然后输入后
                8 位确认创建。
              </Text>
              <View
                style={[
                  styles.recoveryBox,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  selectable
                  style={[styles.recoveryText, { color: palette.text }]}
                >
                  {vault.recoveryKey}
                </Text>
                <Button
                  label="复制恢复密钥"
                  variant="secondary"
                  compact
                  palette={palette}
                  onPress={() => void copySecret(vault.recoveryKey, "恢复密钥")}
                />
              </View>
              <TextField
                label="输入恢复密钥后 8 位确认"
                value={recoverySuffix}
                onChangeText={setRecoverySuffix}
                placeholder="输入最后 8 个字符"
                autoCapitalize="none"
                autoCorrect={false}
                palette={palette}
              />
              {vault.write === "unknown" ? (
                <View style={styles.form}>
                  <Banner
                    message="建库提交结果尚未确认，可点击核对或重试同一请求（不会重复创建）。"
                    kind="warning"
                    palette={palette}
                  />
                  <Button
                    label="核对并重试建库"
                    onPress={() => void reconcile(true)}
                    loading={busy}
                    palette={palette}
                  />
                </View>
              ) : (
                <Button
                  label={busy && busyMessage ? busyMessage : "确认已保存并创建"}
                  onPress={() => void handleConfirmSetup()}
                  loading={busy}
                  disabled={recoverySuffix.trim().length !== 8}
                  palette={palette}
                />
              )}
            </View>
          ) : null}

          <View style={styles.footer}>
            <Button
              label="网络诊断"
              variant="ghost"
              compact
              palette={palette}
              onPress={() => setDiagVisible(true)}
            />
            <Button
              label="退出登录"
              variant="ghost"
              compact
              disabled={busy}
              palette={palette}
              onPress={() => void signOut()}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <NetworkDiagnosticsModal
        visible={diagVisible}
        serverUrl={serverUrl}
        palette={palette}
        onClose={() => setDiagVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    gap: 18,
  },
  header: {
    gap: 4,
  },
  brand: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  accountText: {
    fontSize: 14,
  },
  form: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
  },
  helper: {
    fontSize: 13,
    lineHeight: 19,
  },
  busyHint: {
    fontSize: 12,
    textAlign: "center",
  },
  biometricBlock: {
    gap: 14,
    marginVertical: 4,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 12,
  },
  optInRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optInTitle: {
    fontSize: 13,
    fontWeight: "600",
  },
  optInSub: {
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
  recoveryBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  recoveryText: {
    fontFamily: "Courier",
    fontSize: 14,
    lineHeight: 20,
  },
  footer: {
    marginTop: 8,
    flexDirection: "row",
    justifyContent: "center",
    gap: 16,
  },
});
