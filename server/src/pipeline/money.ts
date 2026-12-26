export type Money = { currency: string; amount: number };

const DEFAULT_CURRENCY = "INR";

const CURRENCIES: Record<string, string> = {
  "₹": "INR", rs: "INR", "rs.": "INR", inr: "INR",
  "£": "GBP", gbp: "GBP",
  "$": "USD", usd: "USD",
  "€": "EUR", eur: "EUR",
};

const SCALES: Record<string, number> = {
  thousand: 1e3,
  lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
  million: 1e6, mn: 1e6,
  crore: 1e7, crores: 1e7, cr: 1e7,
  billion: 1e9, bn: 1e9,
};

const CURRENCY = "₹|rs\\.?|inr|£|gbp|\\$|usd|€|eur";
const NUMBER = "\\d[\\d,]*(?:\\.\\d+)?";
const SCALE = "thousand|lakhs?|lacs?|million|mn|crores?|cr|billion|bn";
const MONEY_RE = new RegExp(`^(-?)\\s*(${CURRENCY})?\\s*(-?)(${NUMBER})\\s*(${SCALE})?\\s*(${CURRENCY})?(?:\\s*/-)?$`, "i");

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Reads a value that is wholly an amount. An amount without a currency is taken as rupees. */
export function parseMoney(value: string): Money | null {
  const match = value.trim().match(MONEY_RE);
  if (!match) return null;
  const [, minusBefore, prefix, minusAfter, digits, scale, suffix] = match;
  const code = prefix ?? suffix;
  const currency = code ? CURRENCIES[code.toLowerCase()] : DEFAULT_CURRENCY;
  const scaled = Number(digits.replace(/,/g, "")) * (scale ? SCALES[scale.toLowerCase()] : 1);
  const amount = Math.round(scaled * 100) / 100;
  return { currency, amount: minusBefore || minusAfter ? -amount : amount };
}

/** Shows rupee amounts with Indian grouping. Other currencies stay exactly as the document wrote them. */
export function formatMoney(value: string): string {
  const money = parseMoney(value);
  return money?.currency === "INR" ? inr.format(money.amount) : value;
}
