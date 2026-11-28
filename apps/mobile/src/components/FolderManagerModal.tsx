import type { VaultFolder } from "@keyora/core/domain/vault";
import { useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ColorPalette } from "../theme/tokens";
import { Button, ModalHeader, TextField } from "./ui";

export function FolderManagerModal({
  visible,
  folders,
  busy,
  palette,
  onClose,
  onCreate,
  onRename,
  onDelete,
}: {
  visible: boolean;
  folders: VaultFolder[];
  busy: boolean;
  palette: ColorPalette;
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (folder: VaultFolder, nextName: string) => Promise<void>;
  onDelete: (folder: VaultFolder) => Promise<void>;
}) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  async function handleCreate() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    await onCreate(trimmed);
    setNewName("");
  }

  async function handleRename(folder: VaultFolder) {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    await onRename(folder, trimmed);
    setEditingId(null);
    setEditingName("");
  }

  function confirmDelete(folder: VaultFolder) {
    Alert.alert(
      "删除文件夹",
      `删除文件夹「${folder.name}」后，里面的账号会保留并转为未分类，是否继续？`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "删除",
          style: "destructive",
          onPress: () => void onDelete(folder),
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
        <ModalHeader title="文件夹管理" onClose={onClose} palette={palette} />
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.createRow}>
            <View style={styles.flex}>
              <TextField
                label="新建文件夹"
                value={newName}
                onChangeText={setNewName}
                placeholder="输入文件夹名称"
                palette={palette}
              />
            </View>
            <Button
              label="添加"
              onPress={() => void handleCreate()}
              disabled={!newName.trim()}
              loading={busy}
              palette={palette}
            />
          </View>

          <View style={styles.list}>
            {folders.length === 0 ? (
              <Text style={[styles.empty, { color: palette.textMuted }]}>
                暂无文件夹
              </Text>
            ) : (
              folders.map((folder) => {
                const editing = editingId === folder.id;
                return (
                  <View
                    key={folder.id}
                    style={[
                      styles.item,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    {editing ? (
                      <View style={styles.editColumn}>
                        <TextField
                          label="重命名文件夹"
                          value={editingName}
                          onChangeText={setEditingName}
                          palette={palette}
                        />
                        <View style={styles.itemActions}>
                          <Button
                            label="取消"
                            variant="secondary"
                            compact
                            palette={palette}
                            onPress={() => setEditingId(null)}
                          />
                          <Button
                            label="保存"
                            compact
                            loading={busy}
                            palette={palette}
                            onPress={() => void handleRename(folder)}
                          />
                        </View>
                      </View>
                    ) : (
                      <>
                        <Text
                          style={[styles.folderName, { color: palette.text }]}
                        >
                          {folder.name}
                        </Text>
                        <View style={styles.itemActions}>
                          <Button
                            label="重命名"
                            variant="secondary"
                            compact
                            palette={palette}
                            onPress={() => {
                              setEditingId(folder.id);
                              setEditingName(folder.name);
                            }}
                          />
                          <Button
                            label="删除"
                            variant="danger"
                            compact
                            palette={palette}
                            onPress={() => confirmDelete(folder)}
                          />
                        </View>
                      </>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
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
  createRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
  },
  list: {
    gap: 10,
  },
  empty: {
    textAlign: "center",
    paddingVertical: 24,
    fontSize: 14,
  },
  item: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  editColumn: {
    flex: 1,
    gap: 10,
  },
  folderName: {
    fontSize: 15,
    fontWeight: "500",
    flex: 1,
  },
  itemActions: {
    flexDirection: "row",
    gap: 8,
  },
});
