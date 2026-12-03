import { sleep } from "../utils/retry.js";

export interface SmsRecord {
  code: string;
  code_time: string;
  expired_date: string;
}

const DEFAULT_SMS_TIMEOUT_MS = 5000;

function normalizeToken(apiToken: string): string {
  let token = apiToken.trim();

  // Handle cases where the input contains a '----' separator
  if (token.includes("----")) {
    const parts = token.split("----");
    token = parts[parts.length - 1].trim();
  }

  // Handle cases where the input is a full URL containing '?token=' or '&token='
  if (token.includes("token=")) {
    const match = token.match(/[?&]token=([^&]+)/);
    if (match) {
      token = match[1];
    }
  }

  return token;
}

export async function fetchSmsCode(
  apiToken: string,
  timeoutMs = DEFAULT_SMS_TIMEOUT_MS,
): Promise<SmsRecord | null> {
  const token = normalizeToken(apiToken);
  const url = `https://api.sms8.net/api/record?token=${encodeURIComponent(token)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { code: number; data: SmsRecord };
    if (json.code !== 1) return null;
    return json.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export interface PollSmsOptions {
  attempts?: number;
  intervalMs?: number;
  timeoutMs?: number;
}

export async function pollSmsCode(
  apiToken: string,
  options: PollSmsOptions = {},
): Promise<SmsRecord | null> {
  const { attempts = 6, intervalMs = 2000, timeoutMs = DEFAULT_SMS_TIMEOUT_MS } = options;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const sms = await fetchSmsCode(apiToken, timeoutMs);
    if (sms?.code) return sms;

    if (attempt < attempts) {
      await sleep(intervalMs);
    }
  }

  return null;
}
