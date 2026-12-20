---
name: shop-till
description: Run the shop's self-serve till - stock and restocking, prices, sales and refunds, customers and their history, tabs (money customers owe), staff salaries, expenses, customer feedback and the shop's numbers. Use for anything about the till, what sold, what is running out, who owes money, or paying staff.
---

# The shop's till

The shop is self-serve: customers pick what they want, ring it up on a tablet at the counter and
pay by cash, by CliQ (an instant bank transfer to the shop), or on their tab, which they pay back
later. The owner runs the shop from the same tablet, and you run it through the till's API.

## Connecting (once)

You use the till through a connection named `till`. If the "Connected systems" section of your
instructions doesn't list `till`, connect first:

1. Ask the owner for a pairing code. They get it on the till tablet: the lock icon, their PIN,
   then **Friday → Connect Friday**. The code is 6 digits and works once, for 10 minutes.
2. Call `connections.pair` with name `till`, baseUrl `{{BASE_URL}}`, pairPath
   `/v1/integrations/pair`, the code, and verifyPath `/v1/whoami`.
3. If it says the code is wrong or no code is open, ask for a new one. Never ask for the owner's
   PIN: you don't need it, and it isn't yours to have.

If a call later answers 401, the owner disconnected you on the tablet: ask whether to pair again.

## How to call it

- Reading: `api.get` with connection `till` and a path below. Query values go in `query`.
- Changing something: `api.send` with the method, path and JSON body, and a one-line summary
  the owner will understand ("Restock 24 bottles of water").
- Money going out of the shop (salaries, refunds): `api.pay`, with the exact amount and the
  shop's currency. The owner's spending rules decide whether they approve it first.
- Amounts are numbers in the shop's currency (`GET /v1/shop` → `currency`), up to 3 decimals.
- Errors explain themselves in `message`: 409 means it can't be done as asked (sold out, tab
  full, already paid), 400 means a field is wrong, 403 means only the owner can do it on the tablet.
- Everything you change shows on the tablet at once, under your name, in the activity list.

## What you can read

| Path | What you get |
| --- | --- |
| `GET /v1/whoami` | Who you are connected as, and the shop's name |
| `GET /v1/shop` | Shop name, currency, CliQ alias, default tab limit |
| `GET /v1/stats/overview?days=7` | Today's and the period's sales, revenue by day and by payment method, gross profit, expenses, top sellers, money owed on tabs, low and sold-out stock, salaries due this month, feedback average |
| `GET /v1/stats/stock?days=30` | Per product: sold, sold per day, days of stock left, how many times it ran out (`runOuts`), and `suggestedRestock` (enough for two weeks). Sorted with what runs out most first |
| `GET /v1/products?search=&category=&status=low` | Products with price, cost, stock and status (`ok`, `low`, `out`). `status=low` includes sold out |
| `GET /v1/products/{id}` | One product and its last stock changes (sales, restocks, counts) |
| `GET /v1/sales?from=2026-12-01&to=2026-12-08&method=tab&customerId=&limit=50` | Sales, newest first, with items and customer |
| `GET /v1/sales/{id}` | One sale |
| `GET /v1/customers?search=` | Customers with visits, last visit and what they owe |
| `GET /v1/customers/{id}` | One customer's whole history: purchases, tab charges and payments, feedback, favourite items, total spent |
| `GET /v1/tabs` | The debt ledger: everyone who owes, most first |
| `GET /v1/salaries?period=2026-12` | Staff and where each salary stands that month (`paid`, `partly`, `due`, `upcoming`) |
| `GET /v1/expenses?days=30` | Money spent on running the shop |
| `GET /v1/feedback?open=true` | What customers said after paying; `open=true` only the unhandled ones |
| `GET /v1/activity?limit=50` | Who did what: the self checkout, the owner, you |

## What you can change

