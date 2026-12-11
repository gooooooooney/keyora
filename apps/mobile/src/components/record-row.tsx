import type { VaultRecord } from "@keyora/core/domain/vault";
import { Link } from "expo-router";
import { memo, useRef } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated";
import {
  ActionMenu,
  type MenuAction,
  useActionMenu,
} from "@/components/action-menu";
import { triggerLightImpact, triggerMediumImpact } from "@/hooks/use-haptics";
import { colors, radius, spacing, useBrandColors } from "@/theme";
import { PressableScale } from "./pressable-scale";
import { SymbolIcon } from "./symbol-icon";
import { ThemedText } from "./themed-text";

type RecordRowProps = {
  record: VaultRecord;
  dismissKeyboardOnPress?: boolean;
  folderName?: string;
  isFirst?: boolean;
  isLast?: boolean;
  onCopyPassword: (record: VaultRecord) => void;
  onCopyUsername: (record: VaultRecord) => void;
  onToggleFavorite: (record: VaultRecord) => void;
  onTrash: (record: VaultRecord) => void;
  onRestore?: (record: VaultRecord) => void;
};

function SwipeActionButton({
  progress,
  label,
  icon,
  backgroundColor,
  color,
  onPress,
}: {
  progress: SharedValue<number>;
  label: string;
  icon: "doc.on.doc" | "trash.fill" | "arrow.uturn.backward";
  backgroundColor: string;
  color: string;
  onPress: () => void;
}) {
  const animStyle = useAnimatedStyle(() => {
    const scale = interpolate(
      progress.get(),
      [0, 0.7, 1],
      [0.9, 0.96, 1],
      Extrapolation.CLAMP,
    );
    const opacity = interpolate(
      progress.get(),
      [0, 0.4, 1],
      [0, 0.8, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity,
      transform: [{ scale }],
    };
  });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.swipeAction, { backgroundColor }]}
    >
      <Animated.View style={[styles.swipeActionInner, animStyle]}>
        <SymbolIcon name={icon} size={18} color={color} weight="semibold" />
        <ThemedText variant="caption" style={{ color }}>
          {label}
        </ThemedText>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Native vault record row:
 * - Pressable full-width highlight (no squishing on full-width list rows)
 * - Long-press preview and record actions
 * - UI-thread ReanimatedSwipeable for quick copy / trash / restore
 */
