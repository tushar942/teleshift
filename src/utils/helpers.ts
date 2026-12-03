/**
 * Escape HTML special characters for safe use in Telegram HTML parse mode.
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Mask the last 5 digits of a user ID for public display.
 */
export function maskUserId(userId: string): string {
  if (userId.length <= 5) return "*".repeat(userId.length);
  return userId.slice(0, -5) + "*****";
}

/**
 * Sort object keys recursively — used for NOWPayments IPN signature verification.
 */
export function sortObjectKeys(obj: unknown): unknown {
  if (obj === null || obj === undefined || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sortObjectKeys);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
    sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
  }
  return sorted;
}

/**
 * Truncate a string for error messages.
 */
export function truncate(text: string, maxLength = 300): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/**
 * Mask the last 4 digits of a phone number.
 */
export function maskPhoneNumber(number: string): string {
  if (!number) return "";
  if (number.length <= 4) return "X".repeat(number.length);
  return number.slice(0, -4) + "XXXX";
}

/**
 * Extract OTP/verification code from raw SMS text.
 */
export function extractOtpCode(text: string): string {
  if (!text) return "";

  // 1. Look for patterns like "code: 356-425" or "code: 123456"
  // This matches "code: 356-425", "code:123456", "code is 123456", etc.
  const codeRegex = /(?:code|otp|verification|is)\D*(\d{3}[-\s]\d{3,4}|\d{4,8})\b/i;
  const match = text.match(codeRegex);
  if (match) {
    return match[1];
  }

  // 2. Fallback: search for any 5-8 digit number or 3-4 digit hyphenated groups (e.g. 123-456)
  const fallbackRegex = /\b(\d{3}[-\s]\d{3,4}|\d{5,8})\b/;
  const fallbackMatch = text.match(fallbackRegex);
  if (fallbackMatch) {
    return fallbackMatch[1];
  }

  // If we can't extract, return the whole text
  return text;
}
