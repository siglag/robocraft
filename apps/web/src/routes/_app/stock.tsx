import type { PurchaseOrderDto, StockItemDto, StockItemInput } from '@friday/contracts';
import {
  ArrowSquareOutIcon as ExternalLink,
  PackageIcon as Package,
  PencilSimpleIcon as Pencil,
  PlusIcon as Plus,
  TruckIcon as Truck,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { money } from '../../components/ApprovalCard';
import { EmptyState, PageHeader } from '../../components/page';
import { api } from '../../lib/api';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/stock')({ component: Stock });

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });

function Stock() {
  const me = useMe().data;
  const currency = me?.tenant.currency ?? 'JOD';
  const queryClient = useQueryClient();
  const stock = useQuery({ queryKey: ['inventory'], queryFn: api.inventory });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['inventory'] });
  const [editing, setEditing] = useState<StockItemDto | 'new' | null>(null);
  const [ordering, setOrdering] = useState<StockItemDto | null>(null);

  const save = useMutation({
    mutationFn: async (v: { id: string | null; input: StockItemInput }) =>
      v.id ? api.patchItem(v.id, v.input) : api.saveItems([v.input]),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.removeItem(id),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
  });
  const order = useMutation({
    mutationFn: (v: { sku: string; qty: number }) => api.orderItem(v.sku, v.qty),
    onSuccess: () => {
      setOrdering(null);
      refresh();
    },
  });
  const receive = useMutation({ mutationFn: api.receiveOrder, onSuccess: refresh });
  const cancel = useMutation({ mutationFn: api.cancelOrder, onSuccess: refresh });

  const items = stock.data?.items ?? [];
  const orders = (stock.data?.orders ?? []).filter((o) => o.state === 'Placed');
  const low = items.filter((i) => i.low).length;

  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader
        title="Stock"
        description={
          items.length === 0
            ? 'What you keep and reorder. Friday watches it and asks before ordering.'
            : `${items.length} ${items.length === 1 ? 'item' : 'items'}${low ? `, ${low} running low` : ''}.`
        }
      >
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          Add item
        </Button>
      </PageHeader>

      {stock.isSuccess && items.length === 0 && (
        <EmptyState icon={<Package />} title="No stock list yet">
          Add the things you reorder, or tell Friday in Chat ("we keep A, B and C") and it fills
          this in. Not every business keeps stock, and that's fine.
        </EmptyState>
      )}

      {items.length > 0 && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table data-testid="stock-items">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="ps-4">Item</TableHead>
                <TableHead className="hidden md:table-cell">Supplier</TableHead>
                <TableHead className="w-24 sm:w-44">On hand</TableHead>
                <TableHead className="w-px pe-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((i) => (
                <ItemRow
                  key={i.id}
                  item={i}
                  currency={currency}
                  onEdit={() => setEditing(i)}
                  onOrder={() => setOrdering(i)}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {orders.length > 0 && (
        <>
          <h2 className="mt-10 mb-3 text-base font-semibold">On the way</h2>
          <ul className="space-y-2">
            {orders.map((o) => (
              <OrderRow
                key={o.id}
                order={o}
                busy={receive.isPending || cancel.isPending}
                onReceive={() => receive.mutate(o.id)}
                onCancel={() => cancel.mutate(o.id)}
              />
            ))}
          </ul>
        </>
      )}

      {editing && (
        <ItemSheet
          item={editing === 'new' ? null : editing}
          currency={currency}
          busy={save.isPending || remove.isPending}
          error={save.error?.message ?? remove.error?.message ?? null}
          onClose={() => setEditing(null)}
          onSave={(input) => save.mutate({ id: editing === 'new' ? null : editing.id, input })}
          onRemove={editing === 'new' ? undefined : () => remove.mutate(editing.id)}
        />
      )}
      {ordering && (
        <OrderSheet
          item={ordering}
          currency={currency}
          busy={order.isPending}
          error={order.error?.message ?? null}
          onClose={() => setOrdering(null)}
          onOrder={(qty) => order.mutate({ sku: ordering.sku, qty })}
        />
      )}
    </section>
  );
}

