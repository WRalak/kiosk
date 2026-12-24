import type { Metadata } from 'next';
import { DeleteForm } from './form';

export const metadata: Metadata = { title: 'Delete your account' };

export default function DeleteAccount() {
  return (
    <>
      <h1 className="mb-4 text-3xl">Delete your KIOSK account</h1>
      <p>You can also do this in the app: Account → Privacy and data → Delete account.</p>
      <ul>
        <li>You’re signed out on every phone straight away.</li>
        <li>Your name, number, addresses and documents are removed within 30 days.</li>
        <li>Payment and tax records stay only as long as Kenyan law requires.</li>
        <li>KIOSK credit and points are lost.</li>
        <li>
          First finish or cancel open orders, hand in any delivery cash, and wait for payouts on their way.
        </li>
      </ul>
      <DeleteForm />
    </>
  );
}
