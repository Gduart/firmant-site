import { getEnvValue } from "@/lib/cloudflare-runtime";
import type {
  BriefingAttachmentRecord,
  BriefingCommercialProgress,
  BriefingDraftInput,
  BriefingRecord,
} from "@/lib/briefings/types";
import { canEditBriefing } from "@/lib/briefings/types";
import { recordAuditEvent } from "@/lib/workflow/audit";
import {
  addDaysIso,
  workflowAll,
  workflowFirst,
  workflowNow,
  workflowRun,
} from "@/lib/workflow/db";
import { createOpaqueToken, decryptOpaqueToken, encryptOpaqueToken, hashOpaqueToken } from "@/lib/workflow/tokens";

const MAX_BRIEFINGS = 300;

export async function createBriefingLink(input: {
  responsibleName?: string;
  email?: string;
  createdBy: string;
}) {
  const id = crypto.randomUUID();
  const token = createOpaqueToken();
  const tokenHash = await hashOpaqueToken(token);
  const tokenCiphertext = await encryptOpaqueToken(token);
  const now = workflowNow();
  const referenceNumber = buildReferenceNumber("BRF");

  await workflowRun(
    `
      INSERT INTO briefing_requests (
        id, reference_number, access_token_hash, status, responsible_name,
        email, link_expires_at, created_at, updated_at, share_token_ciphertext
      ) VALUES (?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      referenceNumber,
      tokenHash,
      clean(input.responsibleName),
      cleanEmail(input.email),
      await briefingLinkExpiresAt(now),
      now,
      now,
      tokenCiphertext,
    ],
  );
  await recordAuditEvent({
    entityType: "BRIEFING",
    entityId: id,
    eventType: "BRIEFING_LINK_CREATED",
    actorType: "ADMIN",
    actorId: input.createdBy,
  });

  return {
    briefing: await getBriefingById(id),
    token,
  };
}

async function briefingLinkExpiresAt(now: string) {
  const days = Number(await getEnvValue("BRIEFING_LINK_TTL_DAYS"));
  return addDaysIso(now, Number.isFinite(days) && days > 0 ? Math.min(days, 90) : 14);
}

export async function shareBriefingLink(briefing: BriefingRecord, actorId: string) {
  const now = workflowNow();
  const existing = briefing.share_token_ciphertext
    ? await decryptOpaqueToken(briefing.share_token_ciphertext)
    : null;
  if (existing && briefing.link_expires_at > now) return existing;

  // A legacy record only has the original hash. Keep that URL valid alongside the share URL.
  const token = existing ?? createOpaqueToken();
  const shareHash = existing ? briefing.share_token_hash : await hashOpaqueToken(token);
  const updated = await workflowFirst<{ id: string }>(
    `UPDATE briefing_requests
     SET share_token_hash = ?, share_token_ciphertext = ?, link_expires_at = ?
     WHERE id = ? AND share_token_ciphertext IS ? AND link_expires_at = ?
     RETURNING id`,
    [
      shareHash,
      await encryptOpaqueToken(token),
      briefing.link_expires_at > now ? briefing.link_expires_at : await briefingLinkExpiresAt(now),
      briefing.id,
      briefing.share_token_ciphertext,
      briefing.link_expires_at,
    ],
  );
  if (!updated) throw new Error("O link foi alterado. Tente novamente.");
  await recordAuditEvent({
    entityType: "BRIEFING",
    entityId: briefing.id,
    eventType: "BRIEFING_LINK_SHARED",
    actorType: "ADMIN",
    actorId,
  });
  return token;
}

export async function listBriefings(params: { status?: string; q?: string }) {
  const clauses: string[] = [];
  const values: Array<string | number | null> = [];
  const currentTime = workflowNow();

  if (params.status) {
    clauses.push("b.status = ?");
    values.push(params.status);
  }

  if (params.q?.trim()) {
    const query = `%${params.q.trim()}%`;
    clauses.push(`(
      b.reference_number LIKE ? OR IFNULL(b.responsible_name, '') LIKE ?
      OR IFNULL(b.email, '') LIKE ? OR IFNULL(b.project_name, '') LIKE ?
      OR IFNULL(b.brand_name, '') LIKE ?
    )`);
    values.push(query, query, query, query, query);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return workflowAll<BriefingRecord & { attachments_count: number }>(
    `
      SELECT b.*,
        (SELECT COUNT(*) FROM briefing_attachments a
         WHERE a.briefing_id = b.id AND a.status = 'READY' AND a.expires_at > ?) AS attachments_count
      FROM briefing_requests b
      ${where}
      ORDER BY b.created_at DESC
      LIMIT ${MAX_BRIEFINGS}
    `,
    [currentTime, ...values],
  );
}

export async function getBriefingById(id: string) {
  return workflowFirst<BriefingRecord>(
    "SELECT * FROM briefing_requests WHERE id = ? LIMIT 1",
    [id],
  );
}

export async function getBriefingDetailsById(id: string) {
  const briefing = await getBriefingById(id);
  if (!briefing) return null;
  const [attachments, commercialProgress] = await Promise.all([
    listBriefingAttachments(id),
    workflowFirst<BriefingCommercialProgress>(
      `SELECT p.id AS proposal_id, p.proposal_number, p.status AS proposal_status,
              pr.id AS project_id, pr.status AS project_status,
              (SELECT m.status FROM proposal_payment_milestones m
               WHERE m.proposal_id = p.id
               ORDER BY (m.milestone_type = 'DEPOSIT') DESC, m.position LIMIT 1) AS deposit_status
       FROM proposals p LEFT JOIN projects pr ON pr.proposal_id = p.id
       WHERE p.briefing_id = ? ORDER BY p.created_at DESC LIMIT 1`,
      [id],
    ),
  ]);
  return { briefing, attachments, commercialProgress };
}

export async function getBriefingByToken(token: string) {
  if (!token || token.length < 32) return null;
  const tokenHash = await hashOpaqueToken(token);
  return workflowFirst<BriefingRecord>(
    "SELECT * FROM briefing_requests WHERE access_token_hash = ? OR share_token_hash = ? LIMIT 1",
    [tokenHash, tokenHash],
  );
}

export async function getPublicBriefing(token: string) {
  const briefing = await getBriefingByToken(token);
  if (!briefing) return null;
  return {
    briefing: toPublicBriefing(briefing),
    attachments: (await listBriefingAttachments(briefing.id)).map(
      toPublicAttachment,
    ),
  };
}

export async function saveBriefingDraft(
  briefing: BriefingRecord,
  input: BriefingDraftInput,
  actor: "CLIENT" | "ADMIN" = "CLIENT",
) {
  const now = workflowNow();
  const isAdmin = actor === "ADMIN";
  assertBriefingEditable(briefing, isAdmin ? null : now);
  const clientFields = {
    responsible_name: clean(input.responsibleName),
    email: cleanEmail(input.email),
    whatsapp: digits(input.whatsapp),
    project_name: clean(input.projectName),
    scope_description: clean(input.scopeDescription),
    privacy_consent: isAdmin ? briefing.privacy_consent : input.privacyConsent ? 1 : 0,
  };
  if (!isAdmin && (briefing.status === "SUBMITTED" || briefing.status === "IN_REVIEW")) {
    validateSubmission(clientFields);
  }
  const updated = await workflowFirst<BriefingRecord>(
    `
      UPDATE briefing_requests SET
        trade_name = ?, responsible_name = ?, email = ?, whatsapp = ?, site = ?, instagram = ?,
        project_name = ?, brand_name = ?, request_type = ?, content_types_json = ?,
        formats_json = ?, platforms_json = ?, quantity = ?, duration = ?,
        scope_description = ?, deadline_requested = ?, budget_range = ?,
        payment_preferences_json = ?, payment_conditions = ?, additional_notes = ?, privacy_consent = ?,
        last_saved_at = ?, updated_at = ?
      WHERE id = ? AND status = ? AND updated_at = ? AND (? = 1 OR link_expires_at > ?)
      RETURNING *
    `,
    [
      clean(input.tradeName),
      clientFields.responsible_name,
      clientFields.email,
      clientFields.whatsapp,
      clean(input.site),
      clean(input.instagram)?.replace(/^@/, "") ?? null,
      clientFields.project_name,
      clean(input.brandName),
      clean(input.requestType),
      jsonStringArray(input.contentTypes),
      jsonStringArray(input.formats),
      jsonStringArray(input.platforms),
      typeof input.quantity === "number" ? Math.max(1, Math.round(input.quantity)) : null,
      clean(input.duration),
      clientFields.scope_description,
      clean(input.deadlineRequested),
      clean(input.budgetRange),
      jsonStringArray(input.paymentPreferences),
      clean(input.paymentConditions),
      clean(input.additionalNotes),
      clientFields.privacy_consent,
      now,
      now,
      briefing.id,
      briefing.status,
      input.updatedAt ?? briefing.updated_at,
      isAdmin ? 1 : 0,
      now,
    ],
  );

  if (!updated) throw new Error("O briefing mudou desde que você o abriu. Recarregue a página antes de salvar novamente.");
  return updated;
}

export async function submitBriefing(briefing: BriefingRecord) {
  const now = workflowNow();
  assertBriefingEditable(briefing, now);
  if (briefing.status !== "DRAFT" && briefing.status !== "NEEDS_INFORMATION") {
    throw new Error("As alterações deste briefing são enviadas ao salvar.");
  }
  validateSubmission(briefing);

  const updated = await workflowFirst<BriefingRecord>(
    `UPDATE briefing_requests
     SET status = 'SUBMITTED', submitted_at = ?, updated_at = ?
     WHERE id = ? AND status = ? AND updated_at = ? AND link_expires_at > ?
     RETURNING *`,
    [now, now, briefing.id, briefing.status, briefing.updated_at, now],
  );
  if (!updated) throw new Error("O briefing mudou. Recarregue a página para continuar.");
  await recordAuditEvent({
    entityType: "BRIEFING",
    entityId: briefing.id,
    eventType: "BRIEFING_SUBMITTED",
    actorType: "CLIENT",
    actorId: updated.email,
  });
  return updated;
}

export async function listBriefingAttachments(briefingId: string) {
  return workflowAll<BriefingAttachmentRecord>(
    `SELECT * FROM briefing_attachments
     WHERE briefing_id = ? AND status = 'READY' AND expires_at > ?
     ORDER BY uploaded_at ASC`,
    [briefingId, workflowNow()],
  );
}

export async function addBriefingAttachment(input: {
  briefingId: string;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}) {
  const count = await workflowFirst<{ total: number }>(
    `SELECT COUNT(*) AS total FROM briefing_attachments
     WHERE briefing_id = ? AND status = 'READY' AND expires_at > ?`,
    [input.briefingId, workflowNow()],
  );
  if ((count?.total ?? 0) >= 10) {
    throw new Error("O limite de 10 imagens por briefing foi atingido.");
  }

  const id = crypto.randomUUID();
  const now = workflowNow();
  await workflowRun(
    `
      INSERT INTO briefing_attachments (
        id, briefing_id, storage_key, original_filename, mime_type,
        size_bytes, sha256, status, uploaded_at, expires_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'READY', ?, ?, NULL)
    `,
    [
      id,
      input.briefingId,
      input.storageKey,
      input.originalFilename,
      input.mimeType,
      input.sizeBytes,
      input.sha256,
      now,
      addDaysIso(now, 7),
    ],
  );
  await recordAuditEvent({
    entityType: "BRIEFING",
    entityId: input.briefingId,
    eventType: "BRIEFING_ATTACHMENT_UPLOADED",
    actorType: "CLIENT",
    metadata: { attachmentId: id, sizeBytes: input.sizeBytes },
  });
  return workflowFirst<BriefingAttachmentRecord>(
    "SELECT * FROM briefing_attachments WHERE id = ?",
    [id],
  );
}

export async function getBriefingAttachment(id: string, briefingId: string) {
  return workflowFirst<BriefingAttachmentRecord>(
    `SELECT * FROM briefing_attachments
     WHERE id = ? AND briefing_id = ? AND status = 'READY' AND expires_at > ? LIMIT 1`,
    [id, briefingId, workflowNow()],
  );
}

export async function markBriefingAttachmentDeleted(id: string, briefingId: string) {
  const now = workflowNow();
  await workflowRun(
    `UPDATE briefing_attachments
     SET status = 'DELETED', deleted_at = ?
     WHERE id = ? AND briefing_id = ? AND status = 'READY'`,
    [now, id, briefingId],
  );
  await recordAuditEvent({
    entityType: "BRIEFING",
    entityId: briefingId,
    eventType: "BRIEFING_ATTACHMENT_DELETED",
    actorType: "CLIENT",
    metadata: { attachmentId: id },
  });
}

export function toPublicBriefing(briefing: BriefingRecord) {
  const safe = { ...briefing } as Partial<BriefingRecord>;
  delete safe.access_token_hash;
  delete safe.share_token_hash;
  delete safe.share_token_ciphertext;
  delete safe.tax_id;
  delete safe.billing_email;
  delete safe.address;
  delete safe.address_number;
  delete safe.address_complement;
  delete safe.province;
  delete safe.postal_code;
  delete safe.city;
  delete safe.state;
  return {
    ...safe,
    contentTypes: parseStringArray(briefing.content_types_json),
    formats: parseStringArray(briefing.formats_json),
    platforms: parseStringArray(briefing.platforms_json),
    paymentPreferences: parseStringArray(briefing.payment_preferences_json),
  };
}

export function toPublicAttachment(attachment: BriefingAttachmentRecord) {
  const safe = { ...attachment } as Partial<BriefingAttachmentRecord>;
  delete safe.storage_key;
  delete safe.sha256;
  return safe;
}

function assertBriefingEditable(briefing: BriefingRecord, now: string | null) {
  if (now && briefing.link_expires_at <= now) throw new Error("Este link de briefing expirou.");
  if (!canEditBriefing(briefing.status)) throw new Error("Este briefing está disponível somente para consulta.");
}

function validateSubmission(briefing: Pick<BriefingRecord,
  "responsible_name" | "email" | "whatsapp" | "project_name" | "scope_description" | "privacy_consent"
>) {
  if (!briefing.responsible_name || !briefing.email || !briefing.whatsapp) {
    throw new Error("Preencha nome, e-mail e WhatsApp.");
  }
  if (!briefing.project_name || !briefing.scope_description) {
    throw new Error("Preencha o nome do projeto e descreva a necessidade.");
  }
  if (!briefing.privacy_consent) {
    throw new Error("É necessário aceitar o tratamento dos dados do briefing.");
  }
}

function clean(value?: string) {
  const normalized = value?.trim();
  return normalized ? normalized.slice(0, 5000) : null;
}

function cleanEmail(value?: string) {
  const normalized = clean(value)?.toLowerCase() ?? null;
  return normalized?.slice(0, 254) ?? null;
}

function digits(value?: string) {
  return value?.replace(/\D/g, "") || null;
}

function jsonStringArray(values?: string[]) {
  return JSON.stringify(
    Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean))).slice(0, 30),
  );
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function buildReferenceNumber(prefix: string) {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}
