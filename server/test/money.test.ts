import { describe, expect, it } from "vitest";
import { valueKeyFor } from "../src/pipeline/facts.js";
import { formatMoney, parseMoney } from "../src/pipeline/money.js";

describe("rupee amounts", () => {
  it.each(["2400000", "₹24,00,000", "Rs. 24,00,000/-", "INR 2,400,000", "₹24 lakh", "0.24 crore", "2400000.00"])(
    "reads %s as the same amount",
    (value) => {
      expect(formatMoney(value)).toBe("₹24,00,000");
      expect(valueKeyFor("revenue", value)).toBe("money:INR:2400000");
    },
  );

  it("keeps paise and negative amounts", () => {
    expect(formatMoney("1234567.5")).toMatch(/^₹12,34,567\.50?$/);
    expect(parseMoney("-₹500")).toEqual({ currency: "INR", amount: -500 });
  });

  it("does not relabel or equate foreign currencies", () => {
    expect(formatMoney("£2,400,000")).toBe("£2,400,000");
    expect(valueKeyFor("revenue", "£2,400,000")).not.toBe(valueKeyFor("revenue", "₹2,400,000"));
  });

  it("leaves text that is not an amount alone", () => {
    expect(formatMoney("not disclosed")).toBe("not disclosed");
  });
});
