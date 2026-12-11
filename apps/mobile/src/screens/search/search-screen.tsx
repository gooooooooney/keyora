import { selectRecords, type VaultRecord } from "@keyora/core/domain/vault";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Keyboard,
  type ListRenderItem,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";
import { FormField } from "@/components/form-field";
import { RecordRow } from "@/components/record-row";
import { StateView } from "@/components/state-view";
import { ThemedText } from "@/components/themed-text";
import { useRecordRowActions } from "@/hooks/use-record-row-actions";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, spacing, useBrandColors } from "@/theme";

export function SearchScreen() {
  useColorScheme();
  const { vault, error, themeMode, refresh } = useMobileSession(
    useShallow(({ vault, error, themeMode, refresh }) => ({
      vault,
      error,
      themeMode,
      refresh,
    })),
  );
  const { isDark, brand } = useBrandColors(themeMode);
  const [query, setQuery] = useState("");
  useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []));

  const openVault = vault.kind === "open" ? vault : null;

  const folderMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!openVault) return map;
    for (const folder of openVault.data.folders) {
      map.set(folder.id, folder.name);
    }
    return map;
  }, [openVault]);

  const results = useMemo(() => {
    if (!openVault) return [];
    const trimmed = query.trim();
    if (!trimmed) return [];
    return selectRecords(openVault.data, "all", trimmed);
  }, [openVault, query]);

  const { onCopyPassword, onCopyUsername, onToggleFavorite, onTrash } =
    useRecordRowActions();
  const renderItem = useCallback<ListRenderItem<VaultRecord>>(
    ({ item, index }) => (
      <RecordRow
        record={item}
        dismissKeyboardOnPress
        folderName={item.folderId ? folderMap.get(item.folderId) : undefined}
        isFirst={index === 0}
        isLast={index === results.length - 1}
        onCopyPassword={onCopyPassword}
        onCopyUsername={onCopyUsername}
        onToggleFavorite={onToggleFavorite}
        onTrash={onTrash}
      />
    ),
    [
      folderMap,
      onCopyPassword,
      onCopyUsername,
      onToggleFavorite,
      onTrash,
      results.length,
    ],
  );

  if (!openVault) {
    return (
      <View
        style={[
          styles.centered,
          {
            backgroundColor: isDark
              ? brand.stageBackground
              : colors.groupedBackground,
          },
        ]}
      >
        <StateView
          kind={error ? "error" : "loading"}
          title={error ? "无法搜索密码库" : "正在准备本地索引"}
          message={error ?? "正在载入已解密记录…"}
          actionTitle={error ? "重试同步" : undefined}
          onAction={error ? () => void refresh() : undefined}
        />
      </View>
    );
  }

  return (
    <FlatList
      data={results}
      keyExtractor={(item) => item.id}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      style={{
        backgroundColor: isDark
          ? brand.stageBackground
          : colors.groupedBackground,
      }}
      contentContainerStyle={styles.listContent}
      ListHeaderComponent={
        <View style={styles.searchHeader}>
          <View
            pointerEvents="none"
            style={[
              styles.topAura,
              { experimental_backgroundImage: brand.subtleAuraGradient },
            ]}
          />
          <FormField
            label="搜索密码库"
            accessibilityLabel="搜索密码库"
            placeholder="名称、用户名或网址"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            value={query}
            onChangeText={setQuery}
          />
          {query.trim() && results.length > 0 ? (
            <ThemedText variant="caption" style={styles.resultCount}>
              找到 {results.length} 条匹配记录
            </ThemedText>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        query.trim() ? (
          <StateView
            kind="empty"
            icon="magnifyingglass"
            title="未找到匹配的账号"
            message={`没有与「${query.trim()}」相关的名称、用户名或网址。`}
          />
        ) : (
          <StateView
            kind="empty"
            icon="magnifyingglass"
            title="本地瞬时搜索"
            message="输入网站名称、用户名或域名，全程在本地内存匹配，不向服务器发送任何关键词。"
          />
        )
      }
      renderItem={renderItem}
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: "center",
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: 112,
  },
  searchHeader: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  topAura: {
    position: "absolute",
    top: -120,
    left: -spacing.md,
    right: -spacing.md,
    height: 240,
  },
  resultCount: {
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
    fontVariant: ["tabular-nums"],
  },
});
