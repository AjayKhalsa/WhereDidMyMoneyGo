import assert from "node:assert/strict";
import test from "node:test";
import { buildCategorySeed } from "@/lib/domain/categories";
import { categorySearchMatch } from "@/lib/domain/category-search";
import { INDIAN_MERCHANTS } from "@/lib/engine/indian-merchants";
import { deriveRulePattern } from "@/lib/engine/learning";
import { canQuickSave, parseExpenseInput } from "@/lib/engine/parser";
import { classifiedAlert, suggestCategory } from "@/lib/gmail/classification";
import type { Alert } from "@/lib/gmail/alerts";
import { buildImportDrafts } from "@/lib/import/build-drafts";
import { makeRule } from "../helpers/factories";

const categories = buildCategorySeed();
const bankAlert = (merchant: string, amount = 30000): Alert => ({
  merchant, amount, bank: "HDFC", instrument: "bank", tail: "7900", direction: "debit", date: "2026-12-21",
});

test("the researched catalogue routes display names to the same category in Gmail and quick entry", () => {
  for (const {name, categoryId} of INDIAN_MERCHANTS) {
    assert.ok(categories.some(c => c.id === categoryId), name);
    const result = suggestCategory(bankAlert(name), [], categories);
    assert.equal(result.categoryId, categoryId, name);
    assert.equal(result.needsReview, false, name);
    assert.equal(parseExpenseInput(`300 ${name}`).categoryId, categoryId, name);
  }
});

test("specific products take priority over parent brands and quick commerce keeps its label at meal times", () => {
  const payments = {
    "BLINKIT GOVIND M": "dining.quick-commerce",
    "Grofers India": "dining.quick-commerce",
    "Zepto Marketplace": "dining.quick-commerce",
    "ZEPTONOW": "dining.quick-commerce",
    "SWIGGY INSTAMART PRIVATE LIMITED": "dining.quick-commerce",
    "BIG BASKET NOW": "dining.quick-commerce",
    "JIO MART": "dining.quick-commerce",
    "Jio JioMart": "dining.quick-commerce",
    "Amazon Seller Services": "shopping.marketplace",
    "FLIPKART INTERNET": "shopping.marketplace",
    "Meesho Payments": "shopping.marketplace",
    "MYNTRA DESIGNS": "shopping.clothing",
    "AMAZON PRIME": "bills.subscription",
    "AMAZON PRIME VIDEO": "entertainment.ott",
    "Nykaa Fashion": "shopping.clothing",
    "Nykaa": "shopping.beauty",
    "TEA POST BANDRA": "dining.tea",
    "Nariyal Pani": "dining.tea",
    "Example Café Bandra": "dining.coffee",
    "Example Bakery": "dining.bakery",
    "Example Brewing Company Pub": "dining.drinks",
    "CHEMBUR HOSP PRO TRST AC SUSHRUT HS AND RE": "health.hospital",
    "FOODTEMPT HOSPITALITY PRIVATE LIMITED": "dining.restaurant",
  };
  for (const [name,id] of Object.entries(payments)) {
    const occurredAt = "2026-12-21T22:13:00";
    const actual = name.startsWith("FOODTEMPT") ? undefined : occurredAt;
    assert.equal(suggestCategory({...bankAlert(name), occurredAt:actual, timeSource:"bank", timeConfidence:"exact"}, [], categories).categoryId, id, name);
    assert.equal(parseExpenseInput(`300 ${name}`, {actualTime:actual}).categoryId, id, name);
  }
  const [statement] = buildImportDrafts([{ date:"2026-12-21", narration:"UPI-ZEPTO CAFE-example@upi-123456789012", withdrawal:30000,deposit:0 }], "bank", [], []);
  assert.equal(statement?.categoryId, "dining.delivery");
});

test("explicit gifts can be for anyone, with no gift inference from the recipient or marketplace alone", () => {
  for (const [entry, id] of [
    ["birthday gift for Maya from Amazon", "gifts.personal"],
    ["cash gift for Mum", "gifts.cash"],
    ["flowers for Rahul", "gifts.flowers"],
    ["gift card for Neha", "gifts.cards"],
    ["charity donation", "gifts.donations"],
    ["gift", "gifts.personal"],
  ]) {
    const result = parseExpenseInput(`1200 ${entry}`);
    assert.equal(result.type, "EXPENSE", entry);
    assert.equal(result.categoryId, id, entry);
  }
  assert.equal(parseExpenseInput("1200 Amazon").categoryId, "shopping.marketplace");
  assert.notEqual(suggestCategory(bankAlert("Example Person"), [], categories).categoryId, "gifts.personal");
  assert.ok(categorySearchMatch("gifts.personal", "Gifts for people", "birthday gift"));
  assert.ok(categorySearchMatch("dining.quick-commerce", "Quick commerce", "blinkit"));
  const rule = makeRule({pattern:"amazon",categoryId:"shopping.marketplace",confidence:0.95});
  const gift = parseExpenseInput("1200 Amazon birthday gift for Maya", {rules:[rule]});
  assert.equal(gift.categoryId, "gifts.personal");
  assert.equal(gift.matchedRuleId, undefined);
});

test("one-off item corrections, ambiguous gateways and financial purpose are bounded", () => {
  const blinkit = makeRule({pattern:"blinkit",categoryId:"dining.snacks",confidence:0.95,timesApplied:1,learningEvidence:{source:"gmail-correction",merchantKey:"blinkit",support:1,exampleIds:[]}});
  assert.equal(suggestCategory(bankAlert("Blinkit"), [blinkit], categories).categoryId, "dining.quick-commerce");
  assert.equal(suggestCategory(bankAlert("Blinkit"), [{...blinkit, learningEvidence:{...blinkit.learningEvidence!,support:2}}], categories).categoryId, "dining.quick-commerce");
  assert.equal(suggestCategory(bankAlert("Blinkit"), [{...blinkit, categoryId:"dining.groceries"}], categories).categoryId, "dining.groceries");
  const meesho = makeRule({pattern:"meesho",categoryId:"gifts",confidence:0.6,timesApplied:1,learningEvidence:{source:"manual-correction",merchantKey:"meesho",support:1,exampleIds:[]}});
  assert.equal(suggestCategory(bankAlert("Meesho"), [meesho], categories).categoryId, "shopping.marketplace");
  const services = makeRule({pattern:"services",merchant:"Apple Media Services",categoryId:"bills.subscription",confidence:0.6,timesApplied:1});
  assert.equal(suggestCategory(bankAlert("Amazon Seller Services"), [services], categories).categoryId, "shopping.marketplace");
  assert.equal(deriveRulePattern("Online Payment Services"), null);
  for (const label of ["AMAZON PAY INDIA PRIVATE LIMITED", "Razorpay", "Swiggy Amazon"]) {
    assert.equal(suggestCategory(bankAlert(label,4900), [], categories).needsReview, true, label);
    assert.equal(canQuickSave(parseExpenseInput(`49 ${label}`)), false, label);
  }
  assert.equal(suggestCategory({...bankAlert("Flipkart Minutes"),direction:"credit"}, [], categories).needsReview, true);
  assert.equal(suggestCategory({...bankAlert("Flipkart Minutes"),special:true}, [], categories).needsReview, true);
  const wallet = bankAlert("OLA FINANCIAL SERVICES PRIVATE LIMITED");
  assert.equal(classifiedAlert(wallet, [], categories).special, true);
  assert.equal(suggestCategory(wallet, [], categories).needsReview, true);
  assert.equal(suggestCategory(bankAlert("Ola Cabs"), [], categories).categoryId, "transport.cab");
});
