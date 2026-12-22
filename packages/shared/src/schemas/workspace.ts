import { z } from 'zod';
import {
  CATEGORY_KEYS,
  ESTATES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RIDER_STATUSES,
  VEHICLES,
} from '../constants';
import { isoDate, money, objectId } from './common';

export const businessResponse = z.object({
  id: objectId,
  name: z.string(),
  category: z.enum(CATEGORY_KEYS),
  estate: z.enum(ESTATES),
  landmark: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  open: z.boolean(),
});

export const businessOrder = z.object({
  id: objectId,
  number: z.string(),
  status: z.enum(ORDER_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  total: money,
  placedAt: isoDate,
});
export const businessOrdersResponse = z.object({ orders: z.array(businessOrder) });

export const businessProduct = z.object({
  id: objectId,
  name: z.string(),
  section: z.string(),
  price: money,
  stock: z.number().int(),
  available: z.boolean(),
});
export const businessProductsResponse = z.object({ products: z.array(businessProduct) });

export const riderResponse = z.object({
  id: objectId,
  vehicle: z.enum(VEHICLES),
  plate: z.string().nullable(),
  estate: z.enum(ESTATES),
  status: z.enum(RIDER_STATUSES),
});
