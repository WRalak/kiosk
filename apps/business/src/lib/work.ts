import { api } from '@kiosk/api-client';
import { useLoad, usePolled } from '@kiosk/api-client/query';
import type { StaffPermission } from '@kiosk/shared-types';
import {
  businessOrder,
  businessOrdersResponse,
  businessProductsResponse,
  businessResponse,
} from '@kiosk/validation';

export const useShop = () => useLoad(['shop'], () => api('GET', '/v1/business/me', businessResponse));
export function useCan(permission: StaffPermission): boolean {
  return useShop().data?.permissions.includes(permission) ?? false;
}
export const useShopOrders = () =>
  usePolled(['orders'], () => api('GET', '/v1/business/orders', businessOrdersResponse), 15_000);
export const useShopOrder = (id: string) =>
  usePolled(['orders', id], () => api('GET', `/v1/business/orders/${id}`, businessOrder), 15_000);
export const useShopProducts = () =>
  useLoad(['products'], () => api('GET', '/v1/business/products', businessProductsResponse));
