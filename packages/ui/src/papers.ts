import * as DocumentPicker from 'expo-document-picker';
import { ALLOWED, type Picked } from './files';

/** Apart from the photos, because the customer app has no file picker. */
export async function chooseFile(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: [...ALLOWED], copyToCacheDirectory: true });
  const file = r.assets?.[0];
  return file ? { uri: file.uri, type: file.mimeType ?? '' } : null;
}
