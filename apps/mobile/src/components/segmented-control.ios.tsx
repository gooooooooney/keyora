import { Host } from "@expo/ui";
import { Picker, Text } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { StyleSheet } from "react-native";
import { triggerSelectionHaptic } from "@/hooks/use-haptics";
import type { SegmentedControlProps } from "./segmented-control";

export type {
  SegmentedControlProps,
  SegmentedOption,
} from "./segmented-control";

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  colorScheme,
}: SegmentedControlProps<T>) {
  return (
    <Host
      matchContents={{ vertical: true }}
      colorScheme={colorScheme}
      style={styles.host}
    >
      <Picker
        label={accessibilityLabel}
        selection={value}
        onSelectionChange={(next) => {
          if (typeof next !== "string" || next === value) return;
          triggerSelectionHaptic();
          onChange(next as T);
        }}
        modifiers={[pickerStyle("segmented")]}
      >
        {options.map((option) => (
          <Text key={option.value} modifiers={[tag(option.value)]}>
            {option.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    width: "100%",
  },
});
