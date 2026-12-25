import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Terms of use' };

export default function Terms() {
  return (
    <>
      <h1 className="mb-1 text-3xl">Terms of use</h1>
      <p className="text-muted">Last updated 22 December 2026</p>
      <h2>What KIOSK does</h2>
      <p>
        KIOSK connects you with independent shops and riders. The shop sells you the goods and is responsible
        for them. KIOSK runs the app, takes payment and arranges delivery. You must be 18 or over to have an
        account.
      </p>
      <h2>Prices and fees</h2>
      <p>
        Shops set their own prices. The app shows the items, delivery fee, service fee, any discount and the
        total before you order. Nothing is added afterwards.
      </p>
      <h2>Paying</h2>
      <p>
        You can pay by M-Pesa, or in cash where the app offers it. An M-Pesa order is placed with the shop
        once Safaricom confirms the payment. KIOSK never asks for your M-Pesa PIN or your sign-in code.
      </p>
      <h2>Delivery</h2>
      <p>
        Delivery times are estimates. Give the 4-digit PIN from the app to your rider or the shop only when
        you have your order. If the rider can’t reach you, the order may be closed and you may not get the
        delivery fee back.
      </p>
      <h2>Cancelling and refunds</h2>
      <p>
        You can cancel for free until the shop accepts. If the shop can’t fill a paid order, you get your
        money back. If something is wrong with an order, report it in the app within the time shown there.
        Approved refunds go to the M-Pesa number that paid.
      </p>
      <h2>Medicine and restricted goods</h2>
      <p>
        Prescription medicine needs a valid prescription, and goods for adults need proof of age at the door.
        Illegal goods can’t be sold on KIOSK.
      </p>
      <h2>Credit, points and codes</h2>
      <p>
        KIOSK credit, points and codes can be used only in the app, have no cash value and can expire. Rewards
        earned by inviting yourself, or with false accounts, are cancelled.
      </p>
      <h2>Shops and riders</h2>
      <p>
        Shops pay commission on delivered orders at the rate shown in their account, and are responsible for
        their licences and taxes. Riders are paid per delivery at the rates shown in the app, and must keep a
        valid licence and insurance. Cash collected from customers belongs to KIOSK until it’s handed in.
      </p>
      <h2>Keeping KIOSK safe</h2>
      <p>
        We may suspend an account that is used for fraud, abuse or unsafe goods. We’ll say why, and you can
        ask us to look again through Support.
      </p>
      <h2>Law</h2>
      <p>These terms follow the laws of Kenya, and don’t take away rights the law gives you.</p>
    </>
  );
}
