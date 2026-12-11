import { Host } from "@expo/ui";
import {
  SegmentedButton,
  SingleChoiceSegmentedButtonRow,
  Text,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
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
  colorScheme,
}: SegmentedControlProps<T>) {
  return (
    <Host
      matchContents={{ vertical: true }}
      colorScheme={colorScheme}
      style={styles.host}
    >
      <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <SegmentedButton
              key={option.value}
              selected={active}
              onClick={() => {
                if (active) return;
                triggerSelectionHaptic();
                onChange(option.value);
              }}
            >
              <SegmentedButton.Label>
                <Text>{option.label}</Text>
              </SegmentedButton.Label>
            </SegmentedButton>
          );
        })}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    width: "100%",
  },
});
