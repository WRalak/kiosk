import { uploadResponse } from '@kiosk/validation';
import * as DocumentPicker from 'expo-document-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { t } from './i18n';
import { api, ApiError, OfflineError } from '@kiosk/api-client';
import { reachable } from '@kiosk/api-client/config';

type Kind = 'document' | 'product' | 'proof';
export interface Picked {
  uri: string;
  type: string;
  width?: number;
  height?: number;
}
/** The longest side worth sending, in pixels. Small print on a permit has to stay readable. */
const LONGEST: Record<Kind, number> = { product: 1600, proof: 1280, document: 2200 };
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
  return file
    ? { uri: file.uri, type: file.mimeType ?? 'image/jpeg', width: file.width, height: file.height }
    : null;
};

/** Smaller, so it sends on a slow connection, and saved afresh, which drops where and when it was taken. */
async function prepare(purpose: Kind, file: Picked): Promise<Picked> {
  if (!file.type.startsWith('image/')) return file;
  const { width = 0, height = 0 } = file;
  const longest = LONGEST[purpose];
  const context = ImageManipulator.manipulate(file.uri);
  if (Math.max(width, height) > longest)
    context.resize(width >= height ? { width: longest } : { height: longest });
  const image = await context.renderAsync();
  const { uri } = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG });
  return { uri, type: 'image/jpeg' };
}
export async function chooseFile(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ALLOWED, copyToCacheDirectory: true });
  const file = r.assets?.[0];
  return file ? { uri: file.uri, type: file.mimeType ?? '' } : null;
}

/** Straight to storage through a one-time link. Returns the key to send with the form. */
export async function upload(purpose: Kind, picked: Picked): Promise<string> {
  if (!ALLOWED.includes(picked.type) && !picked.type.startsWith('image/'))
    throw new Error(t('file.wrongKind'));
  const file = await prepare(purpose, picked).catch(() => {
    throw new Error(t('file.wrongKind'));
  });
  const blob = await (await fetch(file.uri)).blob();
  const { key, url } = await api('POST', '/v1/uploads', uploadResponse, {
    purpose,
    contentType: file.type,
    size: blob.size,
  });
  const res = await fetch(reachable(url), {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: blob,
  }).catch(() => {
    throw new OfflineError();
  });
  if (!res.ok) throw new ApiError(res.status, 'UPLOAD_FAILED', t('file.failed'));
  return key;
}
