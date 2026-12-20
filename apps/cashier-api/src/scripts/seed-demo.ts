/**
 * Fills an empty till with a small campus shop and two weeks of sales, for demos.
 * Runs only when there are no products yet: it never touches a till in use.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Product } from '../generated/prisma/client.js';
import { loadConfig } from '../platform/config.js';

const config = loadConfig();
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL }) });

const catalog: [string, string, number, number, number, number][] = [
  // name, category, price, cost, stock, sold per day (roughly)
  ['Water 500ml', 'Drinks', 0.35, 0.18, 40, 9],
  ['Iced coffee can', 'Drinks', 1.25, 0.7, 18, 4],
  ['Orange juice', 'Drinks', 0.9, 0.5, 14, 3],
  ['Energy drink', 'Drinks', 1.5, 0.85, 6, 3],
  ['Cola can', 'Drinks', 0.6, 0.32, 30, 5],
  ['Croissant', 'Bakery', 0.75, 0.4, 12, 5],
  ['Cheese sandwich', 'Bakery', 1.4, 0.8, 8, 4],
  ['Chocolate bar', 'Snacks', 0.5, 0.28, 35, 6],
  ['Potato chips', 'Snacks', 0.45, 0.25, 4, 5],
  ['Granola bar', 'Snacks', 0.65, 0.35, 20, 2],
  ['Chewing gum', 'Snacks', 0.25, 0.1, 50, 2],
  ['Blue pen', 'Stationery', 0.3, 0.12, 60, 2],
  ['A4 notebook', 'Stationery', 1.2, 0.6, 15, 1],
  ['Sticky notes', 'Stationery', 0.8, 0.4, 0, 1],
  ['USB-C cable', 'Tech', 3.5, 1.9, 5, 0.3],
];

const people = [
  ['Lina Haddad', '0791234501', 6.2],
  ['Omar Khalil', '0791234502', 0],
  ['Sara Nasser', '0791234503', 11.75],
  ['Yazan Ali', '0791234504', 2.4],
] as const;

const comments = [
  [5, 'Quick and easy, love it'],
  [4, null],
  [5, null],
  [2, 'Sandwiches were gone by noon'],
  [4, 'More drinks in the fridge please'],
  [3, 'The chips are always sold out'],
] as const;

async function main() {
  if ((await db.product.count()) > 0) {
    console.log('The till already has products; nothing seeded.');
    return;
  }
  const shop = await db.shop.findUnique({ where: { id: 1 } });
  if (!shop) throw new Error('Start the API once first, so the shop exists.');
  await db.shop.update({
    where: { id: 1 },
    data: { name: 'Campus Corner', cliqAlias: 'CAMPUSCORNER', cliqName: 'Campus Corner' },
  });

  const products: Product[] = [];
  for (const [name, category, price, cost, stock] of catalog)
    products.push(
      await db.product.create({
        data: {
          name,
          category,
          price,
          cost,
          stock: stock + 200,
          lowAt: category === 'Tech' ? 2 : 5,
        },
      }),
    );
  const customers = [];
  for (const [name, phone] of people)
    customers.push(await db.customer.create({ data: { name, phone } }));
  await db.employee.createMany({
    data: [
      { name: 'Rami Saleh', role: 'Shelf restocking', salary: 380, payDay: 1 },
      { name: 'Dana Fares', role: 'Evening shift', salary: 320, payDay: 1 },
    ],
  });

  // Two weeks of sales, a few each hour the shop is open.
  const stock = new Map(products.map((p, i) => [p.id, (catalog[i]?.[4] ?? 0) + 200]));
  const rnd = (() => {
    let s = 7;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  })();
  const now = Date.now();
  for (let day = 13; day >= 0; day--) {
    for (let hour = 8; hour < 20; hour++) {
      const visits = 1 + Math.floor(rnd() * 3);
      for (let v = 0; v < visits; v++) {
        const at = new Date(now - day * 86_400_000);
        at.setHours(hour, Math.floor(rnd() * 60), 0, 0);
        if (at.getTime() > now) continue;
        const lines = new Map<number, number>();
        const n = 1 + Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) {
          const weights = catalog.map((c) => c[5]);
          let pick = rnd() * weights.reduce((a, b) => a + b, 0);
          let idx = 0;
          while (pick > (weights[idx] ?? 0)) pick -= weights[idx++] ?? 0;
          lines.set(idx, (lines.get(idx) ?? 0) + 1);
        }
        const items = [...lines]
          .map(([i, qty]) => ({ p: products[i], qty }))
          .filter(
            (x): x is { p: Product; qty: number } => !!x.p && (stock.get(x.p.id) ?? 0) >= x.qty,
          );
        if (!items.length) continue;
        const total =
          Math.round(items.reduce((s, x) => s + Number(x.p.price) * x.qty, 0) * 1000) / 1000;
        const r = rnd();
        const method = r < 0.55 ? 'cash' : r < 0.85 ? 'cliq' : 'tab';
        const customer =
          method === 'tab' || rnd() < 0.3
            ? customers[Math.floor(rnd() * customers.length)]
            : undefined;
        const sale = await db.sale.create({
          data: {
            method: method === 'tab' && !customer ? 'cash' : method,
            total,
            customerId: customer?.id ?? null,
            createdAt: at,
            items: {
              create: items.map((x) => ({
                productId: x.p.id,
                name: x.p.name,
                price: x.p.price,
                cost: x.p.cost,
                qty: x.qty,
              })),
            },
          },
        });
        for (const x of items) {
          const after = (stock.get(x.p.id) ?? 0) - x.qty;
          stock.set(x.p.id, after);
          await db.stockMove.create({
            data: {
              productId: x.p.id,
              delta: -x.qty,
              after,
              reason: 'sale',
              saleId: sale.id,
              actor: 'Self checkout',
              createdAt: at,
            },
          });
        }
        if (Math.floor(rnd() * 10) === 0 && day < 12) {
          const [rating, comment] = comments[Math.floor(rnd() * comments.length)] ?? [5, null];
          await db.feedback.create({
            data: {
              rating,
              comment,
              saleId: sale.id,
              customerId: customer?.id ?? null,
              createdAt: at,
            },
          });
        }
      }
    }
    // Restock mid-way, so some items run out and come back.
    if (day === 7)
      for (const p of products) {
        const cur = stock.get(p.id) ?? 0;
        if (cur < 15) {
          stock.set(p.id, cur + 30);
          await db.stockMove.create({
            data: {
              productId: p.id,
              delta: 30,
              after: cur + 30,
              reason: 'restock',
              note: 'Weekly delivery',
              actor: 'Owner',
              createdAt: new Date(now - day * 86_400_000),
            },
          });
        }
      }
  }
  // Land on the stock levels in the catalog, as a count.
  for (const [i, p] of products.entries()) {
    const want = catalog[i]?.[4] ?? 0;
    const cur = stock.get(p.id) ?? 0;
    await db.product.update({ where: { id: p.id }, data: { stock: want } });
    if (cur !== want)
      await db.stockMove.create({
        data: {
          productId: p.id,
          delta: want - cur,
          after: want,
          reason: 'adjust',
          note: 'Shelf count',
          actor: 'Owner',
        },
      });
  }
  // Tabs: what each customer owes now.
  for (const [i, c] of customers.entries()) {
    const owed = people[i]?.[2] ?? 0;
    const charged = await db.sale.aggregate({
      where: { customerId: c.id, method: 'tab' },
      _sum: { total: true },
    });
    const sum = Number(charged._sum.total ?? 0);
    if (sum > 0)
      await db.tabEntry.create({
        data: { customerId: c.id, amount: sum, note: 'Tab purchases', actor: 'Self checkout' },
      });
    if (sum - owed > 0.001)
      await db.tabEntry.create({
        data: {
          customerId: c.id,
          amount: -(Math.round((sum - owed) * 1000) / 1000),
          method: 'cash',
          note: 'Paid back',
          actor: 'Owner',
        },
      });
    if (sum < owed)
      await db.tabEntry.create({
        data: { customerId: c.id, amount: owed - sum, note: 'Earlier tab', actor: 'Owner' },
      });
  }
  console.log(
    `Seeded ${products.length} products, ${customers.length} customers and two weeks of sales.`,
  );
}

await main();
await db.$disconnect();
