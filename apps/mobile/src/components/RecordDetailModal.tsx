import {
  type VaultFolder,
  type VaultRecord,
  websiteHref,
} from "@keyora/core/domain/vault";
import { useState } from "react";
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ColorPalette } from "../theme/tokens";
import { Button, ModalHeader } from "./ui";

export function RecordDetailModal({
  record,
  folders,
  busy,
  palette,
  onClose,
  onEdit,
  onCopy,
  onToggleFavorite,
  onTrash,
  onRestore,
  onPurge,
}: {
  record: VaultRecord | null;
  folders: VaultFolder[];
  busy: boolean;
  palette: ColorPalette;
  onClose: () => void;
  onEdit: (record: VaultRecord) => void;
  onCopy: (value: string, label: string) => Promise<void>;
  onToggleFavorite: (record: VaultRecord) => Promise<void>;
  onTrash: (record: VaultRecord) => Promise<void>;
  onRestore: (record: VaultRecord) => Promise<void>;
  onPurge: (record: VaultRecord) => Promise<void>;
}) {
  const [revealedRecordId, setRevealedRecordId] = useState<string | null>(null);

  if (!record) return null;

  const revealed = revealedRecordId === record.id;

  const folderName =
    folders.find((item) => item.id === record.folderId)?.name ?? "未分类";
  const href = websiteHref(record.website);
  const inTrash = record.deletedAt !== null;

  function confirmTrash() {
    if (!record) return;
    Alert.alert(
      "移入回收站",
      `确定将「${record.name}」移入回收站吗？30 天内可恢复。`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "移入回收站",
          style: "destructive",
          onPress: () => void onTrash(record),
        },
      ],
    );
  }

  function confirmPurge() {
    if (!record) return;
    Alert.alert(
      "彻底删除",
      `彻底删除「${record.name}」后无法恢复，是否继续？`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "彻底删除",
          style: "destructive",
          onPress: () => void onPurge(record),
        },
      ],
    );
  }

  return (
    <Modal
      visible={Boolean(record)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={[styles.container, { backgroundColor: palette.background }]}
      >
        <ModalHeader
          title={record.name}
          onClose={onClose}
          palette={palette}
          rightSlot={
            !inTrash ? (
              <Pressable onPress={() => onEdit(record)} hitSlop={8}>
                <Text style={[styles.headerAction, { color: palette.text }]}>
                  编辑
                </Text>
              </Pressable>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <DetailRow
              label="用户名"
              value={record.username || "—"}
              palette={palette}
              actionLabel={record.username ? "复制" : undefined}
              onAction={
                record.username
                  ? () => void onCopy(record.username, "用户名")
                  : undefined
              }
            />

            <View
              style={[styles.divider, { backgroundColor: palette.border }]}
            />

            <View style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={[styles.rowLabel, { color: palette.textMuted }]}>
                  密码
                </Text>
                <Text
                  selectable={revealed}
                  style={[
                    styles.rowValue,
                    styles.mono,
                    { color: palette.text },
                  ]}
                >
                  {revealed ? record.password : "••••••••••••"}
                </Text>
              </View>
              <View style={styles.rowActions}>
                <Button
                  label={revealed ? "隐藏" : "显示"}
                  variant="secondary"
                  compact
                  palette={palette}
                  onPress={() =>
                    setRevealedRecordId((prev) =>
                      prev === record.id ? null : record.id,
                    )
                  }
                />
                <Button
                  label="复制"
                  variant="primary"
                  compact
                  palette={palette}
                  onPress={() => void onCopy(record.password, "密码")}
                />
              </View>
            </View>

            <View
              style={[styles.divider, { backgroundColor: palette.border }]}
            />

            <DetailRow
              label="网址"
              value={record.website || "—"}
              palette={palette}
              actionLabel={href ? "打开" : undefined}
              onAction={href ? () => void Linking.openURL(href) : undefined}
            />

            <View
              style={[styles.divider, { backgroundColor: palette.border }]}
            />

            <DetailRow label="文件夹" value={folderName} palette={palette} />

            {record.notes ? (
              <>
                <View
                  style={[styles.divider, { backgroundColor: palette.border }]}
                />
                <DetailRow
                  label="备注"
                  value={record.notes}
                  palette={palette}
                  actionLabel="复制"
                  onAction={() => void onCopy(record.notes, "备注")}
                />
              </>
            ) : null}
          </View>

          {!inTrash ? (
            <View style={styles.actions}>
              <Button
                label={record.favorite ? "取消收藏" : "加入收藏"}
                variant="secondary"
                loading={busy}
                palette={palette}
                onPress={() => void onToggleFavorite(record)}
              />
              <Button
                label="移入回收站"
                variant="danger"
                loading={busy}
                palette={palette}
                onPress={confirmTrash}
              />
            </View>
          ) : (
            <View style={styles.actions}>
              <Button
                label="从回收站恢复"
                variant="primary"
                loading={busy}
                palette={palette}
                onPress={() => void onRestore(record)}
              />
              <Button
                label="彻底删除"
                variant="danger"
                loading={busy}
                palette={palette}
                onPress={confirmPurge}
              />
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  palette,
  actionLabel,
  onAction,
}: {
  label: string;
  value: string;
  palette: ColorPalette;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowBody}>
        <Text style={[styles.rowLabel, { color: palette.textMuted }]}>
          {label}
        </Text>
        <Text selectable style={[styles.rowValue, { color: palette.text }]}>
          {value}
        </Text>
      </View>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          variant="secondary"
          compact
          palette={palette}
          onPress={onAction}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerAction: {
    fontSize: 15,
    fontWeight: "600",
  },
  content: {
    padding: 16,
    gap: 18,
    paddingBottom: 40,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    gap: 12,
  },
  rowBody: {
    flex: 1,
    gap: 4,
  },
  rowLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  rowValue: {
    fontSize: 15,
    lineHeight: 21,
  },
  mono: {
    fontFamily: "Courier",
  },
  rowActions: {
    flexDirection: "row",
    gap: 8,
  },
  divider: {
    height: 1,
  },
  actions: {
    gap: 10,
  },
});
