import { objectIdSchema } from "@keyora/core/crypto/protocol";
import { folderColors, type VaultFolder } from "@keyora/core/domain/vault";
import { Link, router } from "expo-router";
import { Stack } from "expo-router/stack";
import { useMemo } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import Animated, {
  FadeInDown,
  useReducedMotion,
} from "react-native-reanimated";
import {
  ActionMenu,
  type MenuAction,
  useActionMenu,
} from "@/components/action-menu";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { StateView } from "@/components/state-view";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerLightImpact,
  triggerMediumImpact,
  triggerSuccessHaptic,
} from "@/hooks/use-haptics";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useMobileSession } from "@/session/use-mobile-session";
import {
  colors,
  EASE_OUT,
  motion,
  radius,
  spacing,
  useBrandColors,
} from "@/theme";

function FolderCardItem({
  folder,
  count,
  index,
  onDelete,
}: {
  folder: VaultFolder;
  count: number;
  index: number;
  onDelete: (folder: VaultFolder) => void;
}) {
  const { isDark, brand } = useBrandColors();
  const actionMenu = useActionMenu();
  const reducedMotion = useReducedMotion();
  const entering = useMemo(
    () =>
      reducedMotion
        ? undefined
        : FadeInDown.duration(motion.base)
            .delay(Math.min(index, 8) * motion.stagger)
            .easing(EASE_OUT),
    [index, reducedMotion],
  );

  const actions: MenuAction[] = [
    {
      label: "编辑文件夹",
      icon: "pencil",
      onPress: () =>
        router.push({
          pathname: "/folder-sheet",
          params: { id: folder.id },
        }),
    },
    {
      label: "删除文件夹",
      icon: "trash",
      destructive: true,
      onPress: () => {
        triggerMediumImpact();
        onDelete(folder);
      },
    },
  ];

  function openActions() {
    triggerLightImpact();
    actionMenu.open({ title: folder.name, actions });
  }

  return (
    <Animated.View entering={entering}>
      <Link
        href={{
          pathname: "/(tabs)/(folders)/[folderId]",
          params: { folderId: folder.id },
        }}
        asChild
      >
        <Link.Trigger>
          <Pressable
            onLongPress={
              process.env.EXPO_OS === "ios" ? undefined : openActions
            }
            accessibilityActions={[
              { name: "showMenu", label: "显示文件夹操作" },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "showMenu") openActions();
            }}
            accessibilityRole="button"
            accessibilityLabel={`${folder.name}，包含 ${count} 条账号`}
            style={styles.pressableFill}
          >
            {({ pressed }) => (
              <View
                style={[
                  styles.folderRow,
                  {
                    backgroundColor: pressed
                      ? brand.rowHighlight
                      : isDark
                        ? brand.surfaceSolid
                        : colors.secondaryGroupedBackground,
                    borderColor: isDark ? brand.techBorder : brand.hairline,
                  },
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    {
                      backgroundColor: brand.techSoft,
                      borderWidth: 1,
                      borderColor: brand.techBorder,
                    },
                  ]}
                >
                  <SymbolIcon
                    name="folder.fill"
                    size={19}
                    color={
                      folder.color
                        ? folderColors[folder.color].hex
                        : brand.techCyan
                    }
                  />
                </View>
                <View style={styles.folderBody}>
                  <ThemedText variant="headline" numberOfLines={1}>
                    {folder.name}
                  </ThemedText>
                  <ThemedText variant="footnote" style={styles.tabular}>
                    {count} 条账号
                  </ThemedText>
                </View>
                <SymbolIcon
                  name="chevron.right"
                  size={14}
                  color={colors.tertiaryLabel}
                />
              </View>
            )}
          </Pressable>
        </Link.Trigger>
        <Link.Preview />
        <Link.Menu>
          {actions.map((action) => (
            <Link.MenuAction
              key={action.label}
              title={action.label}
              icon={action.icon}
              destructive={action.destructive}
              onPress={action.onPress}
            />
          ))}
        </Link.Menu>
      </Link>
      <ActionMenu menu={actionMenu.menu} close={actionMenu.close} />
    </Animated.View>
  );
}

