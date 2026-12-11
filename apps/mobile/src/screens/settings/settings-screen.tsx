import {
  FieldGroup,
  Host,
  ListItem,
  Picker,
  Row,
  Spacer,
  Switch,
  Button as UIButton,
  Text as UIText,
} from "@expo/ui";
import { router } from "expo-router";
import { Alert, StyleSheet, useColorScheme, View } from "react-native";
import { AmbientBackdrop } from "@/components/ambient-backdrop";
import { type AppSymbolName, SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerMediumImpact,
  triggerSelectionHaptic,
} from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { IDLE_MINUTE_OPTIONS } from "@/storage/secure";
import {
  colors,
  radius,
  spacing,
  THEME_PRESET_OPTIONS,
  type ThemeMode,
  type ThemePreset,
  useBrandColors,
} from "@/theme";

const THEME_LABELS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

function LeadingIconBadge({
  icon,
  tint,
  backgroundColor,
  borderColor,
}: {
  icon: AppSymbolName;
  tint: string;
  backgroundColor: string;
  borderColor: string;
}) {
  return (
    <View
      style={[
        styles.leadingBadge,
        {
          backgroundColor,
          borderColor,
        },
      ]}
    >
      <SymbolIcon name={icon} size={16} color={tint} weight="semibold" />
    </View>
  );
}

function TrailingDisclosure({
  badge,
  badgeColor,
  badgeBg,
}: {
  badge?: string;
  badgeColor?: string;
  badgeBg?: string;
}) {
  return (
    <View style={styles.trailingWrap}>
      {badge ? (
        <View
          style={[
            styles.statusPill,
            { backgroundColor: badgeBg ?? "transparent" },
          ]}
        >
          <ThemedText
            variant="caption"
            style={{
              color: badgeColor ?? colors.secondaryLabel,
              fontWeight: "600",
            }}
          >
            {badge}
          </ThemedText>
        </View>
      ) : null}
      <SymbolIcon
        name="chevron.right"
        size={13}
        color={colors.tertiaryLabel}
        weight="semibold"
      />
    </View>
  );
}

function SettingRow({
  title,
  subtitle,
  icon,
  tint,
  backgroundColor,
  borderColor,
  badge,
  badgeColor,
  badgeBg,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: AppSymbolName;
  tint: string;
  backgroundColor: string;
  borderColor: string;
  badge?: string;
  badgeColor?: string;
  badgeBg?: string;
  onPress: () => void;
}) {
  return (
    <ListItem
      leading={
        <LeadingIconBadge
          icon={icon}
          tint={tint}
          backgroundColor={backgroundColor}
          borderColor={borderColor}
        />
      }
      trailing={
        <TrailingDisclosure
          badge={badge}
          badgeColor={badgeColor}
          badgeBg={badgeBg}
        />
      }
      onPress={onPress}
    >
      <UIText textStyle={{ fontSize: 16, fontWeight: "500" }}>{title}</UIText>
      <ListItem.Supporting>
        <UIText
          textStyle={{ fontSize: 13, color: colors.secondaryLabel }}
          numberOfLines={1}
        >
          {subtitle}
        </UIText>
      </ListItem.Supporting>
    </ListItem>
  );
}

