import { useLocalSearchParams } from "expo-router";
import { FolderEditorSheet } from "@/screens/folders/folder-editor-sheet";

export default function FolderSheetRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <FolderEditorSheet folderId={id} />;
}
