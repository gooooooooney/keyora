import {
  FieldGroup,
  Host,
  ListItem,
  Spacer,
  Switch,
  Button as UIButton,
  Text as UIText,
} from "@expo/ui";
import { router } from "expo-router";
import { Alert, StyleSheet, useColorScheme, View } from "react-native";
import { ActionMenu, useActionMenu } from "@/components/action-menu";
import {
  triggerMediumImpact,
  triggerSelectionHaptic,
} from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { IDLE_MINUTE_OPTIONS } from "@/storage/secure";
import { colors, type ThemeMode, useBrandColors } from "@/theme";

const THEME_LABELS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export function SettingsScreen() {
  useColorScheme();
  const {
    account,
    serverUrl,
    idleMinutes,
    themeMode,
    preventScreenCapture,
    biometric,
    biometricEnabled,
    busy,
    setIdleMinutes,
    setThemeMode,
    setPreventScreenCapture,
    setBiometricEnabled,
    lock,
    signOut,
    revokeAllSessions,
  } = useMobileSession();

  const actionMenu = useActionMenu();
  const { scheme } = useBrandColors(themeMode);

  function confirmRevokeAll() {
    Alert.alert(
      "退出所有设备",
      "此操作会立即撤销所有浏览器与手机设备的登录状态，是否继续？",
      [
        { text: "取消", style: "cancel" },
        {
          text: "确认撤销",
          style: "destructive",
          onPress: () => {
            triggerMediumImpact();
            void revokeAllSessions();
          },
        },
      ],
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: colors.groupedBackground }]}
    >
      <Host style={styles.host} colorScheme={scheme}>
        <FieldGroup>
          <FieldGroup.Section title="当前账户">
            <ListItem supportingText={serverUrl || "未配置服务器"}>
              <UIText>{account?.user.email ?? "Keyora 账户"}</UIText>
            </ListItem>
          </FieldGroup.Section>

          <FieldGroup.Section title="安全与隐私">
            <Switch
              label={
                biometric.available
                  ? `${biometric.label}快速解锁`
                  : "生物识别快速解锁（当前不可用）"
              }
              value={biometricEnabled}
              disabled={!biometric.available}
              onValueChange={(next) => {
                triggerSelectionHaptic();
                void setBiometricEnabled(next);
              }}
            />

            <Switch
              label="防截屏与录屏保护"
              value={preventScreenCapture}
              onValueChange={(next) => {
                triggerSelectionHaptic();
                void setPreventScreenCapture(next);
              }}
            />

            <ListItem
              supportingText={`${idleMinutes} 分钟`}
              onPress={() =>
                actionMenu.open({
                  title: "后台自动锁定",
                  actions: IDLE_MINUTE_OPTIONS.map((minutes) => ({
                    label: `${minutes} 分钟`,
                    selected: minutes === idleMinutes,
                    onPress: () => {
                      triggerSelectionHaptic();
                      void setIdleMinutes(minutes);
                    },
                  })),
                })
              }
            >
              <UIText>后台自动锁定</UIText>
            </ListItem>

            <FieldGroup.SectionFooter>
              <UIText>
                主密码永不落盘。切至后台超时后自动清空内存密钥；开启防截屏后在投屏或镜像模式下可能显示黑屏。
              </UIText>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>

          <FieldGroup.Section title="外观">
            <ListItem
              supportingText={
                THEME_LABELS.find((option) => option.value === themeMode)?.label
              }
              onPress={() =>
                actionMenu.open({
                  title: "主题模式",
                  actions: THEME_LABELS.map(({ value, label }) => ({
                    label,
                    selected: value === themeMode,
                    onPress: () => {
                      triggerSelectionHaptic();
                      void setThemeMode(value);
                    },
                  })),
                })
              }
            >
              <UIText>主题模式</UIText>
            </ListItem>
          </FieldGroup.Section>

          <FieldGroup.Section title="诊断与会话">
            <ListItem
              supportingText="测试 /api/health 并查看脱敏请求日志"
              onPress={() => router.push("/diagnostics")}
            >
              <UIText>网络诊断与请求日志</UIText>
            </ListItem>

            <ListItem
              supportingText="清空内存明文与剪贴板，返回解锁页"
              onPress={() => {
                triggerMediumImpact();
                void lock();
              }}
            >
              <UIText>立即锁定密码库</UIText>
            </ListItem>

            <UIButton
              label="退出当前设备"
              variant="text"
              disabled={busy}
              onPress={() => void signOut()}
            />

            <UIButton variant="text" disabled={busy} onPress={confirmRevokeAll}>
              <UIText textStyle={{ color: colors.destructive }}>
                退出所有设备（撤销全部会话）
              </UIText>
            </UIButton>

            <FieldGroup.SectionFooter>
              <Spacer size={96} />
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </FieldGroup>
      </Host>
      <ActionMenu menu={actionMenu.menu} close={actionMenu.close} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  host: {
    flex: 1,
  },
});
