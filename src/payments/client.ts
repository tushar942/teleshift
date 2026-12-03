import axios, { AxiosInstance, AxiosError } from "axios";
import crypto from "node:crypto";
import { logger } from "../utils/logger.js";
import { sortObjectKeys } from "../utils/helpers.js";
import { sleep } from "../utils/retry.js";
import type {
  CreatePaymentOptions,
  CreateInvoiceOptions,
  PaymentResponse,
  InvoiceResponse,
  MinAmountResponse,
  EstimateResponse,
} from "./types.js";

// ─── Error ──────────────────────────────────────────────────────────────────────

export class NowPaymentsAPIError extends Error {
  readonly statusCode: number | undefined;
  readonly body: string | undefined;

  constructor(
    message: string,
    options?: { statusCode?: number; body?: string },
  ) {
    super(message);
    this.name = "NowPaymentsAPIError";
    this.statusCode = options?.statusCode;
    this.body = options?.body;
  }
}

// ─── Client ─────────────────────────────────────────────────────────────────────

export class NowPaymentsClient {
  private api: AxiosInstance;
  private ipnSecret: string;
  private cache = new Map<string, { ts: number; data: unknown }>();

  constructor(apiKey: string, ipnSecret: string = "") {
    this.ipnSecret = ipnSecret;
    this.api = axios.create({
      baseURL: "https://api.nowpayments.io/v1",
      timeout: 30_000,
      headers: {
        "x-api-key": apiKey,
        "Content-Type": "application/json",
      },
    });
  }

  // ─── Internal request with retry ────────────────────────────────────────────

