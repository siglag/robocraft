export type Method = 'cash' | 'cliq' | 'tab';
export type Status = 'ok' | 'low' | 'out';

export interface Shop {
  name: string;
  currency: string;
  cliqAlias: string | null;
  cliqName: string | null;
  tabLimit: number;
}
export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  category: string;
  price: number;
  cost?: number | null;
  stock: number;
  lowAt?: number;
  unit: string;
  active: boolean;
  status: Status;
}
export interface ProductDetail extends Product {
  moves: {
    delta: number;
    after: number;
    reason: string;
    note: string | null;
    actor: string;
    at: string;
  }[];
}
export interface SaleLine {
  productId: string;
  name: string;
  price: number;
  qty: number;
}
export interface Sale {
  id: string;
  number: number;
  method: Method;
  total: number;
  status: 'paid' | 'refunded';
  reference: string | null;
  customer: { id: string; name: string } | null;
  items: SaleLine[];
  at: string;
}
export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  visits: number;
  lastVisit: string | null;
  tabBalance: number;
}
export interface CustomerDetail {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  since: string;
  tabBalance: number;
  tabLimit: number;
  ownTabLimit: number | null;
  spent: number;
  visits: number;
  favourites: { name: string; qty: number }[];
  sales: {
    id: string;
    number: number;
    total: number;
    method: Method;
    status: string;
    items: { name: string; qty: number; price: number }[];
    at: string;
  }[];
  tab: {
    id: string;
    amount: number;
    method: string | null;
    note: string | null;
    actor: string;
    at: string;
  }[];
  feedback: { id: string; rating: number; comment: string | null; at: string }[];
}
export interface Salaries {
  period: string;
  total: number;
  paid: number;
  due: number;
  staff: {
    id: string;
    name: string;
    role: string;
    phone: string | null;
    salary: number;
    payDay: number;
    paid: number;
    due: number;
    status: 'paid' | 'partly' | 'due' | 'upcoming';
    payments: { amount: number; method: string; note: string | null; actor: string; at: string }[];
  }[];
}
export interface Expenses {
  total: number;
  expenses: {
    id: string;
    category: string;
    amount: number;
    note: string | null;
    actor: string;
    at: string;
  }[];
}
export interface FeedbackItem {
  id: string;
  rating: number;
  comment: string | null;
  reply: string | null;
  customer: { id: string; name: string } | null;
  resolved: boolean;
  at: string;
}
export interface Overview {
  days: number;
  today: { revenue: number; sales: number };
  period: {
    revenue: number;
    sales: number;
    averageBasket: number;
    grossProfit: number;
    expenses: number;
    byMethod: Record<Method, number>;
    byDay: { date: string; revenue: number; sales: number }[];
  };
  topSellers: { productId: string; name: string; qty: number; revenue: number }[];
  tabs: { owed: number; customers: number };
  stock: { products: number; low: number; out: number; value: number };
  salaries: { total: number; paid: number; due: number };
  feedback: { count: number; average: number | null; open: number };
}
export interface StockInsight {
  id: string;
  name: string;
  category: string;
  stock: number;
  sold: number;
  perDay: number;
  daysLeft: number | null;
  runOuts: number;
  lastRanOut: string | null;
  suggestedRestock: number;
  status: Status;
}
export interface ActivityItem {
  id: string;
  actor: string;
  actorKind: 'kiosk' | 'owner' | 'integration';
  action: string;
  summary: string;
  at: string;
}
export interface KeyRow {
  id: string;
  kind: 'device' | 'integration';
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}
export interface PairingCode {
  code: string;
  expiresAt: string;
  baseUrl: string;
  pairPath: string;
  skillUrl: string;
}
