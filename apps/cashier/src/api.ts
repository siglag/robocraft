import { useMemo } from 'react';
import { useSession } from './session';
import type {
  ActivityItem,
  CustomerDetail,
  CustomerRow,
  Expenses,
  FeedbackItem,
  KeyRow,
  Method,
  Overview,
  PairingCode,
  Product,
  ProductDetail,
  Salaries,
  Sale,
  Shop,
  StockInsight,
} from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  base: string,
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, "Can't reach the till's server. Check the internet connection.");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let json: unknown;
  if (text) {
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      if (!res.ok) throw new ApiError(res.status, `Error ${res.status}`);
      throw new ApiError(res.status, 'Unexpected response from the till server');
    }
  }
  if (!res.ok) {
    const m = (json as { message?: unknown } | undefined)?.message;
    throw new ApiError(
      res.status,
      Array.isArray(m) ? m.join('. ') : typeof m === 'string' ? m : `Error ${res.status}`,
    );
  }
  return json as T;
}

/** Calls made as the tablet: no session needed (pairing). */
export const pairDevice = (base: string, pin: string, name: string) =>
  request<{ token: string; shop: string }>(base, null, 'POST', '/v1/devices/pair', { pin, name });

export interface Checkout {
  items: { productId: string; qty: number }[];
  method: Method;
  customer?: { id: string } | { phone: string; name?: string };
  reference?: string;
}

function build(base: string, device: string | null, owner: string | null) {
  const kiosk = <T>(m: string, p: string, b?: unknown) => request<T>(base, device, m, p, b);
  const manage = <T>(m: string, p: string, b?: unknown) =>
    request<T>(base, owner ?? device, m, p, b);
  const q = (o: Record<string, string | number | boolean | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') s.set(k, String(v));
    const str = s.toString();
    return str ? `?${str}` : '';
  };
  return {
    shop: () => kiosk<Shop>('GET', '/v1/shop'),
    catalog: () => kiosk<{ categories: string[]; products: Product[] }>('GET', '/v1/catalog'),
    lookup: (phone: string) =>
      kiosk<{ found: false } | { found: true; id: string; firstName: string; tabRoom: number }>(
        'POST',
        '/v1/kiosk/customers/lookup',
        { phone },
      ),
    checkout: (c: Checkout) => kiosk<Sale>('POST', '/v1/checkout', c),
    feedback: (rating: number, comment: string | undefined, saleId: string | undefined) =>
      kiosk<{ id: string }>('POST', '/v1/kiosk/feedback', { rating, comment, saleId }),
    unlock: (pin: string) =>
      kiosk<{ token: string; expiresAt: string | null }>('POST', '/v1/owner/unlock', { pin }),

    overview: (days: number) => manage<Overview>('GET', `/v1/stats/overview${q({ days })}`),
    stockStats: (days: number) =>
      manage<{ days: number; products: StockInsight[] }>('GET', `/v1/stats/stock${q({ days })}`),
    products: (o: { search?: string; status?: string; all?: boolean }) =>
      manage<Product[]>('GET', `/v1/products${q(o)}`),
    product: (id: string) => manage<ProductDetail>('GET', `/v1/products/${id}`),
    addProduct: (b: Record<string, unknown>) => manage<Product>('POST', '/v1/products', b),
    patchProduct: (id: string, b: Record<string, unknown>) =>
      manage<Product>('PATCH', `/v1/products/${id}`, b),
    restock: (id: string, qty: number) =>
      manage<Product>('POST', `/v1/products/${id}/restock`, { qty }),
    count: (id: string, stock: number) =>
      manage<Product>('POST', `/v1/products/${id}/count`, { stock }),
    sales: (o: { method?: string; limit?: number }) => manage<Sale[]>('GET', `/v1/sales${q(o)}`),
    refund: (id: string) => manage<Sale>('POST', `/v1/sales/${id}/refund`, {}),
    customers: (o: { search?: string; owing?: boolean }) =>
      manage<CustomerRow[]>('GET', `/v1/customers${q(o)}`),
    customer: (id: string) => manage<CustomerDetail>('GET', `/v1/customers/${id}`),
    addCustomer: (b: Record<string, unknown>) => manage<CustomerDetail>('POST', '/v1/customers', b),
    patchCustomer: (id: string, b: Record<string, unknown>) =>
      manage<CustomerDetail>('PATCH', `/v1/customers/${id}`, b),
    payTab: (id: string, amount: number, method: 'cash' | 'cliq') =>
      manage<CustomerDetail>('POST', `/v1/customers/${id}/tab/payments`, { amount, method }),
    salaries: (period?: string) => manage<Salaries>('GET', `/v1/salaries${q({ period })}`),
    addEmployee: (b: Record<string, unknown>) => manage<{ id: string }>('POST', '/v1/staff', b),
    patchEmployee: (id: string, b: Record<string, unknown>) =>
      manage<{ id: string }>('PATCH', `/v1/staff/${id}`, b),
    paySalary: (id: string, b: { period: string; amount?: number; method: string }) =>
      manage<unknown>('POST', `/v1/staff/${id}/salaries`, b),
    expenses: (days: number) => manage<Expenses>('GET', `/v1/expenses${q({ days })}`),
    addExpense: (b: { category: string; amount: number; note?: string }) =>
      manage<{ id: string }>('POST', '/v1/expenses', b),
    feedbackList: (open?: boolean) => manage<FeedbackItem[]>('GET', `/v1/feedback${q({ open })}`),
    resolveFeedback: (id: string) =>
      manage<unknown>('PATCH', `/v1/feedback/${id}`, { resolved: true }),
    activity: (limit: number) => manage<ActivityItem[]>('GET', `/v1/activity${q({ limit })}`),
    keys: () => manage<KeyRow[]>('GET', '/v1/keys'),
    revoke: (id: string) => manage<void>('DELETE', `/v1/keys/${id}`),
    pairingCode: () => manage<PairingCode>('POST', '/v1/integrations/codes'),
    patchShop: (b: Record<string, unknown>) => manage<Shop>('PATCH', '/v1/shop', b),
    changePin: (current: string, next: string) =>
      manage<void>('POST', '/v1/owner/pin', { current, next }),
  };
}

export type Api = ReturnType<typeof build>;

export function useApi(): Api {
  const { apiUrl, device, owner } = useSession();
  return useMemo(() => build(apiUrl, device, owner), [apiUrl, device, owner]);
}
