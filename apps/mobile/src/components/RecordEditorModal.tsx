import { generatePassword } from "@keyora/core/domain/password";
import type {
  RecordDraft,
  VaultFolder,
  VaultRecord,
} from "@keyora/core/domain/vault";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ColorPalette } from "../theme/tokens";
import { Button, Chip, ModalHeader, TextField } from "./ui";

export function RecordEditorModal({
  visible,
  record,
  folders,
  busy,
  palette,
  onClose,
  onSave,
}: {
  visible: boolean;
  record: VaultRecord | null;
  folders: VaultFolder[];
  busy: boolean;
  palette: ColorPalette;
  onClose: () => void;
  onSave: (draft: RecordDraft) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [notes, setNotes] = useState("");
  const [folderId, setFolderId] = useState<string | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(record?.name ?? "");
    setUsername(record?.username ?? "");
    setPassword(record?.password ?? "");
    setWebsite(record?.website ?? "");
    setNotes(record?.notes ?? "");
    setFolderId(record?.folderId ?? null);
    setFavorite(record?.favorite ?? false);
    setShowPassword(false);
    setLocalError(null);
  }, [visible, record]);

  function handleGenerate() {
    setPassword(generatePassword(20, ["lower", "upper", "digits", "symbols"]));
    setShowPassword(true);
  }

  async function handleSubmit() {
    if (!name.trim()) {
      setLocalError("请输入账号名称。");
      return;
    }
    if (!password) {
      setLocalError("请输入密码或点击随机生成。");
      return;
    }
    setLocalError(null);
    await onSave({
      name: name.trim(),
      username: username.trim(),
      password,
      website: website.trim(),
      notes,
      folderId,
      favorite,
    });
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
        <ModalHeader
          title={record ? "编辑账号" : "新建账号"}
          onClose={onClose}
          palette={palette}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {localError ? (
              <Text style={[styles.errorText, { color: palette.danger }]}>
                {localError}
              </Text>
            ) : null}

            <TextField
              label="名称 *"
              value={name}
              onChangeText={setName}
              placeholder="例如 GitHub、Gmail"
              palette={palette}
            />

            <TextField
              label="用户名 / 邮箱"
              value={username}
              onChangeText={setUsername}
              placeholder="输入登录账号"
              autoCapitalize="none"
              autoCorrect={false}
              palette={palette}
            />

            <TextField
              label="密码 *"
              value={password}
              onChangeText={setPassword}
              placeholder="输入或生成强密码"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              palette={palette}
              rightSlot={
                <View style={styles.inlineActions}>
                  <Pressable onPress={() => setShowPassword((prev) => !prev)}>
                    <Text
                      style={[styles.linkText, { color: palette.textMuted }]}
                    >
                      {showPassword ? "隐藏" : "显示"}
                    </Text>
                  </Pressable>
                  <Pressable onPress={handleGenerate}>
                    <Text style={[styles.linkText, { color: palette.text }]}>
                      随机生成
                    </Text>
                  </Pressable>
                </View>
              }
            />

            <TextField
              label="网址"
              value={website}
              onChangeText={setWebsite}
              placeholder="https://example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              palette={palette}
            />

            <View style={styles.section}>
              <Text style={[styles.label, { color: palette.text }]}>
                文件夹
              </Text>
              <View style={styles.chipWrap}>
                <Chip
                  label="未分类"
                  active={folderId === null}
                  onPress={() => setFolderId(null)}
                  palette={palette}
                />
                {folders.map((folder) => (
                  <Chip
                    key={folder.id}
                    label={folder.name}
                    active={folderId === folder.id}
                    onPress={() => setFolderId(folder.id)}
                    palette={palette}
                  />
                ))}
              </View>
            </View>

            <View
              style={[
                styles.switchRow,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text style={[styles.label, { color: palette.text }]}>
                加入收藏
              </Text>
              <Switch value={favorite} onValueChange={setFavorite} />
            </View>

            <TextField
              label="备注"
              value={notes}
              onChangeText={setNotes}
              placeholder="安全问题、恢复码或其他备注"
              multiline
              palette={palette}
            />

            <Button
              label={record ? "加密并保存修改" : "加密并保存账号"}
              onPress={() => void handleSubmit()}
              loading={busy}
              palette={palette}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  errorText: {
    fontSize: 13,
  },
  inlineActions: {
    flexDirection: "row",
    gap: 14,
  },
  linkText: {
    fontSize: 13,
    fontWeight: "600",
  },
  section: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
});
