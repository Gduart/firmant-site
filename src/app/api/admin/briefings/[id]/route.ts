import { assertFirmantAdminRequest, getAdminActor } from "@/lib/admin/firmant-admin-auth";
import { getBriefingById, getBriefingDetailsById, saveBriefingDraft, shareBriefingLink, toPublicBriefing } from "@/lib/briefings/repository";
import type { BriefingDraftInput } from "@/lib/briefings/types";
import { getEnvValue } from "@/lib/cloudflare-runtime";
import { recordAuditEvent } from "@/lib/workflow/audit";
import { assertSameOrigin, getRequestContext } from "@/lib/workflow/request-context";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const authError = await assertFirmantAdminRequest(request);
  if (authError) return authError;

  const { id } = await context.params;
  const result = await getBriefingDetailsById(id);
  if (!result) {
    return Response.json({ error: "Briefing não encontrado." }, { status: 404 });
  }
  const { briefing, attachments, commercialProgress } = result;
  return Response.json(
    { briefing: { ...toPublicBriefing(briefing), tax_id: briefing.tax_id }, attachments, commercialProgress },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(request: Request, context: RouteContext) {
  const authError = await assertFirmantAdminRequest(request);
  if (authError) return authError;
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  const briefing = await getBriefingById(id);
  if (!briefing) return Response.json({ error: "Briefing não encontrado." }, { status: 404 });

  try {
    const input = await request.json() as BriefingDraftInput;
    if (typeof input?.updatedAt !== "string" || input.updatedAt !== briefing.updated_at) {
      return Response.json({ error: "O briefing mudou. Reabra a edição para carregar os dados atuais." }, { status: 409 });
    }
    const updated = await saveBriefingDraft(briefing, input, "ADMIN");
    await recordAuditEvent({
      entityType: "BRIEFING",
      entityId: id,
      eventType: "BRIEFING_UPDATED_BY_ADMIN",
      actorType: "ADMIN",
      actorId: getAdminActor(request),
      ...getRequestContext(request),
    });
    return Response.json(
      { briefing: toPublicBriefing(updated) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao salvar o briefing." },
      { status: 400 },
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  const authError = await assertFirmantAdminRequest(request);
  if (authError) return authError;
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  const briefing = await getBriefingById(id);
  if (!briefing) return Response.json({ error: "Briefing não encontrado." }, { status: 404 });

  try {
    const token = await shareBriefingLink(briefing, getAdminActor(request));
    const baseUrl = await getEnvValue("APP_BASE_URL") ?? new URL(request.url).origin;
    return Response.json(
      { publicUrl: `${baseUrl.replace(/\/$/, "")}/briefing/${token}` },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao preparar o link." },
      { status: 400 },
    );
  }
}
