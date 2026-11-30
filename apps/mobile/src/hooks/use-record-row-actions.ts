import { objectIdSchema } from "@keyora/core/crypto/protocol";
import type { VaultRecord } from "@keyora/core/domain/vault";
import { useCallback } from "react";
import { Alert } from "react-native";
import { useMobileSession } from "@/session/use-mobile-session";

export function useRecordRowActions() {
  const apply = useMobileSession((state) => state.apply);
  const copySecret = useMobileSession((state) => state.copySecret);

  const update = useCallback(
    (kind: "favorite" | "trash" | "restore", record: VaultRecord) =>
      apply({
        kind,
        id: objectIdSchema.parse(record.id),
        baseRevision: record.revision,
      }),
    [apply],
  );

  const onTrash = useCallback(
    (record: VaultRecord) => {
      Alert.alert(
        "移入回收站",
        `确定将「${record.name}」移入回收站吗？30 天内可恢复。`,
        [
          { text: "取消", style: "cancel" },
          {
            text: "移入回收站",
            style: "destructive",
            onPress: () => void update("trash", record),
          },
        ],
      );
    },
    [update],
  );

  const onCopyPassword = useCallback(
    (record: VaultRecord) => void copySecret(record.password, "密码"),
    [copySecret],
  );
  const onCopyUsername = useCallback(
    (record: VaultRecord) => void copySecret(record.username, "用户名"),
    [copySecret],
  );
  const onToggleFavorite = useCallback(
    (record: VaultRecord) => void update("favorite", record),
    [update],
  );
  const onRestore = useCallback(
    (record: VaultRecord) => void update("restore", record),
    [update],
  );

  return {
    onCopyPassword,
    onCopyUsername,
    onToggleFavorite,
    onTrash,
    onRestore,
  };
}
