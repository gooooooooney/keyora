import { useLocalSearchParams } from "expo-router";
import { RecordDetailSheet } from "@/screens/vault/record-detail-sheet";

export default function RecordDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecordDetailSheet recordId={id ?? ""} />;
}
