import { Linking, Share } from 'react-native';

/**
 * Opens WhatsApp with a message ready to send. The person picks who gets it, and KIOSK never learns who. Phones
 * without WhatsApp get the usual share sheet. Never put anybody's number, address or PIN in a message.
 */
export async function shareOnWhatsApp(text: string): Promise<void> {
  try {
    await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`);
  } catch {
    await Share.share({ message: text });
  }
}
