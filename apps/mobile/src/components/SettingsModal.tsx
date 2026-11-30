import { useState } from "react";
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { BiometricCapability } from "../auth/biometrics";
import { IDLE_MINUTE_OPTIONS } from "../storage/secure";
import type { ColorPalette, ThemeMode } from "../theme/tokens";
import { NetworkDiagnosticsModal } from "./NetworkDiagnosticsModal";
import { Button, Chip, ModalHeader } from "./ui";

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export function SettingsModal({
  visible,
  email,
  serverUrl,
  idleMinutes,
  themeMode,
  preventScreenCapture,
  biometric,
  biometricEnabled,
  busy,
  palette,
  onClose,
  onChangeIdleMinutes,
  onChangeThemeMode,
  onToggleScreenCapture,
  onToggleBiometric,
  onLock,
  onSignOut,
  onRevokeAll,
}: {
  visible: boolean;
  email: string;
  serverUrl: string;
  idleMinutes: number;
  themeMode: ThemeMode;
  preventScreenCapture: boolean;
  biometric: BiometricCapability;
  biometricEnabled: boolean;
  busy: boolean;
  palette: ColorPalette;
  onClose: () => void;
  onChangeIdleMinutes: (minutes: number) => Promise<void>;
  onChangeThemeMode: (mode: ThemeMode) => Promise<void>;
  onToggleScreenCapture: (enabled: boolean) => Promise<void>;
  onToggleBiometric: (enabled: boolean) => Promise<void>;
  onLock: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRevokeAll: () => Promise<void>;
}) {
  const [diagVisible, setDiagVisible] = useState(false);

  function confirmRevokeAll() {
    Alert.alert(
      "退出所有设备",
      "此操作会立即撤销所有浏览器和手机设备的登录状态，是否继续？",
      [
        { text: "取消", style: "cancel" },
        {
          text: "确认撤销",
          style: "destructive",
          onPress: () => {
            onClose();
            void onRevokeAll();
          },
        },
      ],
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={[styles.container, { backgroundColor: palette.background }]}
      >
        <ModalHeader title="安全与设置" onClose={onClose} palette={palette} />
        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.label, { color: palette.textMuted }]}>
              当前账户
            </Text>
            <Text style={[styles.value, { color: palette.text }]}>{email}</Text>
            <Text style={[styles.subValue, { color: palette.textMuted }]}>
              服务器：{serverUrl}
            </Text>
          </View>

          <View
            style={[
              styles.switchCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                {biometric.available
                  ? `${biometric.label}快速解锁`
                  : "生物识别快速解锁"}
              </Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>
                {biometric.available
                  ? biometric.hasFace && biometric.hasFingerprint
                    ? "优先使用人脸识别，支持指纹回退，同时保留主密码解锁。主密码永不落盘。"
                    : `使用本机${biometric.label}快速解锁密码库，同时始终保留主密码解锁。主密码永不落盘。`
                  : "当前设备未检测到已录入的面容 ID 或指纹，请在系统设置中开启后再试。"}
              </Text>
            </View>
            <Switch
              value={biometricEnabled}
              disabled={!biometric.available}
              onValueChange={(next) => void onToggleBiometric(next)}
            />
          </View>

          <View
            style={[
              styles.switchCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                防截屏与录屏保护
              </Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>
                开启后可阻止系统截屏和录屏；注意在 macOS「iPhone
                镜像」或投屏下界面会显示为黑屏。
              </Text>
            </View>
            <Switch
              value={preventScreenCapture}
              onValueChange={(next) => void onToggleScreenCapture(next)}
            />
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              后台自动锁定
            </Text>
            <Text style={[styles.helper, { color: palette.textMuted }]}>
              切到后台超过设定时间后自动清空内存密钥并锁定密码库。
            </Text>
            <View style={styles.chips}>
              {IDLE_MINUTE_OPTIONS.map((minutes) => (
                <Chip
                  key={minutes}
                  label={`${minutes} 分钟`}
                  active={idleMinutes === minutes}
                  onPress={() => void onChangeIdleMinutes(minutes)}
                  palette={palette}
                />
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              外观主题
            </Text>
            <View style={styles.chips}>
              {THEME_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  active={themeMode === option.value}
                  onPress={() => void onChangeThemeMode(option.value)}
                  palette={palette}
                />
              ))}
            </View>
          </View>

          <View style={styles.actions}>
            <Button
              label="网络诊断与请求日志"
              variant="secondary"
              palette={palette}
              onPress={() => setDiagVisible(true)}
            />
            <Button
              label="立即锁定密码库"
              variant="secondary"
              palette={palette}
              onPress={() => {
                onClose();
                void onLock();
              }}
            />
            <Button
              label="退出当前设备"
              variant="secondary"
              loading={busy}
              palette={palette}
              onPress={() => {
                onClose();
                void onSignOut();
              }}
            />
            <Button
              label="退出所有设备（撤销全部会话）"
              variant="danger"
              loading={busy}
              palette={palette}
              onPress={confirmRevokeAll}
            />
          </View>
        </ScrollView>

        <NetworkDiagnosticsModal
          visible={diagVisible}
          serverUrl={serverUrl}
          palette={palette}
          onClose={() => setDiagVisible(false)}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    padding: 16,
    gap: 20,
    paddingBottom: 40,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  switchCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  label: {
    fontSize: 12,
  },
  value: {
    fontSize: 15,
    fontWeight: "600",
  },
  subValue: {
    fontSize: 12,
    marginTop: 2,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  helper: {
    fontSize: 12,
    lineHeight: 18,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
});
