import { objectIdSchema } from "@keyora/core/crypto/protocol";
import { selectRecords, type VaultRecord } from "@keyora/core/domain/vault";
import { router } from "expo-router";
import { Stack } from "expo-router/stack";
import { useMemo } from "react";
import {
  Alert,
  RefreshControl,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { PressableScale } from "@/components/pressable-scale";
import { RecordRow } from "@/components/record-row";
import { StateView } from "@/components/state-view";
import { SymbolIcon } from "@/components/symbol-icon";
import { triggerLightImpact } from "@/hooks/use-haptics";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, radius, spacing, useBrandColors } from "@/theme";

const ROW_REFLOW = LinearTransition.duration(200);

export function FolderDetailScreen({ folderId }: { folderId: string }) {
  useColorScheme();
  const { brand } = useBrandColors();
  const { vault, error, refresh, apply, copySecret } = useMobileSession();
  const pullToRefresh = usePullToRefresh(refresh);

  const openVault = vault.kind === "open" ? vault : null;
  const folder = useMemo(
    () => openVault?.data.folders.find((item) => item.id === folderId) ?? null,
    [openVault, folderId],
  );

  const records = useMemo(() => {
    if (!openVault || !folder) return [];
    return selectRecords(openVault.data, `folder:${folder.id}`, "");
  }, [openVault, folder]);

  async function handleAction(kind: "favorite" | "trash", record: VaultRecord) {
    await apply({
      kind,
      id: objectIdSchema.parse(record.id),
      baseRevision: record.revision,
    });
  }

  function confirmTrash(record: VaultRecord) {
    Alert.alert(
      "移入回收站",
      `确定将「${record.name}」移入回收站吗？30 天内可恢复。`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "移入回收站",
          style: "destructive",
          onPress: () => void handleAction("trash", record),
        },
      ],
    );
  }

  if (!openVault || !folder) {
    return (
      <View
        style={[styles.centered, { backgroundColor: colors.groupedBackground }]}
      >
        <StateView
          kind={error ? "error" : "empty"}
          icon="folder"
          title={error ? "加载文件夹失败" : "文件夹不存在或已被删除"}
          message={error ?? undefined}
          actionTitle="返回文件夹"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  return (
    <>
      <Animated.FlatList
        data={records}
        keyExtractor={(item) => item.id}
        itemLayoutAnimation={ROW_REFLOW}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: colors.groupedBackground }}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={pullToRefresh.refreshing}
            onRefresh={pullToRefresh.onRefresh}
            tintColor={colors.label as string}
          />
        }
        ListEmptyComponent={
          <StateView
            kind="empty"
            icon="folder"
            title={`「${folder.name}」暂无账号`}
            message="可直接在此文件夹内新建账号，或在编辑账号时将其移动到本文件夹。"
            actionTitle="在此新建账号"
            onAction={() =>
              router.push({
                pathname: "/record/edit",
                params: { folderId: folder.id },
              })
            }
          />
        }
        renderItem={({ item, index }) => (
          <RecordRow
            record={item}
            isFirst={index === 0}
            isLast={index === records.length - 1}
            onCopyPassword={(record) =>
              void copySecret(record.password, "密码")
            }
            onCopyUsername={(record) =>
              void copySecret(record.username, "用户名")
            }
            onToggleFavorite={(record) => void handleAction("favorite", record)}
            onTrash={confirmTrash}
          />
        )}
      />

      <Stack.Screen options={{ title: folder.name }} />

      {process.env.EXPO_OS === "ios" ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="pencil"
            onPress={() => {
              triggerLightImpact();
              router.push({
                pathname: "/folder-sheet",
                params: { id: folder.id },
              });
            }}
          />
          <Stack.Toolbar.Button
            icon="plus"
            onPress={() => {
              triggerLightImpact();
              router.push({
                pathname: "/record/edit",
                params: { folderId: folder.id },
              });
            }}
          />
        </Stack.Toolbar>
      ) : (
        <Stack.Screen
          options={{
            title: folder.name,
            headerRight: () => (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="在此文件夹新建账号"
                haptic
                onPress={() =>
                  router.push({
                    pathname: "/record/edit",
                    params: { folderId: folder.id },
                  })
                }
                style={[
                  styles.androidBtn,
                  { backgroundColor: brand.surfaceSubtle },
                ]}
              >
                <SymbolIcon name="plus" size={20} color={colors.label} />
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
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    paddingBottom: 112,
  },
  androidBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
