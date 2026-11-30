import { objectIdSchema } from "@keyora/core/crypto/protocol";
import { websiteHref } from "@keyora/core/domain/vault";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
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
import { useMobileSession } from "@/session/use-mobile-session";
import { loadRotationReminder } from "@/storage/reminders";
import { colors, radius, spacing, useBrandColors } from "@/theme";

export function RecordDetailSheet({ recordId }: { recordId: string }) {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const { brand } = useBrandColors();
  const { vault, busy, apply, copySecret } = useMobileSession();

  const [revealed, setRevealed] = useState(false);
  const [reminderDate, setReminderDate] = useState<Date | null>(null);

  const openVault = vault.kind === "open" ? vault : null;

  const record = useMemo(
    () => openVault?.data.records.find((item) => item.id === recordId) ?? null,
    [openVault, recordId],
  );

  const folderName = useMemo(() => {
    if (!record || !openVault) return "未分类";
    return (
      openVault.data.folders.find((item) => item.id === record.folderId)
        ?.name ?? "未分类"
    );
  }, [openVault, record]);

  useEffect(() => {
    setRevealed(false);
    let active = true;
    if (!recordId) return undefined;
    void loadRotationReminder(recordId).then((date) => {
      if (active) setReminderDate(date);
    });
    return () => {
      active = false;
    };
  }, [recordId]);

  if (!record) {
    return (
      <View
        style={[
          styles.sheetRoot,
          {
            backgroundColor:
              process.env.EXPO_OS === "ios"
                ? "transparent"
                : colors.groupedBackground,
          },
        ]}
      >
        <StateView
          kind="empty"
          icon="key"
          title="记录不存在或已移除"
          actionTitle="关闭"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  const inTrash = record.deletedAt !== null;
  const href = websiteHref(record.website);
  const targetRecord = record;

  async function runAction(kind: "favorite" | "trash" | "restore" | "purge") {
    const ok = await apply({
      kind,
      id: objectIdSchema.parse(targetRecord.id),
      baseRevision: targetRecord.revision,
    });
    if (ok) {
      triggerSuccessHaptic();
      if (kind === "trash" || kind === "restore" || kind === "purge") {
        router.back();
      }
    }
  }

  function confirmTrash() {
    Alert.alert(
      "移入回收站",
      `确定将「${targetRecord.name}」移入回收站吗？30 天内可恢复。`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "移入回收站",
          style: "destructive",
          onPress: () => {
            triggerMediumImpact();
            void runAction("trash");
          },
        },
      ],
    );
  }

  function confirmPurge() {
    Alert.alert(
      "彻底删除",
      `彻底删除「${targetRecord.name}」后无法恢复，是否继续？`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "彻底删除",
          style: "destructive",
          onPress: () => {
            triggerMediumImpact();
            void runAction("purge");
          },
        },
      ],
    );
  }

  return (
    <View
      style={[
        styles.sheetRoot,
        {
          backgroundColor:
            process.env.EXPO_OS === "ios"
              ? "transparent"
              : colors.groupedBackground,
        },
      ]}
    >
      <View style={styles.sheetHeader}>
        <View style={styles.sheetTitleGroup}>
          <View style={styles.titleLine}>
            <ThemedText
              variant="title"
              numberOfLines={1}
              style={styles.titleText}
            >
              {record.name}
            </ThemedText>
            {record.favorite ? (
              <SymbolIcon name="star.fill" size={16} color={colors.favorite} />
            ) : null}
          </View>
          <ThemedText variant="footnote" numberOfLines={1}>
            {folderName}
            {inTrash ? " · 回收站中" : ""}
          </ThemedText>
        </View>

        <View style={styles.sheetHeaderActions}>
          {!inTrash ? (
            <ActionButton
              title="编辑"
              variant="secondary"
              size="sm"
              icon="pencil"
              onPress={() =>
                router.replace({
                  pathname: "/record/edit",
                  params: { id: record.id },
                })
              }
            />
          ) : null}
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="关闭详情"
            onPress={() => router.back()}
            style={[styles.closeBtn, { backgroundColor: colors.systemFill }]}
          >
            <SymbolIcon
              name="xmark"
              size={15}
              color={colors.label}
              weight="semibold"
            />
          </PressableScale>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.md },
        ]}
      >
        <GlassSurface cornerRadius={radius.lg} style={styles.detailCard}>
          <DetailFieldRow
            label="用户名"
            value={record.username || "—"}
            selectable
            actionIcon={record.username ? "doc.on.doc" : undefined}
            actionLabel={record.username ? "复制" : undefined}
            onAction={
              record.username
                ? () => {
                    triggerLightImpact();
                    void copySecret(record.username, "用户名");
                  }
                : undefined
            }
          />

          <View
            style={[styles.hairline, { backgroundColor: colors.separator }]}
          />

          <View style={styles.passwordSection}>
            <View style={styles.fieldBody}>
              <ThemedText variant="caption">密码</ThemedText>
              <ThemedText
                variant="mono"
                selectable={revealed}
                style={styles.fieldValue}
              >
                {revealed ? record.password : "••••••••••••"}
              </ThemedText>
            </View>
            <View style={styles.passwordButtons}>
              <ActionButton
                title={revealed ? "隐藏" : "显示"}
                variant="secondary"
                size="sm"
                icon={revealed ? "eye.slash" : "eye"}
                onPress={() => setRevealed((prev) => !prev)}
              />
              <ActionButton
                title="复制"
                size="sm"
                icon="doc.on.doc"
                onPress={() => void copySecret(record.password, "密码")}
              />
            </View>
          </View>

          <View
            style={[styles.hairline, { backgroundColor: colors.separator }]}
          />

          <DetailFieldRow
            label="网址"
            value={record.website || "—"}
            selectable
            actionIcon={href ? "safari" : undefined}
            actionLabel={href ? "打开" : undefined}
            onAction={href ? () => void Linking.openURL(href) : undefined}
          />

          {reminderDate ? (
            <>
              <View
                style={[styles.hairline, { backgroundColor: colors.separator }]}
              />
              <DetailFieldRow
                label="密码轮换提醒（本机）"
                value={reminderDate.toLocaleDateString("zh-CN", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              />
            </>
          ) : null}

          {record.notes ? (
            <>
              <View
                style={[styles.hairline, { backgroundColor: colors.separator }]}
              />
              <DetailFieldRow
                label="备注"
                value={record.notes}
                selectable
                actionIcon="doc.on.doc"
                actionLabel="复制"
                onAction={() => void copySecret(record.notes, "备注")}
              />
            </>
          ) : null}
        </GlassSurface>

        <View style={styles.actionGroup}>
          {!inTrash ? (
            <>
              <ActionButton
                title={record.favorite ? "取消收藏" : "加入收藏"}
                variant="secondary"
                icon={record.favorite ? "star.fill" : "star"}
                loading={busy}
                onPress={() => void runAction("favorite")}
              />
              <ActionButton
                title="移入回收站"
                variant="destructive"
                icon="trash"
                loading={busy}
                onPress={confirmTrash}
              />
            </>
          ) : (
            <>
              <ActionButton
                title="从回收站恢复"
                icon="arrow.uturn.backward"
                loading={busy}
                onPress={() => void runAction("restore")}
              />
              <ActionButton
                title="彻底删除"
                variant="destructive"
                icon="trash.fill"
                loading={busy}
                onPress={confirmPurge}
              />
            </>
          )}
        </View>

        <ThemedText
          variant="caption"
          style={[styles.metaFooter, { color: colors.tertiaryLabel }]}
        >
          修订版本 #{record.revision} · 剪贴板复制后 30 秒自动清空
        </ThemedText>

        <View
          style={{
            height: 1,
            backgroundColor: brand.hairline,
            opacity: 0,
          }}
        />
      </ScrollView>
    </View>
  );
}

