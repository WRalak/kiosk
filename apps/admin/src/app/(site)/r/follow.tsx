'use client';

import type { OrderStatus, RecipientReport } from '@kiosk/shared-types';
import { formatMoney, formatPhone } from '@kiosk/utilities';
import type { RecipientView } from '@kiosk/validation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { openLink, report } from './actions';

const EVERY = 20_000;
const STEPS: [OrderStatus[], string][] = [
  [['pending', 'accepted'], 'Sent to the shop'],
  [['preparing', 'ready'], 'Being prepared'],
  [['on_the_way'], 'On the way to you'],
  [['delivered'], 'Handed over'],
];
const OVER: OrderStatus[] = ['delivered', 'cancelled', 'rejected'];
const SAY: [RecipientReport, string, string][] = [
  ['not_expected', 'I’m not expecting this', 'They will be told that you aren’t expecting it.'],
  ['wrong_address', 'The address is wrong', 'They will be asked to correct it with KIOSK.'],
  ['cant_receive', 'I can’t be there', 'They will be asked to talk to you.'],
];

/** What the person receiving an order can see and do, without an account. */
export function Follow({ support }: { support: string }) {
  const [order, setOrder] = useState<RecipientView | null>(null);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [asking, setAsking] = useState<RecipientReport | null>(null);
  const [busy, start] = useTransition();

  const take = useCallback(async (answer: ReturnType<typeof openLink>) => {
    try {
      const got = await answer;
      if ('order' in got) {
        setOrder(got.order);
        setError('');
      } else {
        setError(got.error);
        setEnded(got.ended);
        if (got.ended) setOrder(null);
      }
    } catch {
      setError('KIOSK can’t be reached. Check your connection.');
    }
  }, []);
  const look = useCallback(() => take(openLink(window.location.hash.slice(1))), [take]);
  const over = order ? OVER.includes(order.status) : ended;
  useEffect(() => {
    if (over) return;
    const first = setTimeout(() => void look());
    const timer = setInterval(() => document.visibilityState === 'visible' && void look(), EVERY);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [look, over]);

  if (!order)
    return (
      <>
        <h1 className="mb-4 text-3xl">Your delivery</h1>
        <p role={error ? 'alert' : 'status'}>{error || 'Looking for your delivery…'}</p>
        {error && !ended && (
          <button className="btn btn-navy" onClick={() => void look()}>
            Try again
          </button>
        )}
        {error && <Help support={support} />}
      </>
    );

  const thing = order.gift ? 'gift' : 'order';
  const now = STEPS.findIndex(([when]) => when.includes(order.status));
  const stopped = order.status === 'cancelled' || order.status === 'rejected';
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <h1 className="mb-1 text-3xl">
          {`${order.from ?? 'Someone'} sent you ${order.gift ? 'a gift' : 'an order'}`}
        </h1>
        <p className="!mb-0 text-muted">
          {`For ${order.recipient}${order.estate ? `, ${order.estate}` : ''} · ${order.number}`}
        </p>
      </header>
      {error && (
        <p role="alert" className="font-semibold text-red-dark">
          {`${error} This may be out of date.`}
        </p>
      )}
      {order.message && (
        <blockquote className="card border-l-4 border-l-orange text-lg">{order.message}</blockquote>
      )}

      {stopped ? (
        <p role="status" className="card font-semibold">
          {`This ${thing} isn’t coming. There is nothing you need to do or pay.`}
        </p>
      ) : (
        <section className="card" aria-label="Where it is">
          <p role="status" className="!mb-3 text-xl font-bold">
            {STEPS[now]?.[1]}
            {order.etaMinutes !== null && !over && `, about ${order.etaMinutes} min`}
          </p>
          <ol className="!mb-0 space-y-2 !pl-0">
            {STEPS.map(([, label], i) => (
              <li
                key={label}
                className="flex items-center gap-3"
                aria-current={i === now ? 'step' : undefined}
              >
                <span
                  aria-hidden
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${
                    i <= now ? 'border-navy bg-navy text-white' : 'border-line'
                  }`}
                >
                  {i < now || (i === now && over) ? '✓' : i + 1}
                </span>
                <span className={i === now ? 'font-bold' : i < now ? '' : 'text-muted'}>{label}</span>
              </li>
            ))}
          </ol>
          {order.scheduledFor && now < 2 && (
            <p className="!mt-3 !mb-0">
              {`Planned for ${new Date(order.scheduledFor).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`}
            </p>
          )}
        </section>
      )}

      {order.pin && (
        <section className="card border-2 border-orange" aria-label="Your PIN">
          <p className="!mb-1 font-semibold">Your PIN</p>
          <p className="!mb-2 text-4xl font-bold tracking-[0.3em]">{order.pin}</p>
          <p className="!mb-0">
            {`Tell it to the person who brings your ${thing}, only once you have it in your hands. KIOSK never asks for it by phone.`}
          </p>
          {order.idAge && (
            <p className="!mt-2 !mb-0 font-semibold">
              {`Have your ID ready. You must be ${order.idAge} or older to receive this.`}
            </p>
          )}
        </section>
      )}
      {!over && (
        <p className="card">
          {order.cashToPay === null
            ? 'There is nothing to pay. If anyone asks you for money, don’t pay, and call KIOSK.'
            : `Have ${formatMoney(order.cashToPay)} in cash ready.`}
        </p>
      )}
      {order.rider && (
        <section className="card flex flex-wrap items-center justify-between gap-3" aria-label="Your rider">
          <div>
            <p className="!mb-0 font-bold">{order.rider.name}</p>
            <p className="!mb-0 text-muted">
              {['Your rider', order.rider.plate].filter(Boolean).join(' · ')}
            </p>
          </div>
          <a className="btn btn-navy" href={`tel:+${order.rider.phone}`}>
            {`Call ${formatPhone(order.rider.phone)}`}
          </a>
        </section>
      )}
      {(order.shop || order.items) && (
        <section className="card" aria-label="What is coming">
          {order.shop && <p className="!mb-1 font-bold">{`From ${order.shop}`}</p>}
          {order.items && (
            <ul className="!mb-0">
              {order.items.map((i) => (
                <li key={i.name}>{`${i.qty} × ${i.name}`}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!over && (
        <section aria-label="Something wrong?">
          <h2 className="mb-2 text-lg font-bold">Something wrong?</h2>
          <div className="flex flex-wrap gap-2">
            {SAY.filter(([what]) => !order.said.includes(what)).map(([what, label]) => (
              <button key={what} className="btn" onClick={() => setAsking(what)}>
                {label}
              </button>
            ))}
          </div>
          {asking && (
            <div className="card mt-3" role="group" aria-label="Are you sure?">
              <p className="font-semibold">{SAY.find(([w]) => w === asking)![2]}</p>
              <div className="flex gap-2">
                <button
                  className="btn btn-navy"
                  disabled={busy}
                  onClick={() =>
                    start(async () => {
                      await take(report(window.location.hash.slice(1), asking));
                      setAsking(null);
                    })
                  }
                >
                  {busy ? 'Sending…' : 'Tell them'}
                </button>
                <button className="btn" disabled={busy} onClick={() => setAsking(null)}>
                  Go back
                </button>
              </div>
            </div>
          )}
          {order.said.length > 0 && (
            <p role="status" className="!mt-3 !mb-0 font-semibold">
              {`We told whoever sent it: ${SAY.filter(([w]) => order.said.includes(w))
                .map(([, label]) =>
                  label.replace('I’m', 'you’re').replace('I can’t', 'you can’t').replace('The', 'the'),
                )
                .join(', ')}.`}
            </p>
          )}
        </section>
      )}
      <Help support={support} />
    </div>
  );
}

const Help = ({ support }: { support: string }) => (
  <p className="!mt-5">
    Need help? Call KIOSK on{' '}
    <a className="link" href={`tel:${support.replace(/[^\d+]/g, '')}`}>
      {support}
    </a>
    .
  </p>
);