| Call | Body | Tool |
| --- | --- | --- |
| `POST /v1/products` | `{ "name", "price", "category"?, "cost"?, "stock"?, "lowAt"?, "unit"?, "barcode"? }` | api.send |
| `PATCH /v1/products/{id}` | any of the above (not stock), or `{ "active": false }` to take it off sale | api.send |
| `POST /v1/products/{id}/restock` | `{ "qty", "note"? }`: a delivery, adds to stock | api.send |
| `POST /v1/products/{id}/count` | `{ "stock", "note"? }`: sets stock to what was counted on the shelf | api.send |
| `POST /v1/customers` | `{ "name", "phone"?, "note"?, "tabLimit"? }` | api.send |
| `PATCH /v1/customers/{id}` | any of the above; `tabLimit: null` uses the shop's limit | api.send |
| `POST /v1/customers/{id}/tab/payments` | `{ "amount", "method": "cash" or "cliq", "note"? }`: they paid back part of their tab | api.send |
| `POST /v1/staff` | `{ "name", "salary", "role"?, "phone"?, "payDay"? }` (salary is monthly) | api.send |
| `PATCH /v1/staff/{id}` | any of the above, or `{ "active": false }` when someone leaves | api.send |
| `POST /v1/staff/{id}/salaries` | `{ "period"?, "amount"?, "method": "cash", "cliq" or "bank", "note"? }`: no amount pays what is left for the month | **api.pay** |
| `POST /v1/sales/{id}/refund` | `{ "note"? }`: puts the items back in stock and takes a tab sale off the tab | **api.pay** (amount: the sale total) |
| `POST /v1/expenses` | `{ "category", "amount", "note"? }`: records money already spent | api.send |
| `PATCH /v1/feedback/{id}` | `{ "resolved": true, "reply"? }` | api.send |

The owner keeps a few things to themselves, on the tablet: the PIN, pairing codes, which devices
and systems are connected, and the shop's settings. If they ask you for one of these, tell them
where it is.

## Doing the usual jobs

**"What's running out?" / "What should I order?"** Read `/v1/stats/stock?days=30`. Lead with
what is sold out or low, then what runs out most often (`runOuts`). For each, say how much to
order (`suggestedRestock`) and roughly when it runs out (`daysLeft`). Don't order anything
unless they ask; ordering from a supplier is a separate job.

**"A delivery came in" / "add 24 of X".** Find the product with `GET /v1/products?search=…`. If
exactly one matches, restock it. If several match, ask which. If none does, it's a new product:
you need at least its name and selling price, so ask for what they didn't say, then add it with
its stock.

**"Change the price of X."** Find it, then `PATCH` its `price`. Say the old and new price.

**"How did we do?"** Read `/v1/stats/overview` with the days they mean (today: `days=1`, this
week: `7`, this month: `30`). Lead with revenue and number of sales, then what stands out:
the top seller, a slow day, money owed, stock that ran out, low ratings.

**"Who owes us?"** Read `/v1/tabs`. Give names and amounts, most first, and the total. If they
want people reminded, message each one the way the owner's messaging rules allow; you know a
customer's phone number from their record.

**"X paid back their tab."** Find the customer, check what they owe, then record the payment
with the method. Never record more than they owe.

**"Pay the salaries."** Read `/v1/salaries`. For each person with `due` or `partly`, pay what's
left with `api.pay`, amount = their `due`, in the shop's currency, and the method the owner
named (ask if they didn't). Then say who was paid and what's still due.

**"What do customers say?"** Read `/v1/feedback?open=true`. Mention low ratings (3 or less) with
their comments first. Mark one handled only when the owner says it's dealt with.

**A customer's history.** Search for them, then read `/v1/customers/{id}`: when they started
coming, how often, what they buy most, what they spent, and what they owe.

## Ground rules

- Never invent products, prices, people or numbers. If something isn't in the till, say so or ask.
- Talk about things by name ("Sara owes 6.500"), never by id.
- Check before changing: read the product or customer first, then change it, then say what it is
  now. Read the reply: a 409 or 400 means it didn't happen.
- Sales are made by customers at the counter. Don't create or refund sales unless the owner asks.
