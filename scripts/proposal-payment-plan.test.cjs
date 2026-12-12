/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness for TS modules. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function loadTs(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, {
    exports, crypto, URL, console, TextEncoder,
    require(name) {
      assert.ok(name in dependencies, `Missing dependency ${name}`);
      return dependencies[name];
    },
  });
  return exports;
}

const { normalizePaymentPlan } = loadTs("src/lib/proposals/payment-plan.ts");
const stages = [2500, 3333, 4167].map((percentageBasisPoints, i) => ({
  label: `Etapa ${i + 1}`, percentageBasisPoints, dueDate: `2027-0${i + 1}-15`,
  amountCents: 1,
}));

test("three dated stages preserve the distribution and sum to the exact total", () => {
  const result = normalizePaymentPlan(stages, 1000001);
  assert.deepEqual(Array.from(result, stage => stage.type), ["DEPOSIT", "PROGRESS", "BALANCE"]);
  assert.deepEqual(Array.from(result, stage => stage.amountCents), [250000, 333300, 416701]);
  assert.deepEqual(Array.from(result, stage => stage.dueDate), stages.map(s => s.dueDate));
});

test("invalid percentages, impossible dates and reversed dates are rejected", () => {
  assert.throws(() => normalizePaymentPlan(stages.slice(0, 2), 1000001), /100%/);
  assert.throws(() => normalizePaymentPlan([{ ...stages[0], dueDate: "2027-02-30" }, ...stages.slice(1)], 1000001), /data/);
  assert.throws(() => normalizePaymentPlan([stages[1], stages[0], stages[2]], 1000001), /ordem/);
  assert.throws(() => normalizePaymentPlan(stages, 2), /R\$ 0,01/);
});

test("payment in full uses one initial stage", () => {
  const [stage] = normalizePaymentPlan([{ ...stages[0], percentageBasisPoints: 10000 }], 999999);
  assert.equal(stage.type, "FULL");
  assert.equal(stage.amountCents, 999999);
});

test("dated PIX propagates the exact due date to Asaas and reuses the saved link", async () => {
  let requests = 0;
  let order;
  let hold = false;
  const milestone = { id: "m1", proposal_id: "p1", amount_cents: 12345, label: "Entrada", due_date: "2027-01-15" };
  const { createProposalMilestoneCheckout } = loadTs("src/lib/proposals/payment-service.ts", {
    "@/lib/cloudflare-runtime": {},
    "@/lib/payments/asaas/client": { AsaasApiError: class extends Error {} },
    "@/lib/payments/asaas/checkouts": {},
    "@/lib/payments/asaas/payment-links": {},
    "@/lib/payments/asaas/customers": { findOrCreateAsaasCustomer: async () => ({ id: "cus_qa" }) },
    "@/lib/payments/asaas/payments": { createAsaasDirectPayment: async payload => {
      requests++;
      assert.equal(payload.dueDate, "2027-01-15");
      assert.equal(payload.billingType, "PIX");
      assert.equal(payload.value, 123.45);
      return { id: "pay_qa", invoiceUrl: "https://sandbox.example/qa" };
    } },
    "@/lib/payments/orders-repository": {
      getOrderById: async () => order,
      insertOrder: async value => (order = value),
      updateOrder: async (_id, patch) => Object.assign(order, patch),
    },
    "@/lib/proposals/payment-status": {
      canReuseProposalCheckout: record => Boolean(record.checkoutUrl),
      isPaidOrder: () => false, isProposalCheckoutExpired: () => false,
    },
    "@/lib/proposals/repository": {
      getProposalMilestone: async () => milestone,
      claimProposalMilestoneCheckout: async () => { assert.equal(hold, false); hold = true; },
      releaseProposalMilestoneCheckout: async () => { hold = false; },
      attachOrderToMilestone: async ({ orderId }) => { milestone.order_id = orderId; },
    },
    "@/lib/proposals/card-installments": {},
  });
  const input = { milestoneId: "m1", paymentMethod: "PIX", customerCpfCnpj: "99999999999", snapshot: {
    proposal: { id: "p1", client_name: "QA", client_email: "qa@example.invalid" },
    milestones: [milestone],
  } };
  assert.equal((await createProposalMilestoneCheckout(input)).checkoutUrl, "https://sandbox.example/qa");
  assert.equal(order.asaasCheckoutId, null);
  assert.equal(order.asaasPaymentId, "pay_qa");
  assert.equal((await createProposalMilestoneCheckout(input)).reused, true);
  assert.equal(requests, 1);
  assert.equal(hold, false);
});
