'use server';

import {
  deleteAccountResponse,
  okResponse,
  requestOtpBody,
  requestOtpResponse,
  verifyOtpBody,
  verifyOtpResponse,
} from '@kiosk/validation';
import { ApiFailure, call } from '@/lib/api';
import { date } from '@/lib/format';

export interface Step {
  step: 'phone' | 'code' | 'done';
  phone: string;
  error?: string;
  removedBy?: string;
}

/** The same sign-in as the app. The session exists only inside this call: it is never sent to the browser. */
export async function deleteStep(before: Step, form: FormData): Promise<Step> {
  if (form.get('back')) return { step: 'phone', phone: before.phone };
  try {
    if (before.step === 'phone') {
      const body = requestOtpBody.safeParse({ phone: form.get('phone') });
      if (!body.success) return { ...before, error: 'Enter a Kenyan phone number, such as 0712 345 678.' };
      const sent = await call('POST', '/v1/auth/otp', requestOtpResponse, body.data, null);
      return { step: 'code', phone: sent.phone };
    }
    const body = verifyOtpBody.safeParse({ phone: before.phone, code: form.get('code'), device: 'Website' });
    if (!body.success) return { ...before, error: 'Enter the 6-digit code.' };
    const { token } = await call('POST', '/v1/auth/verify', verifyOtpResponse, body.data, null);
    try {
      const { purgeAfter } = await call(
        'DELETE',
        '/v1/me',
        deleteAccountResponse,
        { confirmPhone: body.data.phone },
        token,
      );
      return { step: 'done', phone: '', removedBy: date(purgeAfter) };
    } catch (e) {
      await call('POST', '/v1/auth/logout', okResponse, undefined, token).catch(() => null);
      throw e;
    }
  } catch (e) {
    if (e instanceof ApiFailure) return { ...before, error: e.message };
    throw e;
  }
}
