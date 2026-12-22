import { normalisePhone, objectId, paymentStatusResponse, simulateBody, stkBody } from '@kiosk/shared';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Order } from '../models/marketplace';
import { safeEqual } from '../services/crypto';
import { handleCallback, paymentStatus, payWithCash, simulateOutcome, startStk } from '../services/payments';

export function paymentRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = { tag: 'Payments', security: 'session', use: requireRole('customer') } as const;
  const params = z.object({ orderId: objectId });
  const own = async (orderId: string, req: Request) => {
    const order = await Order.findOne({ _id: orderId, customerId: auth(req).account._id });
    if (!order) throw notFound('Order not found.');
    return order;
  };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/mpesa/stk',
    summary: 'Send an M-Pesa prompt. The amount comes from the order.',
    body: stkBody,
    response: paymentStatusResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      const order = await own(body.orderId, req);
      const phone = body.phone ? normalisePhone(body.phone) : account.phone;
      if (!phone) throw new ApiError(400, 'BAD_PHONE', 'Enter a Kenyan number: 07XX, 01XX or +254.');
      await startStk(deps, account, order._id, phone);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/payments/:orderId/status',
    summary: 'Where the payment is. Only Safaricom’s confirmation makes it "paid".',
    params,
    response: paymentStatusResponse,
    handler: async ({ params: p }, req) => paymentStatus(deps, await own(p.orderId, req)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/:orderId/cash',
    summary: 'Pay with cash instead',
    params,
    response: paymentStatusResponse,
    handler: async ({ params: p }, req) => {
      const order = await own(p.orderId, req);
      await payWithCash(deps, auth(req).account, order._id);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/:orderId/simulate',
    summary: 'Choose the outcome of a simulated payment. Real payments refuse it.',
    params,
    body: simulateBody,
    response: paymentStatusResponse,
    handler: async ({ params: p, body }, req) => {
      const order = await own(p.orderId, req);
      await simulateOutcome(deps, order._id, body.outcome);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    method: 'post',
    path: '/v1/payments/mpesa/callback/:secret',
    summary: 'Daraja calls this. It is acknowledged at once, then checked with STK Query.',
    tag: 'Payments',
    security: 'public',
    params: z.object({ secret: z.string() }),
    body: z.unknown(),
    response: z.object({ ResultCode: z.literal(0), ResultDesc: z.string() }),
    handler: async ({ params: p, body }) => {
      const secret = deps.env.MPESA_CALLBACK_SECRET;
      if (!secret || !safeEqual(p.secret, secret)) throw notFound();
      deps.background(handleCallback(deps, body), 'M-Pesa callback');
      return { ResultCode: 0 as const, ResultDesc: 'Accepted' };
    },
  });
}
