import { test } from "node:test";
import assert from "node:assert/strict";
import { Formatter } from "../src/i18n/Formatter";

const format = new Formatter("en-US");

test("money clamps negatives and shows a third digit for amounts under ten cents", () => {
  assert.equal(format.money(-3), "$0.00");
  assert.equal(format.money(0), "$0.00");
  assert.equal(format.money(0.05), "$0.050");
  assert.equal(format.money(0.1), "$0.10");
  assert.equal(format.money(12.345), "$12.35");
});

test("points keep one decimal below ten and round above it", () => {
  assert.equal(format.points(-1), "0%");
  assert.equal(format.points(2.5), "2.5%");
  assert.equal(format.points(9.25), "9.3%");
  assert.equal(format.points(42.6), "43%");
});

test("tokens are rounded, clamped and compacted with a localized word", () => {
  assert.equal(format.tokens(-10), "0 tokens");
  assert.equal(format.tokens(999.6), "1K tokens");
  assert.equal(format.tokens(1234), "1.2K tokens");
  assert.equal(format.tokens(2_500_000), "2.5M tokens");
  assert.equal(new Formatter("ru").tokens(1500), "1,5\u00a0тыс. токенов");
});

test("budget picks the formatter for its unit", () => {
  assert.equal(format.budget(0.05, "usd"), format.money(0.05));
  assert.equal(format.budget(7.5, "percent"), format.points(7.5));
  assert.equal(format.budget(1234, "tokens"), format.tokens(1234));
});

test("currency follows the locale", () => {
  assert.equal(new Formatter("pt-BR").money(3.5), "US$ 3,50");
});
