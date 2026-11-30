import type { OpenVaultView } from "@keyora/contracts/vault-worker";
import { objectIdSchema } from "@keyora/core/crypto/protocol";
import {
  type RecordDraft,
  selectRecords,
  type VaultFolder,
  type VaultRecord,
  type VaultScope,
} from "@keyora/core/domain/vault";
import { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FolderManagerModal } from "../components/FolderManagerModal";
import { RecordDetailModal } from "../components/RecordDetailModal";
import { RecordEditorModal } from "../components/RecordEditorModal";
import { SettingsModal } from "../components/SettingsModal";
import { Banner, Button, Chip } from "../components/ui";
import { useMobileSession } from "../session/use-mobile-session";
import type { ColorPalette } from "../theme/tokens";

export function VaultScreen({
  vault,
  palette,
}: {
  vault: OpenVaultView;
  palette: ColorPalette;
}) {
  const {
    account,
    serverUrl,
    busy,
    error,
    notice,
    idleMinutes,
    themeMode,
    preventScreenCapture,
    biometric,
    biometricEnabled,
    lock,
    refresh,
    apply,
    reconcile,
    copySecret,
    setIdleMinutes,
    setThemeMode,
    setPreventScreenCapture,
    setBiometricEnabled,
    signOut,
    revokeAllSessions,
    clearFeedback,
  } = useMobileSession();

  const [scope, setScope] = useState<VaultScope>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingRecord, setEditingRecord] = useState<VaultRecord | null>(null);
  const [foldersVisible, setFoldersVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);

  const visibleRecords = useMemo(
    () =>
      selectRecords(vault.data, scope, query).sort((a, b) =>
        a.name.localeCompare(b.name, "zh-Hans-CN"),
      ),
    [vault.data, scope, query],
  );

  const selectedRecord = useMemo(
    () => vault.data.records.find((item) => item.id === selectedId) ?? null,
    [vault.data.records, selectedId],
  );

  const trashCount = useMemo(
    () => vault.data.records.filter((item) => item.deletedAt !== null).length,
    [vault.data.records],
  );

  function openCreateEditor() {
    setEditingRecord(null);
    setEditorVisible(true);
  }

  function openEditEditor(record: VaultRecord) {
    setSelectedId(null);
    setEditingRecord(record);
    setEditorVisible(true);
  }

  async function handleSaveRecord(draft: RecordDraft) {
    const ok = await apply({
      kind: "save-record",
      id: objectIdSchema.parse(editingRecord?.id ?? crypto.randomUUID()),
      baseRevision: editingRecord?.revision ?? null,
      draft,
      baseGenerationId: vault.generationId,
      baseKeyRevision: vault.keyRevision,
    });
    if (ok) {
      setEditorVisible(false);
      setEditingRecord(null);
    }
  }

  async function handleRecordAction(
    kind: "favorite" | "trash" | "restore" | "purge",
    record: VaultRecord,
  ) {
    const ok = await apply({
      kind,
      id: objectIdSchema.parse(record.id),
      baseRevision: record.revision,
    });
    if (ok && (kind === "trash" || kind === "purge" || kind === "restore")) {
      setSelectedId(null);
    }
  }

  async function handleCreateFolder(name: string) {
    await apply({ kind: "create-folder", name });
  }

  async function handleRenameFolder(folder: VaultFolder, name: string) {
    const meta = vault.objectRevisions.find(
      (item) => item.id === folder.id && item.kind === "folder",
    );
    if (!meta) return;
    await apply({
      kind: "rename-folder",
      id: meta.id,
      name,
      baseRevision: meta.revision,
      baseGenerationId: vault.generationId,
    });
  }

  async function handleDeleteFolder(folder: VaultFolder) {
    const ok = await apply({
      kind: "delete-folder",
      id: objectIdSchema.parse(folder.id),
      baseVaultRevision: vault.vaultRevision,
    });
    if (ok && scope === `folder:${folder.id}`) {
      setScope("all");
    }
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: palette.background }]}
    >
      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        <Text style={[styles.title, { color: palette.text }]}>Keyora</Text>
        <View style={styles.headerActions}>
          <Button
            label="文件夹"
            variant="secondary"
            compact
            palette={palette}
            onPress={() => setFoldersVisible(true)}
          />
          <Button
            label="锁定"
            variant="secondary"
            compact
            palette={palette}
            onPress={() => void lock()}
          />
          <Button
            label="设置"
            variant="secondary"
            compact
            palette={palette}
            onPress={() => setSettingsVisible(true)}
          />
        </View>
      </View>

      <View style={styles.controls}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索名称、用户名或网址…"
          placeholderTextColor={palette.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          style={[
            styles.searchInput,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              color: palette.text,
            },
          ]}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scopeRow}
        >
          <Chip
            label={`全部 (${vault.data.records.length - trashCount})`}
            active={scope === "all"}
            onPress={() => setScope("all")}
            palette={palette}
          />
          <Chip
            label="收藏"
            active={scope === "favorites"}
            onPress={() => setScope("favorites")}
            palette={palette}
          />
          {vault.data.folders.map((folder) => (
            <Chip
              key={folder.id}
              label={folder.name}
              active={scope === `folder:${folder.id}`}
              onPress={() => setScope(`folder:${folder.id}`)}
              palette={palette}
            />
          ))}
          <Chip
            label={`回收站 (${trashCount})`}
            active={scope === "trash"}
            onPress={() => setScope("trash")}
            palette={palette}
          />
        </ScrollView>

        {vault.write === "unknown" ? (
          <View style={styles.reconcileRow}>
            <Banner
              message="上一笔保存因网络中断状态未知，请选择核对并重试（保证不重复写入）。"
              kind="warning"
              palette={palette}
            />
            <View style={styles.reconcileActions}>
              <Button
                label="重试提交"
                compact
                loading={busy}
                palette={palette}
                onPress={() => void reconcile(true)}
              />
              <Button
                label="仅核对云端"
                variant="secondary"
                compact
                loading={busy}
                palette={palette}
                onPress={() => void reconcile(false)}
              />
            </View>
          </View>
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
      </View>

      <FlatList
        data={visibleRecords}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={busy}
            onRefresh={() => void refresh()}
            tintColor={palette.text}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {query.trim() ? "未找到匹配的账号" : "暂无记录"}
            </Text>
            <Text style={[styles.emptySubtitle, { color: palette.textMuted }]}>
              {scope === "trash"
                ? "回收站中的记录会保留 30 天后自动清理。"
                : "点击右下角「+」新建账号，或下拉同步云端数据。"}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setSelectedId(item.id)}
            style={({ pressed }) => [
              styles.rowCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <View style={styles.rowMain}>
              <View style={styles.rowTitleLine}>
                <Text
                  style={[styles.rowTitle, { color: palette.text }]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                {item.favorite ? (
                  <Text style={[styles.star, { color: palette.text }]}>★</Text>
                ) : null}
              </View>
              <Text
                style={[styles.rowSub, { color: palette.textMuted }]}
                numberOfLines={1}
              >
                {item.username || item.website || "未填写用户名"}
              </Text>
            </View>
            {item.deletedAt === null ? (
              <Button
                label="复制密码"
                variant="secondary"
                compact
                palette={palette}
                onPress={() => void copySecret(item.password, "密码")}
              />
            ) : null}
          </Pressable>
        )}
      />

      {scope !== "trash" ? (
        <Pressable
          onPress={openCreateEditor}
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: palette.primary,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
          accessibilityLabel="新建账号"
        >
          <Text style={[styles.fabText, { color: palette.primaryText }]}>
            +
          </Text>
        </Pressable>
      ) : null}

      <RecordDetailModal
        record={selectedRecord}
        folders={vault.data.folders}
        busy={busy}
        palette={palette}
        onClose={() => setSelectedId(null)}
        onEdit={openEditEditor}
        onCopy={copySecret}
        onToggleFavorite={(record) => handleRecordAction("favorite", record)}
        onTrash={(record) => handleRecordAction("trash", record)}
        onRestore={(record) => handleRecordAction("restore", record)}
        onPurge={(record) => handleRecordAction("purge", record)}
      />

      <RecordEditorModal
        visible={editorVisible}
        record={editingRecord}
        folders={vault.data.folders}
        busy={busy}
        palette={palette}
        onClose={() => {
          setEditorVisible(false);
          setEditingRecord(null);
        }}
        onSave={handleSaveRecord}
      />

      <FolderManagerModal
        visible={foldersVisible}
        folders={vault.data.folders}
        busy={busy}
        palette={palette}
        onClose={() => setFoldersVisible(false)}
        onCreate={handleCreateFolder}
        onRename={handleRenameFolder}
        onDelete={handleDeleteFolder}
      />

      <SettingsModal
        visible={settingsVisible}
        email={account?.user.email ?? ""}
        serverUrl={serverUrl}
        idleMinutes={idleMinutes}
        themeMode={themeMode}
        preventScreenCapture={preventScreenCapture}
        biometric={biometric}
        biometricEnabled={biometricEnabled}
        busy={busy}
        palette={palette}
        onClose={() => setSettingsVisible(false)}
        onChangeIdleMinutes={setIdleMinutes}
        onChangeThemeMode={setThemeMode}
        onToggleScreenCapture={setPreventScreenCapture}
        onToggleBiometric={setBiometricEnabled}
        onLock={lock}
        onSignOut={signOut}
        onRevokeAll={revokeAllSessions}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  headerActions: {
    flexDirection: "row",
    gap: 8,
  },
  controls: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  searchInput: {
    height: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  scopeRow: {
    gap: 8,
    paddingBottom: 4,
  },
  reconcileRow: {
    gap: 8,
  },
  reconcileActions: {
    flexDirection: "row",
    gap: 8,
  },
  listContent: {
    padding: 16,
    gap: 10,
    paddingBottom: 96,
  },
  rowCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  rowMain: {
    flex: 1,
    gap: 3,
  },
  rowTitleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: "600",
    flexShrink: 1,
  },
  star: {
    fontSize: 13,
  },
  rowSub: {
    fontSize: 13,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 28,
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  fabText: {
    fontSize: 28,
    lineHeight: 30,
    fontWeight: "400",
  },
});