export function SettingsScreen() {
  useColorScheme();
  const {
    account,
    serverUrl,
    idleMinutes,
    themeMode,
    themePreset,
    preventScreenCapture,
    biometric,
    biometricEnabled,
    busy,
    setIdleMinutes,
    setThemeMode,
    setThemePreset,
    setPreventScreenCapture,
    setBiometricEnabled,
    lock,
    signOut,
    revokeAllSessions,
  } = useMobileSession();

  const { scheme, isDark, brand } = useBrandColors(themeMode, themePreset);
  const emailVerified = account?.user.emailVerified ?? false;
  const displayHost = serverUrl
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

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
      style={[
        styles.container,
        {
          backgroundColor: isDark
            ? brand.stageBackground
            : colors.groupedBackground,
        },
      ]}
    >
      <AmbientBackdrop variant="subtle" themeMode={themeMode} />

      <Host style={styles.host} colorScheme={scheme}>
        <FieldGroup>
          <FieldGroup.Section title="当前账户">
            <SettingRow
              title={account?.user.email ?? "Keyora 账户"}
              subtitle="管理邮箱验证与登录密码"
              icon="person.crop.circle"
              tint={brand.techCyan}
              backgroundColor={brand.techSoft}
              borderColor={brand.techBorder}
              badge={emailVerified ? "已验证" : "未验证"}
              badgeColor={emailVerified ? brand.techCyan : brand.tintHex}
              badgeBg={brand.techSoft}
              onPress={() => {
                triggerSelectionHaptic();
                router.push("/account-security");
              }}
            />
          </FieldGroup.Section>

          <FieldGroup.Section title="安全与隐私">
            <SettingRow
              title="修改登录密码"
              subtitle="独立于密码库主密码"
              icon="key.fill"
              tint={brand.techCyan}
              backgroundColor={brand.techSoft}
              borderColor={brand.techBorder}
              onPress={() => {
                triggerSelectionHaptic();
                router.push("/account-security");
              }}
            />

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

            <Row alignment="center">
              <UIText>后台自动锁定</UIText>
              <Spacer flexible />
              <Picker
                selectedValue={idleMinutes}
                appearance="menu"
                accessibilityLabel="后台自动锁定时间"
                onValueChange={(next) => {
                  triggerSelectionHaptic();
                  void setIdleMinutes(Number(next));
                }}
              >
                {IDLE_MINUTE_OPTIONS.map((minutes) => (
                  <Picker.Item
                    key={minutes}
                    label={`${minutes} 分钟`}
                    value={minutes}
                  />
                ))}
              </Picker>
            </Row>

            <FieldGroup.SectionFooter>
              <UIText>
                主密码永不落盘。切至后台超时后自动清空内存密钥；开启防截屏后在投屏或镜像模式下可能显示黑屏。
              </UIText>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>

          <FieldGroup.Section title="外观与主题">
            <Row alignment="center">
              <UIText>明暗模式</UIText>
              <Spacer flexible />
              <Picker
                selectedValue={themeMode}
                appearance="menu"
                accessibilityLabel="明暗模式"
                onValueChange={(next) => {
                  triggerSelectionHaptic();
                  void setThemeMode(next as ThemeMode);
                }}
              >
                {THEME_LABELS.map((option) => (
                  <Picker.Item
                    key={option.value}
                    label={option.label}
                    value={option.value}
                  />
                ))}
              </Picker>
            </Row>

            <Row alignment="center">
              <UIText>科技主题色</UIText>
              <Spacer flexible />
              <Picker
                selectedValue={themePreset}
                appearance="menu"
                accessibilityLabel="科技主题色"
                onValueChange={(next) => {
                  triggerSelectionHaptic();
                  void setThemePreset(next as ThemePreset);
                }}
              >
                {THEME_PRESET_OPTIONS.map((option) => (
                  <Picker.Item
                    key={option.value}
                    label={option.label}
                    value={option.value}
                  />
                ))}
              </Picker>
            </Row>
          </FieldGroup.Section>

          <FieldGroup.Section title="诊断与会话">
            <SettingRow
              title="网络诊断与请求日志"
              subtitle={displayHost || "测试连通性与脱敏日志"}
              icon="antenna.radiowaves.left.and.right"
              tint={brand.techCyan}
              backgroundColor={brand.techSoft}
              borderColor={brand.techBorder}
              onPress={() => {
                triggerSelectionHaptic();
                router.push("/diagnostics");
              }}
            />

            <SettingRow
              title="立即锁定密码库"
              subtitle="清空内存明文并返回解锁页"
              icon="lock.fill"
              tint={brand.techCyan}
              backgroundColor={brand.techSoft}
              borderColor={brand.techBorder}
              onPress={() => {
                triggerMediumImpact();
                void lock();
              }}
            />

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
  leadingBadge: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  trailingWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  statusPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
});