export function FoldersScreen() {
  useColorScheme();
  const { vault, error, themeMode, refresh, apply } = useMobileSession();
  const { isDark, brand } = useBrandColors(themeMode);
  const pullToRefresh = usePullToRefresh(refresh);

  const openVault = vault.kind === "open" ? vault : null;

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    let unassigned = 0;
    if (!openVault) return { map, unassigned };
    for (const record of openVault.data.records) {
      if (record.deletedAt !== null) continue;
      if (!record.folderId) {
        unassigned += 1;
      } else {
        map.set(record.folderId, (map.get(record.folderId) ?? 0) + 1);
      }
    }
    return { map, unassigned };
  }, [openVault]);

  function confirmDelete(folder: VaultFolder) {
    if (!openVault) return;
    Alert.alert(
      "删除文件夹",
      `删除「${folder.name}」后，其中的账号会保留并归入未分类，是否继续？`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "删除",
          style: "destructive",
          onPress: () => {
            void apply({
              kind: "delete-folder",
              id: objectIdSchema.parse(folder.id),
              baseVaultRevision: openVault.vaultRevision,
            }).then((ok) => {
              if (ok) triggerSuccessHaptic();
            });
          },
        },
      ],
    );
  }

  if (!openVault) {
    return (
      <View
        style={[styles.centered, { backgroundColor: colors.groupedBackground }]}
      >
        <StateView
          kind={error ? "error" : "loading"}
          title={error ? "文件夹加载失败" : "正在加载文件夹"}
          message={error ?? "正在读取加密目录结构…"}
          actionTitle={error ? "重新同步" : undefined}
          onAction={error ? () => void refresh() : undefined}
        />
      </View>
    );
  }

  const folders = openVault.data.folders;

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{
          backgroundColor: isDark
            ? brand.stageBackground
            : colors.groupedBackground,
        }}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={pullToRefresh.refreshing}
            onRefresh={pullToRefresh.onRefresh}
            tintColor={brand.techCyan}
          />
        }
      >
        <View
          pointerEvents="none"
          style={[
            styles.topAura,
            { experimental_backgroundImage: brand.subtleAuraGradient },
          ]}
        />
        <GlassSurface
          accentBorder
          cornerRadius={radius.xl}
          style={styles.summaryCard}
        >
          <View style={styles.summaryRow}>
            <View style={styles.summaryCol}>
              <ThemedText variant="metric" style={{ color: brand.techCyan }}>
                {folders.length}
              </ThemedText>
              <ThemedText variant="caption">自定义文件夹</ThemedText>
            </View>
            <View
              style={[
                styles.summaryDivider,
                { backgroundColor: colors.separator },
              ]}
            />
            <View style={styles.summaryCol}>
              <ThemedText variant="metric">{counts.unassigned}</ThemedText>
              <ThemedText variant="caption">未分类账号</ThemedText>
            </View>
          </View>
        </GlassSurface>

        {error ? (
          <StateView
            kind="error"
            title="目录同步出现异常"
            message={error}
            actionTitle="重试同步"
            onAction={() => void refresh()}
          />
        ) : folders.length === 0 ? (
          <StateView
            kind="empty"
            icon="folder"
            title="还没有创建文件夹"
            message="按工作、个人或金融分类管理账号，长按文件夹可快速重命名或删除。"
            actionTitle="新建文件夹"
            onAction={() => router.push("/folder-sheet")}
          />
        ) : (
          <View style={styles.list}>
            {folders.map((folder, index) => (
              <FolderCardItem
                key={folder.id}
                folder={folder}
                count={counts.map.get(folder.id) ?? 0}
                index={index}
                onDelete={confirmDelete}
              />
            ))}
          </View>
        )}
      </ScrollView>

      {process.env.EXPO_OS === "ios" ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="folder.badge.plus"
            onPress={() => {
              triggerLightImpact();
              router.push("/folder-sheet");
            }}
          />
        </Stack.Toolbar>
      ) : (
        <Stack.Screen
          options={{
            headerRight: () => (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="新建文件夹"
                haptic
                onPress={() => router.push("/folder-sheet")}
                style={[
                  styles.androidAddBtn,
                  { backgroundColor: brand.surfaceSubtle },
                ]}
              >
                <SymbolIcon
                  name="folder.badge.plus"
                  size={20}
                  color={colors.label}
                />
              </PressableScale>
            ),
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: 112,
    gap: spacing.md,
  },
  topAura: {
    position: "absolute",
    top: -120,
    left: 0,
    right: 0,
    height: 280,
  },
  summaryCard: {
    padding: spacing.md,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  summaryCol: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    height: 30,
  },
  list: {
    gap: spacing.sm,
  },
  pressableFill: {
    width: "100%",
  },
  folderRow: {
    width: "100%",
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smMd,
    borderRadius: radius.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  folderBody: {
    flex: 1,
    gap: 2,
  },
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  androidAddBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
