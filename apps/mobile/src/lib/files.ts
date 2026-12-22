import { uploadResponse } from '@kiosk/shared';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { t } from '@/i18n';
import { api, ApiError, OfflineError } from './api';

type Kind = 'document' | 'product' | 'proof';
export interface Picked {
  uri: string;
  type: string;
}
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** The phone asks for camera access here, the first time someone taps "Take photo", and never earlier. */
export async function takePhoto(): Promise<Picked | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new Error(t('file.cameraOff'));
  return fromResult(
    await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6, exif: false }),
  );
}
/** The system's own photo picker: KIOSK sees only what is chosen, so no permission is needed. */
export const choosePhoto = async () =>
  fromResult(
    await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, exif: false }),
  );
const fromResult = (r: ImagePicker.ImagePickerResult): Picked | null => {
  const file = r.assets?.[0];
  return file ? { uri: file.uri, type: file.mimeType ?? 'image/jpeg' } : null;
};
export async function chooseFile(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ALLOWED, copyToCacheDirectory: true });
  const file = r.assets?.[0];
  return file ? { uri: file.uri, type: file.mimeType ?? '' } : null;
}

/** Straight to storage through a one-time link. Returns the key to send with the form. */
export async function upload(purpose: Kind, file: Picked): Promise<string> {
  if (!ALLOWED.includes(file.type)) throw new Error(t('file.wrongKind'));
  const blob = await (await fetch(file.uri)).blob();
  const { key, url } = await api('POST', '/v1/uploads', uploadResponse, {
    purpose,
    contentType: file.type,
    size: blob.size,
  });
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: blob }).catch(
    () => {
      throw new OfflineError();
    },
  );
  if (!res.ok) throw new ApiError(res.status, 'UPLOAD_FAILED', t('file.failed'));
  return key;
}
