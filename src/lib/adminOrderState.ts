// Shared by the admin UI and verified server route; no direct stock changes.
export type AdminStatus = 'NEW' | 'CONFIRMED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
export type AdminPayment = 'UNPAID' | 'PREPAID_PARTIAL' | 'PAID';
export type AdminOrderPatch = { orderStatus?: AdminStatus; paymentStatus?: AdminPayment; isNonPickup?: boolean };
const statuses: AdminStatus[] = ['NEW','CONFIRMED','SHIPPED','DELIVERED','CANCELLED'];
const payments: AdminPayment[] = ['UNPAID','PREPAID_PARTIAL','PAID'];
export const isAdminStatus = (s: unknown): s is AdminStatus => statuses.includes(s as AdminStatus);
export function allowedOrderStatuses(status: AdminStatus, delivery: string): AdminStatus[] {
  if (status === 'NEW') return ['NEW','CONFIRMED','CANCELLED'];
  if (status === 'CONFIRMED') return ['CONFIRMED', delivery === 'pickup' ? 'DELIVERED' : 'SHIPPED', 'CANCELLED'];
  if (status === 'SHIPPED') return ['SHIPPED','DELIVERED'];
  return [status];
}
export function validateOrderPatch(patch: unknown, current: unknown, delivery: string):
  {ok:true; changes: Record<string,unknown>} | {ok:false; code:400|409} {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return {ok:false,code:400};
  const p = patch as Record<string, unknown>;
  if (!Object.keys(p).length || Object.keys(p).some(k=>!['orderStatus','paymentStatus','isNonPickup'].includes(k))) return {ok:false,code:400};
  if (!isAdminStatus(current)) return {ok:false,code:409};
  const changes: Record<string,unknown> = {};
  if ('orderStatus' in p) {
    if (!isAdminStatus(p.orderStatus)) return {ok:false,code:400};
    if (!allowedOrderStatuses(current,delivery).includes(p.orderStatus)) return {ok:false,code:409};
    changes.status = p.orderStatus;
  }
  if ('paymentStatus' in p) {
    if (!payments.includes(p.paymentStatus as AdminPayment)) return {ok:false,code:400};
    changes.paymentStatus=p.paymentStatus;
  }
  if ('isNonPickup' in p) {
    if (typeof p.isNonPickup !== 'boolean') return {ok:false,code:400};
    changes.isNonPickup=p.isNonPickup;
  }
  return {ok:true,changes};
}
