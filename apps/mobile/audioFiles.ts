import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
export async function readAudio(uri: string) {
  if (Platform.OS !== "web")
    return FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  const blob = await (await fetch(uri)).blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read recording."));
    reader.readAsDataURL(blob);
  });
}
export async function audioFile(audio: string) {
  if (Platform.OS === "web") return `data:audio/mp3;base64,${audio}`;
  const uri = FileSystem.cacheDirectory + `avello-${Date.now()}.mp3`;
  await FileSystem.writeAsStringAsync(uri, audio, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return uri;
}
export async function removeAudio(uri: string) {
  if (Platform.OS !== "web")
    await FileSystem.deleteAsync(uri, { idempotent: true });
  else if (uri.startsWith("blob:")) URL.revokeObjectURL(uri);
}
