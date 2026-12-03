import { Router, type IRouter, type Request, type Response } from "express";
import type { Telegram } from "telegraf";
import { config } from "../config/index.js";
import { NowPaymentsClient } from "../payments/client.js";
import type { IpnPayload } from "../payments/types.js";
import { db, paymentsTable } from "../database/index.js";
import { eq, and, isNull } from "drizzle-orm";
import { adjustBalance } from "../bot/db.js";
import { logger } from "../utils/logger.js";
import { escapeHtml } from "../utils/helpers.js";

/**
 * Creates webhook router — needs bot's Telegram API to send notifications.
 */
export function createWebhookRouter(telegram: Telegram): IRouter {
  const router: IRouter = Router();

  router.post("/nowpayments", async (req: Request, res: Response) => {
    try {
      const rawBody = req.body as Buffer;
      const signature = req.headers["x-nowpayments-sig"] as string | undefined;

      logger.info({ remote: req.ip }, "Webhook received");

      if (!signature) {
        logger.warn("Webhook received without signature");
        res.status(400).send("Missing signature");
        return;
      }

      // Verify signature
      const client = new NowPaymentsClient(
        config.NOWPAYMENTS_API_KEY,
        config.NOWPAYMENTS_IPN_SECRET,
      );

      if (!client.verifyIpn(rawBody, signature)) {
        logger.warn("Invalid webhook signature");
        res.status(401).send("Invalid signature");
        return;
      }

      const payload = JSON.parse(rawBody.toString("utf-8")) as IpnPayload;
      const {
        order_id: orderId,
        payment_status: paymentStatus,
        price_amount: priceAmount,
        actually_paid: actuallyPaid,
        pay_currency: payCurrency,
        outcome_amount: outcomeAmount,
        payment_id: providerPaymentId,
        pay_address: payAddress,
        pay_amount: payAmount,
      } = payload;

      logger.info(
        { orderId, paymentStatus, priceAmount, actuallyPaid, payCurrency, outcomeAmount },
        "Webhook payload",
      );

      if (!orderId) {
        res.status(400).send("Missing order_id");
        return;
      }

      // Look up payment in DB
      const [payment] = await db
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.orderId, orderId));

      if (!payment) {
        logger.warn({ orderId }, "Payment not found in database");
        res.status(404).send("Payment not found");
        return;
      }

      const normalizedStatus = paymentStatus === "sending" ? "confirming" : paymentStatus;
      const paymentMetadata = {
        paymentId: providerPaymentId != null ? String(providerPaymentId) : payment.paymentId,
        payCurrency: payCurrency ?? payment.payCurrency,
        payAddress: payAddress ?? payment.payAddress,
        payAmount: payAmount != null ? String(payAmount) : payment.payAmount,
      };

      // ─── FINISHED / CONFIRMED → Credit balance ───────────────────────────
      if (paymentStatus === "finished" || paymentStatus === "confirmed") {
        logger.info({ orderId }, "Payment confirmed");

        // Prevent double-credit: only credit if not already credited
        const [updated] = await db
          .update(paymentsTable)
          .set({
            ...paymentMetadata,
            status: paymentStatus === "confirmed" ? "confirmed" : "finished",
            creditedAt: new Date(),
          })
          .where(
            and(
              eq(paymentsTable.orderId, orderId),
              isNull(paymentsTable.creditedAt),
            ),
          )
          .returning();

        if (!updated) {
          logger.warn({ orderId }, "Payment already credited or not found");
          res.status(200).send("OK - Already processed");
          return;
        }

        // Credit the user's balance
        const newBal = await adjustBalance(
          payment.userId,
          undefined,
          payment.amount,
        );

        logger.info(
          { orderId, userId: payment.userId, amount: payment.amount, newBal },
          "Balance credited",
        );

        // Notify user via Telegram
        try {
          await telegram.sendMessage(
            payment.userId,
            `<b>Payment Confirmed!</b>\n\n` +
              `<blockquote>` +
              `Balance Credited: <b>$${payment.amount.toFixed(2)}</b>\n` +
              `Invoice Total: <b>$${payment.invoiceAmount.toFixed(2)}</b>\n` +
              `Paid: ${escapeHtml(String(actuallyPaid ?? "unknown"))} ${escapeHtml(String(payCurrency ?? "").toUpperCase())}\n` +
              `Order ID: <code>${orderId}</code>` +
              `</blockquote>\n\n` +
              `Your balance has been credited successfully.\n\n` +
              `Use /balance to check your balance.`,
            { parse_mode: "HTML" },
          );
        } catch (err) {
          logger.error({ err, userId: payment.userId }, "Failed to notify user");
        }

        res.status(200).send("OK - Payment credited");
        return;
      }

      // ─── WAITING / CONFIRMING / SENDING ───────────────────────────────────
      if (["waiting", "confirming", "sending"].includes(paymentStatus)) {
        await db
          .update(paymentsTable)
          .set({
            ...paymentMetadata,
            status: normalizedStatus as "waiting" | "confirming",
          })
          .where(eq(paymentsTable.orderId, orderId));

        logger.info({ orderId, paymentStatus }, "Payment pending");
        res.status(200).send("OK - Payment pending");
        return;
      }

      // ─── PARTIALLY PAID ───────────────────────────────────────────────────
      if (paymentStatus === "partially_paid") {
        logger.warn({ orderId, actuallyPaid, payCurrency }, "Partial payment");

        if (payment.creditedAt) {
          res.status(200).send("OK - Already credited");
          return;
        }

        await db
          .update(paymentsTable)
          .set({
            ...paymentMetadata,
            status: "partially_paid",
          })
          .where(eq(paymentsTable.orderId, orderId));

        try {
          const invoiceLink = payment.invoiceUrl
            ? `\nInvoice: <a href="${escapeHtml(payment.invoiceUrl)}">Open invoice</a>`
            : "";
          await telegram.sendMessage(
            payment.userId,
            `<b>Partial Payment Received</b>\n\n` +
              `<blockquote>` +
              `Order ID: <code>${orderId}</code>\n` +
              `Invoice Total: $${payment.invoiceAmount.toFixed(2)} USD\n` +
              `Balance Credit After Completion: $${payment.amount.toFixed(2)} USD\n` +
              `Received: ${escapeHtml(String(actuallyPaid ?? "unknown"))} ${escapeHtml(String(payCurrency ?? "").toUpperCase())}` +
              `</blockquote>\n\n` +
              `Your payment is incomplete. Please complete the same invoice or contact support.${invoiceLink}`,
            { parse_mode: "HTML" },
          );
        } catch (err) {
          logger.error({ err }, "Failed to notify partial payment");
        }

        res.status(200).send("OK - Partially paid");
        return;
      }

      // ─── FAILED / EXPIRED ─────────────────────────────────────────────────
      if (paymentStatus === "failed" || paymentStatus === "expired") {
        await db
          .update(paymentsTable)
          .set({
            ...paymentMetadata,
            status: paymentStatus as "failed" | "expired",
          })
          .where(eq(paymentsTable.orderId, orderId));

        try {
          await telegram.sendMessage(
            payment.userId,
            `<b>Payment ${paymentStatus.toUpperCase()}</b>\n\n` +
              `<blockquote>` +
              `Order ID: <code>${orderId}</code>\n` +
              `Invoice Total: $${payment.invoiceAmount.toFixed(2)}` +
              `</blockquote>\n\n` +
              `Please try again or contact support.`,
            { parse_mode: "HTML" },
          );
        } catch (err) {
          logger.error({ err }, "Failed to notify payment failure");
        }

        res.status(200).send(`OK - Payment ${paymentStatus}`);
        return;
      }

      // ─── REFUNDED ─────────────────────────────────────────────────────────
      if (paymentStatus === "refunded") {
        await db
          .update(paymentsTable)
          .set({
            ...paymentMetadata,
            status: "refunded",
          })
          .where(eq(paymentsTable.orderId, orderId));

        try {
          await telegram.sendMessage(
            payment.userId,
            `<b>Payment Refunded</b>\n\n` +
              `<blockquote>` +
              `Order ID: <code>${orderId}</code>\n` +
              `Invoice Total: $${payment.invoiceAmount.toFixed(2)}` +
              `</blockquote>\n\n` +
              `Your payment has been refunded. Contact support if you have questions.`,
            { parse_mode: "HTML" },
          );
        } catch (err) {
          logger.error({ err }, "Failed to notify refund");
        }

        res.status(200).send("OK - Refunded");
        return;
      }

      // Unknown status
      logger.warn({ paymentStatus }, "Unknown payment status");
      res.status(200).send("OK - Status noted");
    } catch (err) {
      logger.error({ err }, "Webhook error");
      res.status(500).send("Internal error");
    }
  });

  return router;
}
