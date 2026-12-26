import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { Order } from '../models/marketplace';
import { safeEqual } from './crypto';
import { noteOrder } from './order-record';
import { consume } from './rate-limit';
import { attachFile } from './storage';

/** How someone shows that the customer has the order: a KIOSK rider, the shop's own staff, or the shop's counter. */
export type Proof = { how: 'pin'; pin: string } | { how: 'photo'; key: string };

/** Checks it here, on the server. The right PIN is never sent to whoever hands the order over. */
export async function checkProof(
  deps: Deps,
  orderId: string,
  proof: Proof,
  accountId: string,
): Promise<void> {
  if (proof.how === 'photo') return void (await attachFile(deps.storage, proof.key, 'proof', accountId));
  // Five tries, then only a photo will do.
  await consume(`pin:${orderId}`, 5, 86_400, 'Too many wrong PINs. Use photo proof instead.');
  const { deliveryPinHash, recipient } = await Order.findById(orderId).select('+deliveryPinHash').orFail();
  if (!safeEqual(deps.vault.hash('delivery-pin', `${orderId}:${proof.pin}`), deliveryPinHash ?? '')) {
    // The number that was tried is never written down.
    await noteOrder(orderId, 'pin_wrong');
    throw new ApiError(
      400,
      'WRONG_PIN',
      recipient
        ? 'That PIN isn’t right. Ask them to check the SMS from KIOSK, or the link in it.'
        : 'That PIN isn’t right. Ask the customer to check their app.',
    );
  }
}