function DetailFieldRow({
  label,
  value,
  selectable = false,
  actionIcon,
  actionLabel,
  onAction,
}: {
  label: string;
  value: string;
  selectable?: boolean;
  actionIcon?: "doc.on.doc" | "safari";
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.fieldRow}>
      <View style={styles.fieldBody}>
        <ThemedText variant="caption">{label}</ThemedText>
        <ThemedText
          variant="callout"
          selectable={selectable}
          style={styles.fieldValue}
        >
          {value}
        </ThemedText>
      </View>
      {actionLabel && onAction ? (
        <ActionButton
          title={actionLabel}
          variant="secondary"
          size="sm"
          icon={actionIcon}
          onPress={onAction}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheetRoot: {
    flex: 1,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.smMd,
    gap: spacing.smMd,
  },
  sheetTitleGroup: {
    flex: 1,
    gap: 2,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  titleText: {
    flexShrink: 1,
  },
  sheetHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    gap: spacing.md,
  },
  detailCard: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.smMd,
  },
  passwordSection: {
    gap: spacing.sm,
  },
  passwordButtons: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  fieldBody: {
    flex: 1,
    gap: spacing.xs,
  },
  fieldValue: {
    flexShrink: 1,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
  actionGroup: {
    gap: spacing.sm,
  },
  metaFooter: {
    textAlign: "center",
  },
});
