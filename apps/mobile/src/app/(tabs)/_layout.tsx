import { NativeTabs } from "expo-router/native-tabs";
import { useMobileSession } from "@/session/use-mobile-session";
import { useBrandColors } from "@/theme";

export default function TabsLayout() {
  const { vault, themeMode } = useMobileSession();
  const { brand } = useBrandColors(themeMode);

  const hasSyncWarning = vault.kind === "open" && vault.write === "unknown";

  return (
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={brand.accent}>
      <NativeTabs.Trigger name="(vault)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "key", selected: "key.fill" }}
          md="key"
        />
        <NativeTabs.Trigger.Label>密码库</NativeTabs.Trigger.Label>
        {hasSyncWarning ? (
          <NativeTabs.Trigger.Badge>!</NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(folders)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "folder", selected: "folder.fill" }}
          md="folder"
        />
        <NativeTabs.Trigger.Label>文件夹</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(settings)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "gearshape", selected: "gearshape.fill" }}
          md="settings"
        />
        <NativeTabs.Trigger.Label>安全</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(search)">
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
        <NativeTabs.Trigger.Label>搜索</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
