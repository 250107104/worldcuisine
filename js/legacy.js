import { getAccountId } from "./auth.js";
import { getData } from "./storage.js";
import { importPersonalEntry, markCountryExplored, markDishExplored } from "./personal.js";
import { getCountryById } from "./data.js";

const keyFor = (kind) => `worldcuisine:${kind}`;
const kinds = ["watchlist", "favorites", "tried", "ratings", "reviews", "explored", "countries"];

function readEntries(kind) {
  const data = getData(keyFor(kind), kind === "ratings" ? {} : []);
  if (kind === "ratings") return Object.entries(data);
  return Array.isArray(data) ? data : [];
}

export const hasLegacyData = () => kinds.some((kind) => readEntries(kind).length > 0);

export async function importLegacyData() {
  const accountId = getAccountId();
  let imported = 0;
  let remaining = 0;
  let firstError = "";
  for (const kind of kinds) {
    const entries = readEntries(kind);
    const pending = [];
    for (const entry of entries) {
      try {
        if (getAccountId() !== accountId) throw new Error("Your session changed. Log in and try again.");
        if (kind === "ratings") {
          await importPersonalEntry(kind, entry[0], { rating: entry[1] });
        } else if (kind === "reviews") {
          await importPersonalEntry(kind, entry.mealId, { rating: entry.rating, text: entry.text });
        } else if (kind === "explored") {
          await markDishExplored(entry);
        } else if (kind === "countries") {
          const country = getCountryById(entry.id);
          if (!country) throw new Error("A saved country is no longer in the catalog.");
          await markCountryExplored(country.iso2);
        } else {
          await importPersonalEntry(kind, entry.id);
        }
        imported++;
      } catch (error) {
        pending.push(entry);
        firstError ||= error.message;
      }
    }
    if (pending.length < entries.length) {
      const value = kind === "ratings" ? Object.fromEntries(pending) : pending;
      try {
        localStorage.setItem(`${keyFor(kind)}:${accountId}`, JSON.stringify(value));
      } catch {
        firstError ||= "This browser could not update its old data after the transfer.";
      }
    }
    remaining += pending.length;
  }
  return { imported, remaining, firstError };
}