  private async request<T = Record<string, unknown>>(
    method: "GET" | "POST",
    path: string,
    options?: { params?: Record<string, unknown>; data?: Record<string, unknown> },
  ): Promise<T> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await this.api.request<T>({
          method,
          url: path,
          params: options?.params,
          data: options?.data,
        });
        return response.data;
      } catch (err) {
        lastError = err;
        const axiosErr = err as AxiosError;
        const status = axiosErr.response?.status;

        // Rate limited
        if (status === 429) {
          if (attempt >= 3) break;
          const retryAfter = axiosErr.response?.headers?.["retry-after"];
          const delay = retryAfter ? Math.max(1000, parseFloat(retryAfter) * 1000) : 1000 * 2 ** (attempt - 1);
          logger.warn({ attempt, delay }, "NOWPayments rate limited, retrying");
          await sleep(delay);
          continue;
        }

        // Server error
        if (status && status >= 500 && attempt < 3) {
          const delay = 1000 * 2 ** (attempt - 1);
          logger.warn({ attempt, status, delay }, "NOWPayments server error, retrying");
          await sleep(delay);
          continue;
        }

        // Client error — throw immediately
        let body: string | undefined;
        try {
          body = JSON.stringify(axiosErr.response?.data);
        } catch {
          body = String(axiosErr.response?.data ?? "");
        }

        throw new NowPaymentsAPIError(
          `NOWPayments request failed (status=${status}): ${body ?? axiosErr.message}`,
          { statusCode: status, body },
        );
      }
    }

    throw lastError;
  }

  // ─── Normalize currency ─────────────────────────────────────────────────────

  private norm(code: string | undefined): string | undefined {
    return code?.trim().toLowerCase() || undefined;
  }

  // ─── Public API methods ─────────────────────────────────────────────────────

  async createPayment(opts: CreatePaymentOptions): Promise<PaymentResponse> {
    const payload: Record<string, unknown> = {
      price_amount: opts.priceAmount,
      price_currency: this.norm(opts.priceCurrency) ?? "usd",
      pay_currency: this.norm(opts.payCurrency),
      is_fixed_rate: opts.isFixedRate ?? false,
      is_fee_paid_by_user: opts.isFeePaidByUser ?? true,
    };
    if (opts.ipnCallbackUrl) payload.ipn_callback_url = opts.ipnCallbackUrl;
    if (opts.orderId) payload.order_id = opts.orderId;
    if (opts.orderDescription) payload.order_description = opts.orderDescription;

    return this.request<PaymentResponse>("POST", "/payment", { data: payload });
  }

  async createInvoice(opts: CreateInvoiceOptions): Promise<InvoiceResponse> {
    const payload: Record<string, unknown> = {
      price_amount: opts.priceAmount,
      price_currency: this.norm(opts.priceCurrency) ?? "usd",
      is_fixed_rate: opts.isFixedRate ?? false,
      is_fee_paid_by_user: opts.isFeePaidByUser ?? true,
    };
    const payCurrency = this.norm(opts.payCurrency);
    if (payCurrency) payload.pay_currency = payCurrency;
    if (opts.orderId) payload.order_id = opts.orderId;
    if (opts.orderDescription) payload.order_description = opts.orderDescription;
    if (opts.ipnCallbackUrl) payload.ipn_callback_url = opts.ipnCallbackUrl;
    if (opts.successUrl) payload.success_url = opts.successUrl;
    if (opts.cancelUrl) payload.cancel_url = opts.cancelUrl;

    return this.request<InvoiceResponse>("POST", "/invoice", { data: payload });
  }

  async getPayment(paymentId: string): Promise<PaymentResponse> {
    return this.request<PaymentResponse>("GET", `/payment/${paymentId}`);
  }

  async getMinAmount(
    currencyFrom: string,
    currencyTo: string,
    options?: {
      fiatEquivalent?: string;
      isFixedRate?: boolean;
      isFeePaidByUser?: boolean;
    },
  ): Promise<MinAmountResponse> {
    const params: Record<string, unknown> = {
      currency_from: this.norm(currencyFrom),
      currency_to: this.norm(currencyTo),
      is_fixed_rate: false,
      is_fee_paid_by_user: true,
    };
    if (options?.fiatEquivalent) params.fiat_equivalent = this.norm(options.fiatEquivalent);

    return this.request<MinAmountResponse>("GET", "/min-amount", { params });
  }

  async getEstimate(
    amount: number,
    currencyFrom: string,
    currencyTo: string,
  ): Promise<EstimateResponse> {
    return this.request<EstimateResponse>("GET", "/estimate", {
      params: {
        amount,
        currency_from: this.norm(currencyFrom),
        currency_to: this.norm(currencyTo),
      },
    });
  }

  async getCurrencies(): Promise<string[]> {
    const cacheKey = "currencies";
    const cached = this.cache.get(cacheKey);
    const now = Date.now();

    if (cached && now - cached.ts < 300_000) {
      return cached.data as string[];
    }

    const data = await this.request<{ currencies: string[] }>("GET", "/currencies");
    const currencies = (data.currencies ?? []).map((c) => c.toLowerCase());
    this.cache.set(cacheKey, { ts: now, data: currencies });
    return currencies;
  }

  // ─── IPN Signature Verification ─────────────────────────────────────────────

  /**
   * Verify NOWPayments IPN webhook signature.
   *
   * Algorithm:
   * 1. Parse JSON from raw body
   * 2. Sort keys recursively
   * 3. Stringify with no spaces
   * 4. HMAC-SHA512 with IPN secret
   * 5. Constant-time compare with provided signature
   */
  verifyIpn(rawBody: Buffer | string, signature: string): boolean {
    if (!this.ipnSecret) return false;

    try {
      const payload = JSON.parse(
        typeof rawBody === "string" ? rawBody : rawBody.toString("utf-8"),
      );
      const sorted = sortObjectKeys(payload);
      const sortedStr = JSON.stringify(sorted);

      const digest = crypto
        .createHmac("sha512", this.ipnSecret)
        .update(sortedStr, "utf-8")
        .digest("hex");

      // Constant-time comparison
      const digestBuf = Buffer.from(digest, "utf-8");
      const sigBuf = Buffer.from(signature, "utf-8");
      if (digestBuf.length !== sigBuf.length) return false;
      return crypto.timingSafeEqual(digestBuf, sigBuf);
    } catch (err) {
      logger.warn({ err }, "IPN signature verification failed");
      return false;
    }
  }
}
