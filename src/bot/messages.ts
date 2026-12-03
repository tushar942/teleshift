import type { PhoneNumber, Order } from "../database/index.js";
import { maskUserId, escapeHtml, maskPhoneNumber } from "../utils/helpers.js";

function rentalDurationLabel(days: number): string {
  return days === 365 ? "1 Year" : `${days} days`;
}

export function welcomeMessage(firstName: string): string {
  const safeName = escapeHtml(firstName);
  return (
    `<b>Welcome to TeleShift, ${safeName}</b>\n\n` +
    `Premium USA Numbers\n` +
    `Instant Activation\n` +
    `Live SMS Delivery\n` +
    `Clean & Reliable Lines` +
    `\n\n` +
    `Experience fast, secure, and high-quality number services trusted by our customers.\n\n` +
    `Use the menu below to get started.`
  );
}

export function howItWorksMessage(): string {
  return (
    `<b>How It Works</b>\n\n` +
    `<blockquote>` +
    `1. Browse — Pick a phone number from our catalog\n` +
    `2. Plan — Choose 30 days, 60 days, or 1 year\n` +
    `3. Pay — Complete payment from balance\n` +
    `4. Delivery — Admin connects the API session to your order\n` +
    `5. My Orders — Open your delivered order\n` +
    `6. SMS — Fetch incoming SMS/OTP while the rental is active` +
    `</blockquote>\n\n` +
    `💡 <b>Tip:</b> Use Deposit in the menu to top up your balance for instant purchases.\n\n` +
    `Questions? Tap Support in the menu.`
  );
}

export function numberListItem(n: PhoneNumber, index: number): string {
  const safeLabel = escapeHtml(n.label);
  const priceText =
    n.numberType === "rent"
      ? `30 Days: <b>$${n.priceUsdt} USDT</b>\n` +
        `60 Days: <b>$${n.rentPrice60Usdt} USDT</b>\n` +
        `1 Year: <b>$${n.rentPrice365Usdt} USDT</b>`
      : `Price: <b>$${n.priceUsdt} USDT</b>`;

  return (
    `<b>${index + 1}.</b> <code>${maskPhoneNumber(n.number)}</code>\n` +
    `<blockquote>` +
    `Category: <b>${escapeHtml(n.category ?? "Telegram")}</b>\n` +
    `Label: ${safeLabel}\n` +
    priceText +
    `</blockquote>\n`
  );
}

export function numberDetailMessage(n: PhoneNumber): string {
  const safeLabel = escapeHtml(n.label);
  return (
    `<b>Phone Number Details</b>\n\n` +
    `<blockquote>` +
    `Number: <code>${maskPhoneNumber(n.number)}</code>\n` +
    `Category: <b>${escapeHtml(n.category ?? "Telegram")}</b>\n` +
    `Description: ${safeLabel}\n` +
    `Price: <b>$${n.priceUsdt} USDT</b>\n` +
    `Status: ${n.status === "available" ? "Available" : "Unavailable"}` +
    `</blockquote>\n\n` +
    `Ready to purchase? Tap the button below.`
  );
}

export function paymentInstructionsMessage(
  orderId: number,
  price: string,
  number: string,
  rentalDays: number,
  usdtAddress: string,
  btcAddress: string,
  tonAddress?: string,
): string {
  let message =
    `<b>Order #${orderId} Created</b>\n\n` +
    `<blockquote>` +
    `Number: <code>${maskPhoneNumber(number)}</code>\n` +
    (rentalDays > 0 ? `Rental: <b>${rentalDurationLabel(rentalDays)}</b>\n` : "") +
    `Amount: <b>$${price} USDT</b>` +
    `</blockquote>\n\n`;

  message +=
    `\n<blockquote>` +
    `Tap "Pay From Balance" to complete your purchase using your available balance.` +
    `</blockquote>`;

  return message;
}

export function orderStatusMessage(order: Order, number: string): string {
  const statusMap: Record<string, string> = {
    pending_payment: "Awaiting Payment",
    pending_approval: "Paid — Waiting for Delivery",
    approved: "Delivered — Ready",
    rejected: "Rejected",
    completed: "Completed",
  };
  const isDelivered = order.status === "approved" || order.status === "completed";
  const numToShow = isDelivered ? (order.deliveryNumber ?? number) : maskPhoneNumber(number);
  const expiry = order.expiresAt
    ? `\nExpires: <b>${order.expiresAt.toLocaleDateString()}</b>`
    : "";
  return (
    `<b>Order #${order.id}</b>\n\n` +
    `<blockquote>` +
    `Number: <code>${numToShow}</code>\n` +
    (order.rentalDays > 0 ? `Rental: <b>${rentalDurationLabel(order.rentalDays)}</b>\n` : "") +
    `Amount: <b>$${order.rentalPriceUsdt} USDT</b>\n` +
    `Status: <b>${statusMap[order.status] ?? order.status}</b>` +
    expiry +
    (order.adminNote ? `\nNote: <i>${escapeHtml(order.adminNote)}</i>` : "") +
    `</blockquote>`
  );
}

export function balanceMessage(balance: string, userId: string): string {
  return (
    `<b>Your Balance</b>\n\n` +
    `<blockquote>` +
    `User ID: <code>${userId}</code>\n` +
    `Available: <b>$${balance} USDT</b>` +
    `</blockquote>\n\n` +
    `Use Deposit in the menu to top up your balance with crypto.`
  );
}

export function purchaseChannelAnnouncement(
  orderId: number,
  label: string,
  price: string,
  userId: string,
  rentalDays: number,
): string {
  return (
    `<b>New Purchase!</b>\n\n` +
    `<blockquote>` +
    `Item: ${escapeHtml(label)}\n` +
    (rentalDays > 0 ? `Rental: ${rentalDurationLabel(rentalDays)}\n` : "") +
    `Amount: $${price} USDT\n` +
    `Buyer ID: <code>${maskUserId(userId)}</code>\n` +
    `Order: #${orderId}` +
    `</blockquote>\n\n` +
    `<i>Powered by TeleShift</i>`
  );
}

export function adminNewOrderMessage(
  order: Order,
  number: string,
  username: string,
): string {
  return (
    `<b>New Order — Approval Required</b>\n\n` +
    `<blockquote>` +
    `Order: #${order.id}\n` +
    `User: ${escapeHtml(username)} (ID: <code>${order.telegramUserId}</code>)\n` +
    `Selected demo: <code>${number}</code>\n` +
    `Rental: <b>${rentalDurationLabel(order.rentalDays)}</b>\n` +
    `Amount: <b>$${order.rentalPriceUsdt} USDT</b>\n` +
    `TX Hash: <code>${escapeHtml(order.txHash ?? "not provided")}</code>` +
    `</blockquote>\n\n` +
    `Deliver the API token/session or reject below.`
  );
}
