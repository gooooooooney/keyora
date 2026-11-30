import { useLocalSearchParams } from "expo-router";
import { FolderDetailScreen } from "@/screens/folders/folder-detail-screen";

export default function FolderDetailRoute() {
  const { folderId } = useLocalSearchParams<{ folderId: string }>();
  return <FolderDetailScreen folderId={folderId ?? ""} />;
}
