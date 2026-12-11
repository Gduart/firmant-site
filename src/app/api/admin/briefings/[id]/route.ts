import { assertFirmantAdminRequest, getAdminActor } from "@/lib/admin/firmant-admin-auth";
import { getBriefingById, getBriefingDetailsById, shareBriefingLink } from "@/lib/briefings/repository";
import { getEnvValue } from "@/lib/cloudflare-runtime";
import { assertSameOrigin } from "@/lib/workflow/request-context";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const authError = await assertFirmantAdminRequest(request);
  if (authError) return authError;

  const { id } = await context.params;
  const result = await getBriefingDetailsById(id);
  if (!result) {
    return Response.json({ error: "Briefing não encontrado." }, { status: 404 });
  }
  return Response.json(result);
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
