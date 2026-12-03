import { getAccountId } from "./auth.js";

// Read browser data from releases before personal data moved to PostgreSQL.
export function getData(key, fallback) {
  const accountId = getAccountId();
  if (!accountId) return fallback;
  try {
    return JSON.parse(localStorage.getItem(`${key}:${accountId}`)) ?? fallback;
  } catch {
    return fallback;
  }
}

export const AVATARS = ["🍜", "🍕", "🍣", "🌮", "🥐", "🍩", "🥑", "🍓"];