export const RecordRow = memo(function RecordRow({
  record,
  dismissKeyboardOnPress,
  folderName,
  isFirst = false,
  isLast = false,
  onCopyPassword,
  onCopyUsername,
  onToggleFavorite,
  onTrash,
  onRestore,
}: RecordRowProps) {
  const { isDark, brand } = useBrandColors();
  const actionMenu = useActionMenu();
  const swipeableRef = useRef<SwipeableMethods>(null);
  const rowBg = isDark ? brand.surfaceSolid : colors.secondaryGroupedBackground;
  const rowBorder = isDark ? brand.techBorder : brand.hairline;
  const inTrash = record.deletedAt !== null;
  const monogram = (record.name.trim()[0] ?? "K").toUpperCase();

  const actions: MenuAction[] = inTrash
    ? onRestore
      ? [
          {
            label: "从回收站恢复",
            icon: "arrow.uturn.backward",
            onPress: () => onRestore(record),
          },
        ]
      : []
    : [
        {
          label: "复制密码",
          icon: "key.fill",
          onPress: () => onCopyPassword(record),
        },
        ...(record.username
          ? [
              {
                label: "复制用户名",
                icon: "doc.on.doc" as const,
                onPress: () => onCopyUsername(record),
              },
            ]
          : []),
        {
          label: record.favorite ? "取消收藏" : "加入收藏",
          icon: "star",
          onPress: () => onToggleFavorite(record),
        },
        {
          label: "移入回收站",
          icon: "trash",
          destructive: true,
          onPress: () => onTrash(record),
        },
      ];
  const preview = (
    <View
      style={[
        styles.previewCard,
        { backgroundColor: colors.secondaryGroupedBackground },
      ]}
    >
      <View style={styles.previewHeader}>
        <View
          style={[
            styles.avatar,
            {
              backgroundColor: brand.techSoft,
              borderColor: brand.techBorder,
            },
          ]}
        >
          <ThemedText
            variant="headline"
            style={[styles.monogram, { color: brand.techCyan }]}
          >
            {monogram}
          </ThemedText>
        </View>
        <View style={styles.previewTitleWrap}>
          <View style={styles.titleRow}>
            <ThemedText
              variant="headline"
              style={styles.title}
              numberOfLines={1}
            >
              {record.name}
            </ThemedText>
            {record.favorite ? (
              <SymbolIcon name="star.fill" size={13} color={colors.favorite} />
            ) : null}
          </View>
          <ThemedText variant="caption" numberOfLines={1}>
            {folderName ?? "未分类"}
            {inTrash ? " · 回收站" : ""}
          </ThemedText>
        </View>
      </View>

      <View
        style={[styles.previewDivider, { backgroundColor: colors.separator }]}
      />

      <View style={styles.previewFields}>
        <View style={styles.previewField}>
          <ThemedText variant="caption">用户名</ThemedText>
          <ThemedText variant="subhead" numberOfLines={1}>
            {record.username || "—"}
          </ThemedText>
        </View>
        <View style={styles.previewField}>
          <ThemedText variant="caption">密码</ThemedText>
          <ThemedText variant="mono" numberOfLines={1}>
            ••••••••••••
          </ThemedText>
        </View>
        {record.website ? (
          <View style={styles.previewField}>
            <ThemedText variant="caption">网址</ThemedText>
            <ThemedText variant="footnote" numberOfLines={1}>
              {record.website}
            </ThemedText>
          </View>
        ) : null}
      </View>
    </View>
  );

  function openActions() {
    swipeableRef.current?.close();
    triggerLightImpact();
    actionMenu.open({ title: record.name, actions, preview });
  }

  const rowContent = (
    <Link
      href={{ pathname: "/record/[id]", params: { id: record.id } }}
      asChild
    >
      <Link.Trigger>
        <Pressable
          onLongPress={process.env.EXPO_OS === "ios" ? undefined : openActions}
          accessibilityActions={[{ name: "showMenu", label: "显示账号操作" }]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "showMenu") openActions();
          }}
          onPressIn={dismissKeyboardOnPress ? Keyboard.dismiss : undefined}
          accessibilityRole="button"
          accessibilityLabel={`${record.name}，${record.username || record.website || "未填写用户名"}`}
          style={styles.pressableFill}
        >
          {({ pressed }) => (
            <View
              style={[
                styles.row,
                {
                  backgroundColor: pressed ? brand.rowHighlight : rowBg,
                },
              ]}
            >
              <View
                style={[
                  styles.avatar,
                  {
                    backgroundColor: brand.techSoft,
                    borderColor: brand.techBorder,
                  },
                ]}
              >
                <ThemedText
                  variant="headline"
                  style={[styles.monogram, { color: brand.techCyan }]}
                >
                  {monogram}
                </ThemedText>
              </View>

              <View style={styles.body}>
                <View style={styles.titleRow}>
                  <ThemedText
                    variant="headline"
                    style={styles.title}
                    numberOfLines={1}
                  >
                    {record.name}
                  </ThemedText>
                  {record.favorite ? (
                    <SymbolIcon
                      name="star.fill"
                      size={13}
                      color={colors.favorite}
                    />
                  ) : null}
                </View>
                <View style={styles.metaRow}>
                  <ThemedText
                    variant="subhead"
                    style={styles.subtitle}
                    numberOfLines={1}
                  >
                    {record.username || record.website || "未填写用户名"}
                  </ThemedText>
                  {folderName ? (
                    <ThemedText variant="caption" numberOfLines={1}>
                      · {folderName}
                    </ThemedText>
                  ) : null}
                </View>
              </View>

              {!inTrash ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`复制 ${record.name} 的密码`}
                  haptic
                  onPress={(event) => {
                    event.stopPropagation();
                    onCopyPassword(record);
                  }}
                  style={[
                    styles.quickCopy,
                    {
                      backgroundColor: brand.techSoft,
                      borderWidth: 1,
                      borderColor: brand.techBorder,
                    },
                  ]}
                >
                  <SymbolIcon
                    name="doc.on.doc"
                    size={15}
                    color={brand.techCyan}
                    weight="semibold"
                  />
                </PressableScale>
              ) : (
                <SymbolIcon
                  name="chevron.right"
                  size={14}
                  color={colors.tertiaryLabel}
                />
              )}
            </View>
          )}
        </Pressable>
      </Link.Trigger>
      <Link.Preview style={{ width: 320, height: 216 }}>{preview}</Link.Preview>
      <Link.Menu>
        {actions.map((action) => (
          <Link.MenuAction
            key={action.label}
            title={action.label}
            icon={action.icon}
            destructive={action.destructive}
            onPress={() => {
              if (action.destructive) triggerMediumImpact();
              else triggerLightImpact();
              action.onPress();
            }}
          />
        ))}
      </Link.Menu>
    </Link>
  );

  return (
    <View
      style={[
        styles.clipContainer,
        isFirst && styles.firstRadius,
        isLast && styles.lastRadius,
        {
          borderColor: rowBorder,
          borderTopWidth: isFirst ? 1 : 0,
          borderBottomWidth: isLast ? 1 : 0,
        },
      ]}
    >
      <ReanimatedSwipeable
        ref={swipeableRef}
        friction={2}
        overshootRight={false}
        rightThreshold={48}
        containerStyle={{ backgroundColor: rowBg }}
        childrenContainerStyle={{
          backgroundColor: rowBg,
        }}
        onSwipeableWillOpen={() => triggerLightImpact()}
        renderRightActions={(progress) => (
          <View style={styles.swipeTray}>
            {!inTrash ? (
              <>
                <SwipeActionButton
                  progress={progress}
                  label="复制"
                  icon="doc.on.doc"
                  backgroundColor={brand.copyBg}
                  color={colors.onTint}
                  onPress={() => {
                    swipeableRef.current?.close();
                    triggerLightImpact();
                    onCopyPassword(record);
                  }}
                />
                <SwipeActionButton
                  progress={progress}
                  label="回收站"
                  icon="trash.fill"
                  backgroundColor={brand.destructiveBg}
                  color={colors.onTint}
                  onPress={() => {
                    swipeableRef.current?.close();
                    triggerMediumImpact();
                    onTrash(record);
                  }}
                />
              </>
            ) : onRestore ? (
              <SwipeActionButton
                progress={progress}
                label="恢复"
                icon="arrow.uturn.backward"
                backgroundColor={brand.copyBg}
                color={colors.onTint}
                onPress={() => {
                  swipeableRef.current?.close();
                  triggerLightImpact();
                  onRestore(record);
                }}
              />
            ) : null}
          </View>
        )}
      >
        {rowContent}
      </ReanimatedSwipeable>
      <ActionMenu menu={actionMenu.menu} close={actionMenu.close} />
      {!isLast ? (
        <View
          style={[styles.separator, { backgroundColor: colors.separator }]}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  clipContainer: {
    overflow: "hidden",
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  firstRadius: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderCurve: "continuous",
  },
  lastRadius: {
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
    borderCurve: "continuous",
  },
  pressableFill: {
    width: "100%",
  },
  row: {
    width: "100%",
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smMd,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  monogram: {
    fontSize: 16,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  title: {
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  subtitle: {
    flexShrink: 1,
  },
  quickCopy: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md + 40 + spacing.smMd,
  },
  swipeTray: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  swipeAction: {
    width: 76,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeActionInner: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
  },
  previewCard: {
    flex: 1,
    padding: spacing.md,
    gap: spacing.smMd,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  previewTitleWrap: {
    flex: 1,
    gap: 2,
  },
  previewDivider: {
    height: StyleSheet.hairlineWidth,
  },
  previewFields: {
    gap: spacing.sm,
  },
  previewField: {
    gap: 2,
  },
});
