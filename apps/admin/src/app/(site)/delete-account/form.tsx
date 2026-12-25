'use client';

import { useActionState } from 'react';
import { deleteStep } from './actions';

export function DeleteForm() {
  const [now, action, busy] = useActionState(deleteStep, { step: 'phone', phone: '' });
  if (now.step === 'done')
    return (
      <div role="status" className="card">
        <h2 className="!mt-0">Your account is deleted</h2>
        <p className="!mb-0">Everything else we hold about you is removed by {now.removedBy}.</p>
      </div>
    );
  return (
    <form action={action} className="card mt-6 max-w-md space-y-4">
      {now.step === 'phone' ? (
        <div key="phone">
          <label className="label" htmlFor="phone">
            Phone number on the account
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            required
            className="field"
            placeholder="0712 345 678"
            defaultValue={now.phone}
          />
        </div>
      ) : (
        <div key="code">
          <label className="label" htmlFor="code">
            Code sent to {now.phone}
          </label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            className="field tracking-[0.3em]"
          />
          <p className="!mt-2 !mb-0 !text-[13px] text-muted">
            Entering the code deletes the account. This can’t be undone.
          </p>
        </div>
      )}
      {now.error && (
        <p role="alert" className="font-semibold text-red-dark">
          {now.error}
        </p>
      )}
      <div className="flex gap-2">
        <button className={`btn ${now.step === 'phone' ? 'btn-navy' : 'btn-red'}`} disabled={busy}>
          {busy ? 'Working…' : now.step === 'phone' ? 'Send code' : 'Delete my account'}
        </button>
        {now.step === 'code' && (
          <button className="btn" name="back" value="1" formNoValidate disabled={busy}>
            Use another number
          </button>
        )}
      </div>
    </form>
  );
}
