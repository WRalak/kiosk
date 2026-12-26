import type { Metadata } from 'next';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function Privacy() {
  const { SUPPORT_EMAIL, SUPPORT_PHONE } = env();
  return (
    <>
      <h1 className="mb-1 text-3xl">Privacy policy</h1>
      <p className="text-muted">Last updated 25 December 2026</p>
      <p>
        This explains what KIOSK collects, why, and what you can do about it. KIOSK follows Kenya’s Data
        Protection Act, 2019. We don’t sell your data, and the app has no third-party advertising or tracking.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your phone number and name.</strong> The number is your login. Your email is optional.
        </li>
        <li>
          <strong>Delivery addresses.</strong> The estate, building, landmark and map point you choose.
        </li>
        <li>
          <strong>If someone sends you an order:</strong> your name, phone number and address, which they give
          us. We use them only to bring that order, to text you about it and to prevent fraud.
        </li>
        <li>
          <strong>Orders, messages, ratings and support requests.</strong>
        </li>
        <li>
          <strong>Payments.</strong> The M-Pesa number used, the amount and the receipt. We never see your
          M-Pesa PIN.
        </li>
        <li>
          <strong>Location.</strong> Only while the app is open and only when you choose: to set an address,
          to set your shop’s location, or while you’re online as a rider. Never in the background.
        </li>
        <li>
          <strong>Photos.</strong> Only ones you add: product photos, documents, riders’ delivery photos, and
          photos you send to show what went wrong with an order. Only KIOSK staff who handle the problem can
          open those.
        </li>
        <li>
          <strong>From shops and riders who apply:</strong> national ID, business permit or driving licence
          and insurance, KRA PIN, and the number to be paid on.
        </li>
        <li>
          <strong>Technical records.</strong> Your IP address, type of device and a random id the app makes
          for itself, to keep accounts safe. Sign-in history is deleted after 7 days, or 90 for a successful
          sign-in. If the app breaks, it sends us what went wrong and the type of phone, without your name or
          number, and we delete that after 14 days. Each time it opens, it also sends how long that took and
          whether it last closed by itself. We count those together, without knowing whose phone it was.
        </li>
      </ul>
      <h2>Why we use it</h2>
      <ul>
        <li>To take, deliver and refund orders, and to pay shops and riders.</li>
        <li>To check who shops and riders are before they can work on KIOSK.</li>
        <li>To prevent fraud, and to keep the tax and payment records the law requires.</li>
        <li>To send order updates by SMS, and by notification if you switch them on.</li>
      </ul>
      <h2>Who sees it</h2>
      <ul>
        <li>
          The shop you order from sees your name, phone number, order and delivery address. A week after the
          order ends, it no longer sees your number, building or landmark.
        </li>
        <li>
          Riders offered your delivery see only the estate and roughly where. The one who takes it sees your
          name, phone number and address until it’s delivered.
        </li>
        <li>
          When you order for someone else, the rider sees that person’s details and not yours. The shop sees
          your name and theirs. The person who receives it sees your name only if you choose that or it is
          paid in cash, and never your number or how you paid. Whoever has the private link in their SMS can
          follow the delivery and see its PIN. The link stops working a week after the order ends.
        </li>
        <li>
          While you have an order, you see the rider’s name, photo, phone number and position, and the shop’s
          phone number.
        </li>
        <li>
          Safaricom handles M-Pesa payments. Our SMS, hosting, file storage, map and notification providers
          handle data only to run KIOSK. Some keep it outside Kenya, under agreements that protect it.
        </li>
        <li>KIOSK staff see only what their job needs, and what they open or change is recorded.</li>
        <li>We give data to authorities when the law requires it.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        We keep your account while you use it. When you delete it, you’re signed out everywhere at once and
        personal details are removed within 30 days. Payment and tax records stay only as long as Kenyan law
        requires, without your name or address.
      </p>
      <h2>Your choices</h2>
      <p>
        You can see and correct your details in the app, switch off notifications and location, and{' '}
        <a className="link" href="/delete-account">
          delete your account
        </a>
        . You can also ask for a copy of your data, or object to how we use it. If we don’t put something
        right, you can complain to the Office of the Data Protection Commissioner.
      </p>
      <h2>Children</h2>
      <p>KIOSK is for people aged 18 and over.</p>
      <h2>Contact</h2>
      <p>
        Call {SUPPORT_PHONE}
        {SUPPORT_EMAIL && ` or write to ${SUPPORT_EMAIL}`}, or use Support in the app.
      </p>
    </>
  );
}
