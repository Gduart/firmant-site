/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness for the repository. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/briefings/repository.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function repository(record) {
  const exports = {};
  const writes = [];
  const audits = [];
  vm.runInNewContext(code, {
    exports,
    require(name) {
      if (name === "@/lib/workflow/db") return {
        workflowFirst: async () => record,
        workflowRun: async (...args) => { writes.push(args); },
        workflowNow: () => new Date().toISOString(),
      };
      if (name === "@/lib/workflow/audit") return { recordAuditEvent: async event => { audits.push(event); } };
      if (["@/lib/cloudflare-runtime", "@/lib/workflow/tokens"].includes(name)) return {};
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return { ...exports, writes, audits };
}

const minimal = {
  id: "test-briefing", status: "DRAFT", responsible_name: "Test Client",
  email: "test@example.com", whatsapp: "447700900123",
  project_name: "Video", scope_description: "Product video", privacy_consent: 1,
  link_expires_at: "2099-01-01T00:00:00.000Z",
};

for (const whatsapp of ["447700900123", "5511999999999"]) {
  test(`briefing accepts contact ${whatsapp.slice(0, 2)} without document or address`, async () => {
    const record = { ...minimal, whatsapp };
    const repo = repository(record);
    await repo.submitBriefing(record);
    assert.equal(repo.writes.length, 1);
    assert.match(repo.writes[0][0], /SUBMITTED/);
    assert.equal(repo.audits[0].eventType, "BRIEFING_SUBMITTED");
  });
}

for (const field of ["responsible_name", "email", "whatsapp", "project_name", "scope_description", "privacy_consent"]) {
  test(`submission still requires ${field}`, async () => {
    const record = { ...minimal, [field]: null };
    const repo = repository(record);
    await assert.rejects(repo.submitBriefing(record));
    assert.equal(repo.writes.length, 0);
  });
}

test("partial draft accepts an international phone without fiscal data", async () => {
  const repo = repository(minimal);
  await repo.saveBriefingDraft(minimal, { whatsapp: "+44 7700 900123" });
  const values = repo.writes[0][1];
  assert.equal(values[8], "447700900123");
  assert.equal(values[3], null);
  assert.equal(values[9], null);
});
