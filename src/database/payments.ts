import { sql } from "drizzle-orm";
import { db } from "./index.js";

export interface PaymentRecord {
  id: number;
  userId: string;
  orderId: string;
  amount: number;
  feePercent: number;
  feeAmount: number;
  invoiceAmount: number;
  invoiceId: string;
  invoiceUrl: string | null;
  paymentId: string;
  payCurrency: string | null;
  payAddress: string | null;
  payAmount: string | null;
  status: string;
  createdAt: Date;
  creditedAt: Date | null;
}

export interface InsertDepositPaymentInput {
  userId: string;
  orderId: string;
  amount: number;
  feePercent: number;
  feeAmount: number;
  invoiceAmount: number;
  invoiceId: string;
  invoiceUrl: string;
  paymentId: string;
  payCurrency: string;
  payAddress: string | null;
  payAmount: string | null;
  status: string;
}

type PaymentsSchemaMode = "legacy" | "invoice";

let paymentsSchemaModePromise: Promise<PaymentsSchemaMode> | null = null;

async function detectPaymentsSchemaMode(): Promise<PaymentsSchemaMode> {
  if (!paymentsSchemaModePromise) {
    paymentsSchemaModePromise = (async () => {
      const result = await db.execute(sql`
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'payments'
          and column_name in ('fee_percent', 'fee_amount', 'invoice_amount', 'invoice_id', 'invoice_url')
      `);

      const found = new Set(
        result.rows.map((row) => String((row as { column_name?: unknown }).column_name ?? "")),
      );

      return found.size === 5 ? "invoice" : "legacy";
    })();
  }

  return paymentsSchemaModePromise;
}

function mapPaymentRow(row: Record<string, unknown>): PaymentRecord {
  const amount = Number(row.amount ?? 0);
  const feePercent = Number(row.fee_percent ?? 0.02);
  const feeAmount = Number(row.fee_amount ?? 0);
  const invoiceAmount = Number(row.invoice_amount ?? amount);

  return {
    id: Number(row.id),
    userId: String(row.user_id ?? ""),
    orderId: String(row.order_id ?? ""),
    amount,
    feePercent,
    feeAmount,
    invoiceAmount,
    invoiceId: String(row.invoice_id ?? row.payment_id ?? ""),
    invoiceUrl: row.invoice_url == null ? null : String(row.invoice_url),
    paymentId: String(row.payment_id ?? ""),
    payCurrency: row.pay_currency == null ? null : String(row.pay_currency),
    payAddress: row.pay_address == null ? null : String(row.pay_address),
    payAmount: row.pay_amount == null ? null : String(row.pay_amount),
    status: String(row.status ?? "waiting"),
    createdAt: new Date(String(row.created_at)),
    creditedAt: row.credited_at == null ? null : new Date(String(row.credited_at)),
  };
}

export async function insertDepositPayment(
  input: InsertDepositPaymentInput,
): Promise<Pick<PaymentRecord, "id">> {
  const mode = await detectPaymentsSchemaMode();

  if (mode === "invoice") {
    const result = await db.execute(sql`
      insert into payments (
        user_id, order_id, amount, fee_percent, fee_amount, invoice_amount,
        invoice_id, invoice_url, payment_id, pay_currency, pay_address, pay_amount, status
      ) values (
        ${input.userId}, ${input.orderId}, ${input.amount}, ${input.feePercent}, ${input.feeAmount}, ${input.invoiceAmount},
        ${input.invoiceId}, ${input.invoiceUrl}, ${input.paymentId}, ${input.payCurrency}, ${input.payAddress}, ${input.payAmount}, ${input.status}
      )
      returning id
    `);

    return { id: Number((result.rows[0] as { id: unknown }).id) };
  }

  const result = await db.execute(sql`
    insert into payments (
      user_id, order_id, amount, payment_id, pay_currency, pay_address, pay_amount, status
    ) values (
      ${input.userId}, ${input.orderId}, ${input.amount}, ${input.invoiceId}, ${input.payCurrency}, ${input.payAddress}, ${input.payAmount}, ${input.status}
    )
    returning id
  `);

  return { id: Number((result.rows[0] as { id: unknown }).id) };
}

export async function getPaymentByOrderId(orderId: string): Promise<PaymentRecord | null> {
  const mode = await detectPaymentsSchemaMode();

  const result =
    mode === "invoice"
      ? await db.execute(sql`
          select
            id, user_id, order_id, amount, fee_percent, fee_amount, invoice_amount, invoice_id, invoice_url,
            payment_id, pay_currency, pay_address, pay_amount, status, created_at, credited_at
          from payments
          where order_id = ${orderId}
          limit 1
        `)
      : await db.execute(sql`
          select
            id, user_id, order_id, amount,
            0.02::real as fee_percent,
            0::real as fee_amount,
            amount as invoice_amount,
            payment_id as invoice_id,
            null::text as invoice_url,
            payment_id, pay_currency, pay_address, pay_amount, status, created_at, credited_at
          from payments
          where order_id = ${orderId}
          limit 1
        `);

  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapPaymentRow(row) : null;
}

export async function getPaymentByIdForUser(
  paymentId: number,
  userId: string,
): Promise<PaymentRecord | null> {
  const mode = await detectPaymentsSchemaMode();

  const result =
    mode === "invoice"
      ? await db.execute(sql`
          select
            id, user_id, order_id, amount, fee_percent, fee_amount, invoice_amount, invoice_id, invoice_url,
            payment_id, pay_currency, pay_address, pay_amount, status, created_at, credited_at
          from payments
          where id = ${paymentId} and user_id = ${userId}
          limit 1
        `)
      : await db.execute(sql`
          select
            id, user_id, order_id, amount,
            0.02::real as fee_percent,
            0::real as fee_amount,
            amount as invoice_amount,
            payment_id as invoice_id,
            null::text as invoice_url,
            payment_id, pay_currency, pay_address, pay_amount, status, created_at, credited_at
          from payments
          where id = ${paymentId} and user_id = ${userId}
          limit 1
        `);

  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapPaymentRow(row) : null;
}
