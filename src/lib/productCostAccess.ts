// Apply only to JSON data after verifying the staff session on the server.
// Drafts contain both API (camelCase) and storage (snake_case) fields.
function isCostField(key: string): boolean {
  const normalized = key.replace(/[_-]/g, '').toLowerCase();
  return /^(?:basepurchase|purchaseprice|purchasecost|costprice|unitcost|supplierprice|suppliercost|markup|grossmargin|margin|profit)/.test(normalized);
}

export function staffProductJson(role: string, data: unknown): unknown {
  if (role === 'admin') return data;
  if (Array.isArray(data)) return data.map(item => staffProductJson(role, item));
  if (!data || typeof data !== 'object') return data;
  return Object.fromEntries(Object.entries(data)
    .filter(([key]) => !isCostField(key))
    .map(([key, value]) => [key, staffProductJson(role, value)]));
}

// Omitting purchase_price tells the V9 RPC to keep the existing value.
// Explicit clearing by an administrator still writes NULL.
export function purchasePatch(role: string, isNew: boolean, dirty: unknown, price: number | null) {
  return role === 'admin' && (isNew || dirty === true) ? { purchase_price: price } : {};
}
