import { Markup } from "telegraf";

/**
 * Creates an inline callback button with a custom style (primary, success, or danger).
 * Supported by Telegram Bot API 9.4+ (style is ignored on older client versions).
 */
export function coloredCallbackButton(
  text: string,
  data: string,
  style: "primary" | "success" | "danger",
) {
  return {
    ...Markup.button.callback(text, data),
    style,
  } as any;
}

// ─── Main Menu ──────────────────────────────────────────────────────────────────

export const mainMenuInline = Markup.inlineKeyboard([
  [
    Markup.button.url("Aged Accounts", "https://t.me/TelehubStorebot"),
    coloredCallbackButton("My Orders", "menu_orders", "primary"),
  ],
  [
    coloredCallbackButton("Rent Numbers", "menu_days", "primary"),
  ],
  [
    coloredCallbackButton("Deposit", "menu_deposit", "success"),
    coloredCallbackButton("Balance", "menu_balance", "success"),
  ],
  [
    coloredCallbackButton("Purchases", "menu_purchases", "primary"),
    coloredCallbackButton("How It Works", "menu_howto", "primary"),
  ],
  [
    coloredCallbackButton("Support", "menu_support", "danger"),
  ],
]);

// ─── Category List Folders ───────────────────────────────────────────────────────

export function categoryListInline(categories: string[], rentalDays?: number) {
  const buttons = categories.map((cat) =>
    coloredCallbackButton(
      cat,
      rentalDays
        ? `browse_cat_days:${rentalDays}:${encodeURIComponent(cat)}:0`
        : `browse_cat:${cat}:0`,
      "primary",
    )
  );
  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(buttons.slice(i, i + 2));
  }
  rows.push([coloredCallbackButton("Back to Menu", "menu_main", "danger")]);
  return Markup.inlineKeyboard(rows);
}

// ─── Category Browse Paginated ───────────────────────────────────────────────────

export function categoryBrowseInline(
  numbers: Array<{ id: number; number: string }>,
  page: number,
  totalPages: number,
  category: string,
  rentalDays?: number,
) {
  const rows: any[][] = [];

  // 1. Grid of Buy buttons (numbered 1 to numbers.length based on offset)
  const buyButtons = numbers.map((n, i) => {
    const itemIndex = page * 10 + i + 1;
    const callback = rentalDays ? `rent_buy:${n.id}:${rentalDays}` : `buy_${n.id}`;
    return coloredCallbackButton(`Buy #${itemIndex}`, callback, "success");
  });

  for (let i = 0; i < buyButtons.length; i += 2) {
    rows.push(buyButtons.slice(i, i + 2));
  }

  // 2. Pagination row
  const paginationRow: any[] = [];
  if (page > 0) {
    paginationRow.push(
      coloredCallbackButton(
        "« Prev",
        rentalDays
          ? `browse_cat_days:${rentalDays}:${encodeURIComponent(category)}:${page - 1}`
          : `browse_cat:${category}:${page - 1}`,
        "primary",
      )
    );
  }

  paginationRow.push(
    coloredCallbackButton(
      `Page ${page + 1}/${totalPages}`,
      rentalDays
        ? `browse_cat_days:${rentalDays}:${encodeURIComponent(category)}:${page}`
        : `browse_cat:${category}:${page}`,
      "primary",
    )
  );

  if (page < totalPages - 1) {
    paginationRow.push(
      coloredCallbackButton(
        "Next »",
        rentalDays
          ? `browse_cat_days:${rentalDays}:${encodeURIComponent(category)}:${page + 1}`
          : `browse_cat:${category}:${page + 1}`,
        "primary",
      )
    );
  }

  if (totalPages > 1) {
    rows.push(paginationRow);
  }

  // 3. Back row
  rows.push([
    coloredCallbackButton("Back to Categories", "menu_browse", "danger")
  ]);

  return Markup.inlineKeyboard(rows);
}

// ─── Number ─────────────────────────────────────────────────────────────────────