function ItemRow({
  item: i,
  currency,
  onEdit,
  onOrder,
}: {
  item: StockItemDto;
  currency: string;
  onEdit: () => void;
  onOrder: () => void;
}) {
  const fill = i.targetLevel > 0 ? Math.min(1, (i.onHand + i.onOrder) / i.targetLevel) : null;
  const supplier =
    [
      i.supplier,
      i.unitCost !== null ? `${money(i.unitCost, currency)} / ${i.unit}` : null,
      i.deliveryDays !== null ? `${i.deliveryDays}d delivery` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'No supplier yet';
  return (
    <TableRow>
      <TableCell className="ps-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium whitespace-normal" dir="auto">
            {i.name}
          </span>
          {i.low && <Badge variant="warning">Low</Badge>}
        </div>
        <div
          className="mt-0.5 max-w-40 truncate text-xs text-muted-foreground sm:max-w-none md:hidden"
          dir="auto"
        >
          {supplier}
        </div>
      </TableCell>
      <TableCell className="hidden text-muted-foreground md:table-cell" dir="auto">
        {supplier}
      </TableCell>
      <TableCell>
        <div className="tabular-nums">
          <span className="font-semibold">{fmt(i.onHand)}</span>{' '}
          <span className="text-muted-foreground">{i.unit}</span>
          {i.onOrder > 0 && (
            <span className="text-xs text-muted-foreground"> +{fmt(i.onOrder)} coming</span>
          )}
        </div>
        {fill !== null && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn('h-full rounded-full', i.low ? 'bg-warning' : 'bg-foreground/60')}
              style={{ width: `${Math.max(4, fill * 100)}%` }}
            />
          </div>
        )}
      </TableCell>
      <TableCell className="pe-4">
        <div className="flex justify-end gap-1.5">
          <Button variant="outline" size="sm" onClick={onOrder} aria-label={`Order ${i.name}`}>
            <Truck aria-hidden />
            <span className="hidden sm:inline">Order</span>
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Edit ${i.name}`}>
            <Pencil aria-hidden />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function OrderRow({
  order: o,
  busy,
  onReceive,
  onCancel,
}: {
  order: PurchaseOrderDto;
  busy: boolean;
  onReceive: () => void;
  onCancel: () => void;
}) {
  return (
    <li
      className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3"
      data-testid="purchase-order"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium" dir="auto">
          {fmt(o.qty)} {o.unit} {o.itemName}
        </div>
        <div className="text-xs text-muted-foreground" dir="auto">
          {[o.supplier, o.reference, o.eta ? `due ${o.eta}` : null, money(o.total, o.currency)]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {o.link && (
          <a
            href={o.link}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand underline-offset-4 hover:underline"
          >
            See the email sent to {o.supplier}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
      <Button size="sm" disabled={busy} onClick={onReceive}>
        It arrived
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
    </li>
  );
}

function Sheet({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

function ItemSheet({
  item,
  currency,
  busy,
  error,
  onClose,
  onSave,
  onRemove,
}: {
  item: StockItemDto | null;
  currency: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: StockItemInput) => void;
  onRemove?: (() => void) | undefined;
}) {
  const s = (n: number | null | undefined) =>
    n === null || n === undefined || n === 0 ? '' : String(n);
  const [f, setF] = useState({
    name: item?.name ?? '',
    unit: item?.unit ?? '',
    onHand: item ? String(item.onHand) : '',
    reorderPoint: s(item?.reorderPoint),
    targetLevel: s(item?.targetLevel),
    supplier: item?.supplier ?? '',
    supplierEmail: item?.supplierEmail ?? '',
    unitCost: item?.unitCost === null || item?.unitCost === undefined ? '' : String(item.unitCost),
    deliveryDays:
      item?.deliveryDays === null || item?.deliveryDays === undefined
        ? ''
        : String(item.deliveryDays),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    onSave({
      ...(item ? { sku: item.sku } : {}),
      name: f.name.trim(),
      ...(f.unit.trim() ? { unit: f.unit.trim() } : {}),
      onHand: num(f.onHand) ?? 0,
      reorderPoint: num(f.reorderPoint) ?? 0,
      targetLevel: num(f.targetLevel) ?? 0,
      supplier: f.supplier.trim() || null,
      supplierEmail: f.supplierEmail.trim() || null,
      unitCost: num(f.unitCost) ?? null,
      deliveryDays: num(f.deliveryDays) ?? null,
    });
  };

  return (
    <Sheet title={item ? 'Edit item' : 'Add item'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label="Item name" className="col-span-2">
          {(id) => <Input id={id} value={f.name} onChange={set('name')} dir="auto" required />}
        </Field>
        <Field label="Unit" hint="box, kg, bunch…">
          {(id) => <Input id={id} value={f.unit} onChange={set('unit')} dir="auto" />}
        </Field>
        <Field label="On hand">
          {(id) => <Input id={id} inputMode="decimal" value={f.onHand} onChange={set('onHand')} />}
        </Field>
        <Field label="Reorder when below">
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={f.reorderPoint}
              onChange={set('reorderPoint')}
            />
          )}
        </Field>
        <Field label="Refill to">
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={f.targetLevel}
              onChange={set('targetLevel')}
            />
          )}
        </Field>
        <Field label="Supplier">
          {(id) => <Input id={id} value={f.supplier} onChange={set('supplier')} dir="auto" />}
        </Field>
        <Field label="Supplier email" hint="orders go here">
          {(id) => (
            <Input
              id={id}
              type="email"
              inputMode="email"
              autoComplete="off"
              value={f.supplierEmail}
              onChange={set('supplierEmail')}
            />
          )}
        </Field>
        <Field label={`Price per unit (${currency})`}>
          {(id) => (
            <Input id={id} inputMode="decimal" value={f.unitCost} onChange={set('unitCost')} />
          )}
        </Field>
        <Field label="Delivery (days)">
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              value={f.deliveryDays}
              onChange={set('deliveryDays')}
            />
          )}
        </Field>
        {error && <p className="col-span-2 text-sm text-destructive">{error}</p>}
        <div className="col-span-2 mt-1 flex gap-2">
          <Button type="submit" size="lg" className="flex-1" disabled={busy || !f.name.trim()}>
            Save item
          </Button>
          {onRemove && (
            <Button
              type="button"
              size="lg"
              variant="destructive"
              disabled={busy}
              onClick={onRemove}
            >
              Remove
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

function OrderSheet({
  item,
  currency,
  busy,
  error,
  onClose,
  onOrder,
}: {
  item: StockItemDto;
  currency: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onOrder: (qty: number) => void;
}) {
  const suggested = Math.max(1, item.targetLevel - item.onHand - item.onOrder);
  const [qty, setQty] = useState(String(suggested));
  const n = Number(qty);
  const total = item.unitCost !== null && n > 0 ? money(item.unitCost * n, currency) : null;
  return (
    <Sheet title={`Order ${item.name}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (n > 0) onOrder(n);
        }}
        className="space-y-4"
      >
        <Field label={`How many (${item.unit})`}>
          {(id) => (
            <Input
              id={id}
              className="h-10 text-base"
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          )}
        </Field>
        <p className="text-sm text-muted-foreground">
          {item.supplier ? `From ${item.supplier}.` : 'No supplier set for this item.'}
          {total ? ` About ${total}.` : ''}{' '}
          {item.supplierEmail
            ? `The order is emailed to ${item.supplierEmail}. You're placing it yourself, so Friday won't ask.`
            : 'No supplier email yet: add one to the item so the order can be sent.'}
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !(n > 0)}>
          Place order
        </Button>
      </form>
    </Sheet>
  );
}

function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <span aria-hidden className="text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </div>
      {children(id)}
    </div>
  );
}
