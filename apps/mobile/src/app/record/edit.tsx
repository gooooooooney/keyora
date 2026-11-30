import { useLocalSearchParams } from "expo-router";
import { RecordEditorSheet } from "@/screens/vault/record-editor-sheet";

export default function RecordEditorRoute() {
  const { id, folderId } = useLocalSearchParams<{
    id?: string;
    folderId?: string;
  }>();
  return <RecordEditorSheet recordId={id} initialFolderId={folderId} />;
}