export function numberDetailInline(numberId: number) {
  return Markup.inlineKeyboard([
    [coloredCallbackButton("Buy This Number", `buy_${numberId}`, "success")],
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

export function rentalDurationInline(numberId?: number) {
  const callback = (days: number) =>
    numberId ? `rent_buy:${numberId}:${days}` : `rent_days:${days}`;

  return Markup.inlineKeyboard([
    [
      coloredCallbackButton("30 Days", callback(30), "success"),
      coloredCallbackButton("60 Days", callback(60), "success"),
    ],
    [coloredCallbackButton("1 Year", callback(365), "success")],
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

export function renewalDurationInline(orderId: number) {
  return Markup.inlineKeyboard([
    [
      coloredCallbackButton("30 Days", `renew_pay:${orderId}:30`, "success"),
      coloredCallbackButton("60 Days", `renew_pay:${orderId}:60`, "success"),
    ],
    [coloredCallbackButton("1 Year", `renew_pay:${orderId}:365`, "success")],
    [coloredCallbackButton("Back to My Orders", "menu_orders", "primary")],
  ]);
}

// ─── Payment ────────────────────────────────────────────────────────────────────

export function paymentConfirmInline(orderId: number) {
  return Markup.inlineKeyboard([
    // [coloredCallbackButton("I Have Sent Payment", `paid_${orderId}`, "success")],
    [coloredCallbackButton("Pay From Balance", `paybal_${orderId}`, "primary")],
    [coloredCallbackButton("Cancel Order", `cancel_${orderId}`, "danger")],
  ]);
}

// ─── Admin ──────────────────────────────────────────────────────────────────────

export function adminOrderInline(orderId: number) {
  return Markup.inlineKeyboard([
    [
      coloredCallbackButton("Deliver", `deliver_${orderId}`, "success"),
      coloredCallbackButton("Reject", `reject_${orderId}`, "danger"),
    ],
  ]);
}

// ─── OTP ────────────────────────────────────────────────────────────────────────

export function fetchOtpInline(orderId: number, allowRenew = false) {
  const rows = [
    [coloredCallbackButton("Fetch SMS", `otp_${orderId}`, "success")],
  ];

  if (allowRenew) {
    rows.push([coloredCallbackButton("Renew", `renew_${orderId}`, "primary")]);
  }

  rows.push([coloredCallbackButton("Back to Menu", "menu_main", "danger")]);
  return Markup.inlineKeyboard(rows);
}

export function renewOrderInline(orderId: number) {
  return Markup.inlineKeyboard([
    [coloredCallbackButton("Renew", `renew_${orderId}`, "primary")],
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

export function orderDeliveryInline() {
  return Markup.inlineKeyboard([
    [coloredCallbackButton("My Orders", "menu_orders", "primary")],
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

// ─── Channel ────────────────────────────────────────────────────────────────────

export function channelLinkInline(channelUrl: string) {
  return Markup.inlineKeyboard([
    [Markup.button.url("Open Purchases Channel", channelUrl)],
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

// ─── Back ───────────────────────────────────────────────────────────────────────

export function backToMenuInline() {
  return Markup.inlineKeyboard([
    [coloredCallbackButton("Back to Menu", "menu_main", "danger")],
  ]);
}

// ─── Deposit currency keyboard ──────────────────────────────────────────────────

export function depositCurrencyInline(
  currencies: Array<{ code: string; label: string }>,
) {
  const buttons = currencies.map((c) =>
    coloredCallbackButton(c.label, `dep_currency:${c.code}`, "primary"),
  );
  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(buttons.slice(i, i + 2));
  }
  rows.push([coloredCallbackButton("Back to Menu", "menu_main", "danger")]);
  return Markup.inlineKeyboard(rows);
}

// ─── Deposit Cancel Keyboard ────────────────────────────────────────────────────

export function cancelDepositInline(paymentId: number) {
  return Markup.inlineKeyboard([
    [coloredCallbackButton("Cancel Deposit", `cancel_dep:${paymentId}`, "danger")],
  ]);
}

export function depositInvoiceInline(invoiceUrl: string, paymentId: number) {
  return Markup.inlineKeyboard([
    [Markup.button.url("Open Invoice", invoiceUrl)],
    [coloredCallbackButton("Cancel Deposit", `cancel_dep:${paymentId}`, "danger")],
  ]);
}
