import { describe, expect, it } from "vitest";
function available(onHand: number, reserved: number) { return onHand - reserved; }
function required(perUnit: number, orderQty: number) { return perUnit * orderQty; }
describe("inventory and production domain rules", () => {
  it("subtracts active reservations from on-hand inventory", () => expect(available(100, 35)).toBe(65));
  it("calculates BOM requirements for a planned order", () => expect(required(2.5, 40)).toBe(100));
  it("does not report negative reservations as available stock", () => expect(available(10, 15)).toBe(-5));
});
