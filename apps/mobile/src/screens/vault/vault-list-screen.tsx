import { MenuView } from "@expo/ui/community/menu";
import { SegmentedControl } from "@expo/ui/community/segmented-control";
import {
  selectRecords,
  type VaultRecord,
  type VaultScope,
} from "@keyora/core/domain/vault";
import { router } from "expo-router";
import { Stack } from "expo-router/stack";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Keyboard,
  type ListRenderItem,
  RefreshControl,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";
import { ActionButton } from "@/components/action-button";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { RecordRow } from "@/components/record-row";
import { StateView } from "@/components/state-view";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  triggerLightImpact,
  triggerMediumImpact,
  triggerSelectionHaptic,
} from "@/hooks/use-haptics";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useRecordRowActions } from "@/hooks/use-record-row-actions";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, radius, spacing, useBrandColors } from "@/theme";
import { VaultSummaryCard } from "./vault-summary-card";

type SortKey = "name" | "modified";

const SCOPE_OPTIONS: { key: VaultScope; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "favorites", label: "收藏" },
  { key: "trash", label: "回收站" },
];

export function VaultListScreen() {
  useColorScheme();
  const {
    account,
    offlineEmail,
    offlineSavedAt,
    vault,
    busy,
    busyMessage,
    error,
    themeMode,
    lock,
    refresh,
    reconcile,
    retryConnection,
  } = useMobileSession(
    useShallow(
      ({
        account,
        offlineEmail,
        offlineSavedAt,
        vault,
        busy,
        busyMessage,
        error,
        themeMode,
        lock,
        refresh,
        reconcile,
        retryConnection,
      }) => ({
        account,
        offlineEmail,
        offlineSavedAt,
        vault,
        busy,
        busyMessage,
        error,
        themeMode,
        lock,
        refresh,
        reconcile,
        retryConnection,
      }),
    ),
  );
  const pullToRefresh = usePullToRefresh(() => {
    triggerLightImpact();
    return refresh();
  });

  const { scheme, isDark, brand } = useBrandColors(themeMode);
  const [scopeIndex, setScopeIndex] = useState(0);
  const [sortBy, setSortBy] = useState<SortKey>("modified");

  const scope = SCOPE_OPTIONS[scopeIndex]?.key ?? "all";
  const openVault = vault.kind === "open" ? vault : null;

  const folderMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!openVault) return map;
    for (const folder of openVault.data.folders) {
      map.set(folder.id, folder.name);
    }
    return map;
  }, [openVault]);

  const stats = useMemo(() => {
    if (!openVault) {
      return { total: 0, favorites: 0, trash: 0, folders: 0 };
    }
    let active = 0;
    let favorites = 0;
    let trash = 0;
    for (const item of openVault.data.records) {
      if (item.deletedAt !== null) {
        trash += 1;
      } else {
        active += 1;
        if (item.favorite) favorites += 1;
      }
    }
    return {
      total: active,
      favorites,
      trash,
      folders: openVault.data.folders.length,
    };
  }, [openVault]);

  const visibleRecords = useMemo(() => {
    if (!openVault) return [];
    const list = selectRecords(openVault.data, scope, "");
    return sortBy === "name"
      ? list.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"))
      : list;
  }, [openVault, scope, sortBy]);

  const {
    onCopyPassword,
    onCopyUsername,
    onToggleFavorite,
    onTrash,
    onRestore,
  } = useRecordRowActions();
  const renderItem = useCallback<ListRenderItem<VaultRecord>>(
    ({ item, index }) => (
      <RecordRow
        record={item}
        folderName={item.folderId ? folderMap.get(item.folderId) : undefined}
        isFirst={index === 0}
        isLast={index === visibleRecords.length - 1}
        onCopyPassword={onCopyPassword}
        onCopyUsername={onCopyUsername}
        onToggleFavorite={onToggleFavorite}
        onTrash={onTrash}
        onRestore={onRestore}
      />
    ),
    [
      folderMap,
      onCopyPassword,
      onCopyUsername,
      onToggleFavorite,
      onTrash,
      onRestore,
      visibleRecords.length,
    ],
  );

  if (!openVault) {
    return (
      <View
        style={[
          styles.centeredScreen,
          {
            backgroundColor: isDark
              ? brand.stageBackground
              : colors.groupedBackground,
          },
        ]}
      >
        <StateView
          kind={error ? "error" : "loading"}
          title={error ? "密码库暂不可用" : "正在解密密码库"}
          message={error ?? "正在载入本地加密记录…"}
          actionTitle={error ? "重试同步" : undefined}
          onAction={error ? () => void refresh() : undefined}
        />
      </View>
    );
  }

  const segmentLabels = [
    `全部 (${stats.total})`,
    `收藏 (${stats.favorites})`,
    `回收站 (${stats.trash})`,
  ];

  const listHeader = (
    <View style={styles.headerContent}>
      <View
        pointerEvents="none"
        style={[
          styles.topAura,
          { experimental_backgroundImage: brand.subtleAuraGradient },
        ]}
      />
      <VaultSummaryCard
        totalCount={stats.total}
        favoriteCount={stats.favorites}
        folderCount={stats.folders}
        writeStatus={openVault.write}
        accountEmail={account?.user.email ?? offlineEmail ?? undefined}
        offlineSavedAt={offlineSavedAt}
        syncing={busy || pullToRefresh.refreshing}
        syncingMessage={busyMessage}
        onRetryConnection={() => void retryConnection()}
      />

      {openVault.write === "unknown" ? (
        <GlassSurface cornerRadius={radius.lg} style={styles.reconcileCard}>
          <View style={styles.reconcileHeader}>
            <SymbolIcon
              name="exclamationmark.triangle.fill"
              size={18}
              color={colors.warning}
            />
            <ThemedText variant="headline" style={styles.reconcileTitle}>
              上一笔保存结果未知
            </ThemedText>
          </View>
          <ThemedText variant="footnote">
            因网络中断未收到确认回执，可选择核对或安全重试（协议保证不会重复写入）。
          </ThemedText>
          <View style={styles.reconcileActions}>
            <ActionButton
              title="重试提交"
              size="sm"
              loading={busy}
              onPress={() => void reconcile(true)}
              style={styles.flex}
            />
            <ActionButton
              title="仅核对云端"
              variant="secondary"
              size="sm"
              loading={busy}
              onPress={() => void reconcile(false)}
              style={styles.flex}
            />
          </View>
        </GlassSurface>
      ) : null}

      <View style={styles.controlsBar}>
        <SegmentedControl
          values={segmentLabels}
          selectedIndex={scopeIndex}
          appearance={scheme}
          onChange={(event) => {
            triggerSelectionHaptic();
            setScopeIndex(event.nativeEvent.selectedSegmentIndex);
          }}
        />

        <View style={styles.sectionHeaderRow}>
          <ThemedText variant="caption">
            {scope === "all"
              ? "全部加密记录"
              : scope === "favorites"
                ? "已收藏账号"
                : "回收站（保留 30 天）"}
          </ThemedText>

          <View onTouchStart={Keyboard.dismiss}>
            <MenuView
              title="排序方式"
              onPressAction={({ nativeEvent }) => {
                triggerSelectionHaptic();
                if (
                  nativeEvent.event === "name" ||
                  nativeEvent.event === "modified"
                ) {
                  setSortBy(nativeEvent.event);
                }
              }}
              actions={[
                {
                  id: "name",
                  title: "按名称排序",
                  state: sortBy === "name" ? "on" : "off",
                },
                {
                  id: "modified",
                  title: "按最近修改排序",
                  state: sortBy === "modified" ? "on" : "off",
                },
              ]}
            >
              <View style={styles.sortTrigger}>
                <SymbolIcon
                  name="slider.horizontal.3"
                  size={14}
                  color={colors.secondaryLabel}
                />
                <ThemedText variant="caption">
                  {sortBy === "name" ? "按名称" : "最近修改"}
                </ThemedText>
              </View>
            </MenuView>
          </View>
        </View>
      </View>
    </View>
  );

  return (
    <>
      <FlatList
        data={visibleRecords}
        keyExtractor={(item) => item.id}
        contentInsetAdjustmentBehavior="automatic"
        style={{
          backgroundColor: isDark
            ? brand.stageBackground
            : colors.groupedBackground,
        }}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={listHeader}
        refreshControl={
          <RefreshControl
            refreshing={pullToRefresh.refreshing}
            onRefresh={pullToRefresh.onRefresh}
            tintColor={brand.techCyan}
          />
        }
        ListEmptyComponent={
          error ? (
            <StateView
              kind="error"
              title="数据同步出现异常"
              message={error}
              actionTitle="重新同步"
              onAction={() => void refresh()}
              secondaryActionTitle="网络诊断"
              onSecondaryAction={() => router.push("/diagnostics")}
            />
          ) : (
            <StateView
              kind="empty"
              icon={
                scope === "trash"
                  ? "trash"
                  : scope === "favorites"
                    ? "star"
                    : "key"
              }
              title={
                scope === "trash"
                  ? "回收站为空"
                  : scope === "favorites"
                    ? "暂无收藏账号"
                    : "还没有保存账号"
              }
              message={
                scope === "trash"
                  ? "移入回收站的账号会在此保留 30 天，期间可随时恢复。"
                  : scope === "favorites"
                    ? "长按任意账号或在详情页点星标，即可加入常用收藏。"
                    : "点击右上角「+」新建第一条端到端加密记录。"
              }
              actionTitle={scope !== "trash" ? "新建账号" : undefined}
              onAction={
                scope !== "trash"
                  ? () => router.push("/record/edit")
                  : undefined
              }
            />
          )
        }
        renderItem={renderItem}
      />

      {process.env.EXPO_OS === "ios" ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="plus"
            onPress={() => {
              triggerLightImpact();
              router.push("/record/edit");
            }}
          />
          <Stack.Toolbar.Menu icon="ellipsis.circle">
            <Stack.Toolbar.MenuAction
              icon="arrow.clockwise"
              onPress={() => void refresh()}
            >
              立即同步云端
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="folder.badge.plus"
              onPress={() => router.push("/folder-sheet")}
            >
              新建文件夹
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="lock.fill"
              destructive
              onPress={() => {
                triggerMediumImpact();
                void lock();
              }}
            >
              立即锁定密码库
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : (
        <Stack.Screen
          options={{
            headerRight: () => (
              <View style={styles.androidHeaderActions}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="新建账号"
                  haptic
                  onPress={() => router.push("/record/edit")}
                  style={[
                    styles.headerIconBtn,
                    { backgroundColor: brand.surfaceSubtle },
                  ]}
                >
                  <SymbolIcon name="plus" size={20} color={colors.label} />
                </PressableScale>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="锁定密码库"
                  haptic
                  onPress={() => {
                    triggerMediumImpact();
                    void lock();
                  }}
                  style={[
                    styles.headerIconBtn,
                    { backgroundColor: brand.surfaceSubtle },
                  ]}
                >
                  <SymbolIcon name="lock.fill" size={18} color={colors.label} />
                </PressableScale>
              </View>
            ),
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  centeredScreen: {
    flex: 1,
    justifyContent: "center",
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: 112,
  },
  headerContent: {
    gap: spacing.md,
    marginBottom: spacing.smMd,
  },
  topAura: {
    position: "absolute",
    top: -120,
    left: -spacing.md,
    right: -spacing.md,
    height: 280,
  },
  controlsBar: {
    gap: spacing.smMd,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.xs,
  },
  sortTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  reconcileCard: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  reconcileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  reconcileTitle: {
    flex: 1,
  },
  reconcileActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flex: {
    flex: 1,
  },
  androidHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
