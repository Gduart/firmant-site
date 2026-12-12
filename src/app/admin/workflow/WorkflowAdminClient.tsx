"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { canEditBriefing, type BriefingCommercialProgress, type BriefingStatus } from "@/lib/briefings/types";
import { BriefingClient } from "@/app/briefing/[token]/BriefingClient";

type AdminMode = "briefings" | "briefing";

type BriefingRow = {
  id: string;
  reference_number: string;
  status: BriefingStatus;
  responsible_name: string | null;
  email: string | null;
  whatsapp: string | null;
  project_name: string | null;
  brand_name: string | null;
  scope_description: string | null;
  submitted_at: string | null;
  created_at: string;
  attachments_count?: number;
  [key: string]: unknown;
};

type Attachment = {
  id: string;
  original_filename: string;
  size_bytes: number;
  expires_at: string;
};

const statusOptions = ["DRAFT", "SUBMITTED", "IN_REVIEW", "NEEDS_INFORMATION", "CONVERTED", "REJECTED", "ARCHIVED"];

export function WorkflowAdminClient({ mode, id }: { mode: AdminMode; id?: string }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [briefings, setBriefings] = useState<BriefingRow[]>([]);
  const [briefing, setBriefing] = useState<BriefingRow | null>(null);
  const [commercialProgress, setCommercialProgress] = useState<BriefingCommercialProgress | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [selectedBriefingId, setSelectedBriefingId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [leadName, setLeadName] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [createdLink, setCreatedLink] = useState<{ id: string; url: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [openingProposal, setOpeningProposal] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const endpoint = useMemo(() => {
    if (mode === "briefing") return `/api/admin/briefings/${id}`;
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    return `/api/admin/briefings${params.size ? `?${params}` : ""}`;
  }, [id, mode, q, status]);

  const activeBriefingId = mode === "briefing" ? id : selectedBriefingId ?? undefined;
  const proposalSubmitId = "save-briefing-and-open-proposal";

  const loadData = useCallback(async (silentUnauthorized = false) => {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store", credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok) {
        if (silentUnauthorized && response.status === 401) return;
        throw new Error(data.error ?? "Falha ao carregar dados.");
      }
      if (mode === "briefing") {
        setBriefing(data.briefing ?? null);
        setAttachments(data.attachments ?? []);
        setCommercialProgress(data.commercialProgress ?? null);
      } else {
        setBriefings(data.briefings ?? []);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao carregar dados.");
    } finally {
      setIsLoading(false);
    }
  }, [endpoint, mode]);

  useEffect(() => {
    const savedUser = window.localStorage.getItem("firmant-admin-user");
    if (savedUser) setUser(savedUser);
  }, []);

  useEffect(() => {
    if (!sessionChecked) {
      setSessionChecked(true);
      void loadData(true);
    }
  }, [loadData, sessionChecked]);

  async function login() {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ user, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Falha ao iniciar sessão.");
      window.localStorage.setItem("firmant-admin-user", user);
      setPassword("");
      setMessage("Sessão administrativa iniciada.");
      await loadData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao iniciar sessão.");
    } finally {
      setIsLoading(false);
    }
  }

  async function createLink() {
    setIsLoading(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/briefings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ responsibleName: leadName, email: leadEmail }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Falha ao criar link.");
      const created = data.briefing as BriefingRow;
      setCreatedLink({ id: created.id, url: data.publicUrl });
      setLeadName("");
      setLeadEmail("");
      setBriefing(created);
      setCommercialProgress(null);
      setAttachments([]);
      setSelectedBriefingId(created.id);
      setEditing(true);
      setMessage("Solicitação criada. Você já pode preencher o briefing.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao criar link.");
    } finally {
      setIsLoading(false);
    }
  }

  async function openBriefing(briefingId: string) {
    setIsLoading(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/briefings/${briefingId}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Falha ao carregar a solicitação.");
      setBriefing(data.briefing ?? null);
      setAttachments(data.attachments ?? []);
      setCommercialProgress(data.commercialProgress ?? null);
      setSelectedBriefingId(briefingId);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao carregar a solicitação.");
    } finally {
      setIsLoading(false);
    }
  }

  function closeBriefing() {
    setEditing(false);
    setCreatedLink(null);
    setSelectedBriefingId(null);
    setBriefing(null);
    setCommercialProgress(null);
    setAttachments([]);
    void loadData();
  }

  async function openOrCreateProposal(briefingId: string) {
    if (openingProposal) return;
    setOpeningProposal(true);
    setError("");
    try {
      let proposalId = commercialProgress?.proposal_id;
      if (!proposalId) {
        const response = await fetch("/api/admin/proposals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ briefingId }),
        });
        const data = await response.json();
        if (!response.ok || !data.proposal?.id) {
          throw new Error(data.error ?? "Não foi possível criar a proposta.");
        }
        proposalId = data.proposal.id as string;
      }
      window.location.assign(`/admin/propostas?proposalId=${encodeURIComponent(proposalId)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir a proposta.");
      setOpeningProposal(false);
    }
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copiado para a área de transferência.");
    } catch {
      setError("Selecione o endereço no campo para copiar o link.");
    }
  }

  async function deleteAttachment(attachmentId: string) {
    if (!activeBriefingId || !window.confirm("Excluir este anexo antes do prazo automático?")) return;
    const response = await fetch(`/api/admin/briefings/${activeBriefingId}/attachments/${attachmentId}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? "Falha ao excluir anexo.");
      return;
    }
    setAttachments((current) => current.filter((item) => item.id !== attachmentId));
    setMessage("Anexo excluído.");
  }

  return (
    <section className="commercial-admin-page">
      <div className="commercial-admin-shell">
        <header className="commercial-admin-header">
          <div>
            <span>Admin FIRMANT</span>
            <h1>{mode === "briefing" ? "Detalhes da solicitação" : "Aprovação Geral"}</h1>
            <p>Briefings recebidos, propostas, produção e aprovações dentro do fluxo comercial da FIRMANT.</p>
          </div>
          <form className="commercial-admin-login" onSubmit={(event) => { event.preventDefault(); void login(); }}>
            <label>Usuário<input value={user} onChange={(event) => setUser(event.target.value)} /></label>
            <label>Senha<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button type="submit" disabled={isLoading}>{isLoading ? "Carregando..." : "Entrar"}</button>
          </form>
        </header>

        <nav className="commercial-admin-nav">
          <Link href="/admin/aprovacao-geral">Aprovação Geral</Link>
          <Link href="/admin/propostas">Propostas</Link>
          <Link href="/admin/conteudos">Conteúdos</Link>
          <Link href="/admin/clientes">Clientes</Link>
          <Link href="/admin/pedidos">Pedidos</Link>
          <Link href="/admin/contratos">Contratos</Link>
          <Link href="/admin/newsletter">Newsletter</Link>
          <Link href="/admin/blog">Blog</Link>
        </nav>

        {error && <div className="commercial-admin-alert commercial-admin-alert-error">{error}</div>}
        {message && <div className="commercial-admin-alert commercial-admin-alert-success">{message}</div>}

        {mode === "briefing" || selectedBriefingId ? (
          <>
            <div className="commercial-admin-actions commercial-admin-actions-block">
              {mode === "briefings" && <button type="button" disabled={openingProposal} onClick={closeBriefing}>Voltar para solicitações</button>}
              {briefing && canEditBriefing(briefing.status) && (
                <button type="button" disabled={openingProposal} onClick={() => setEditing(!editing)}>{editing ? "Voltar aos dados do briefing" : "Editar briefing"}</button>
              )}
            </div>
            {briefing && (
              <BriefingCommercialSteps
                briefingStatus={briefing.status}
                progress={commercialProgress}
                editing={editing}
                openingProposal={openingProposal}
                onOpenProposal={() => {
                  if (editing) document.getElementById(proposalSubmitId)?.click();
                  else void openOrCreateProposal(briefing.id);
                }}
              />
            )}
            {editing && briefing ? (
              <BriefingClient
                adminBriefingId={briefing.id}
                proposalSubmitId={proposalSubmitId}
                proposalSubmitLabel={commercialProgress ? "Salvar e abrir proposta" : "Salvar e criar proposta"}
                onSaved={(updated, continueToProposal) => {
                  setBriefing((current) => current ? { ...current, ...updated } : current);
                  setEditing(false);
                  setMessage("Briefing atualizado. As alterações já aparecem no link da cliente.");
                  if (continueToProposal) void openOrCreateProposal(briefing.id);
                }}
              />
            ) : (
              <BriefingDetails key={briefing?.id} briefing={briefing} attachments={attachments} deleteAttachment={deleteAttachment} copyUrl={copyUrl} initialUrl={createdLink && createdLink.id === briefing?.id ? createdLink.url : ""} />
            )}
          </>
        ) : (
          <>
            <section className="commercial-admin-card workflow-admin-create">
              <div><h2>Novo briefing</h2><p>Crie a solicitação para preencher os dados e compartilhar o link.</p></div>
              <input placeholder="Nome do contato (opcional)" value={leadName} onChange={(event) => setLeadName(event.target.value)} />
              <input type="email" placeholder="E-mail (opcional)" value={leadEmail} onChange={(event) => setLeadEmail(event.target.value)} />
              <button type="button" disabled={isLoading} onClick={() => void createLink()}>Criar briefing</button>
            </section>

            <div className="commercial-admin-filters workflow-admin-filters">
              <input placeholder="Buscar solicitação, cliente, marca ou projeto" value={q} onChange={(event) => setQ(event.target.value)} />
              <select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos os status</option>{statusOptions.map((item) => <option key={item}>{item}</option>)}</select>
              <button type="button" onClick={() => void loadData()}>Filtrar</button>
            </div>
            <BriefingTable rows={briefings} onOpen={openBriefing} isLoading={isLoading} />
          </>
        )}
      </div>
    </section>
  );
}

function BriefingTable({ rows, onOpen, isLoading }: { rows: BriefingRow[]; onOpen: (id: string) => Promise<void>; isLoading: boolean }) {
  return (
    <section className="commercial-admin-card">
      <h2>Solicitações</h2>
      <div className="commercial-admin-table-wrap"><table><thead><tr><th>Referência</th><th>Cliente</th><th>Projeto</th><th>Status</th><th>Anexos</th><th>Recebido</th><th>Ação</th></tr></thead><tbody>
        {rows.map((row) => <tr key={row.id}><td>{row.reference_number}</td><td><strong>{row.responsible_name || "Não preenchido"}</strong><br />{row.email}</td><td>{row.project_name || "Aguardando preenchimento"}<br /><small>{row.brand_name}</small></td><td><StatusBadge status={row.status} /></td><td>{row.attachments_count ?? 0}</td><td>{formatDate(row.submitted_at ?? row.created_at)}</td><td><div className="commercial-admin-actions"><button type="button" disabled={isLoading} onClick={() => void onOpen(row.id)}>Abrir</button></div></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7}>Nenhuma solicitação encontrada.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function BriefingDetails({ briefing, attachments, deleteAttachment, copyUrl, initialUrl }: {
  briefing: BriefingRow | null;
  attachments: Attachment[];
  deleteAttachment: (id: string) => Promise<void>;
  copyUrl: (url: string) => Promise<void>;
  initialUrl: string;
}) {
  if (!briefing) return <section className="commercial-admin-card"><p>Entre no Admin para consultar esta solicitação.</p></section>;
  const entries = [
    ["Referência", briefing.reference_number], ["Status", briefing.status], ["Responsável", briefing.responsible_name], ["E-mail", briefing.email], ["WhatsApp", briefing.whatsapp],
    ["Razão social / nome", briefing.legal_name], ["Nome fantasia", briefing.trade_name], ["CPF/CNPJ", briefing.tax_id], ["Projeto", briefing.project_name], ["Marca", briefing.brand_name],
    ["Tipo", briefing.request_type], ["Quantidade", briefing.quantity], ["Duração", briefing.duration], ["Prazo desejado", briefing.deadline_requested],
    ["Tipos de conteúdo", joinJson(briefing.content_types_json)], ["Formatos", joinJson(briefing.formats_json)], ["Plataformas", joinJson(briefing.platforms_json)],
  ];
  return (
    <div className="commercial-admin-detail-grid">
      <BriefingShareLink briefing={briefing} copyUrl={copyUrl} initialUrl={initialUrl} />
      <section className="commercial-admin-card">
        <h2>Dados do briefing</h2>
        <dl className="commercial-admin-definition">
          {entries.map(([label, value]) => <div key={String(label)}><dt>{String(label)}</dt><dd>{value ? String(value) : "Não informado"}</dd></div>)}
        </dl>
      </section>
      <section className="commercial-admin-card">
        <h2>Necessidade</h2>
        <p className="workflow-briefing-text">{String(briefing.scope_description ?? "Não informada")}</p>
        <h2 className="workflow-subheading">Investimento e condições de pagamento</h2>
        <dl className="commercial-admin-definition">
          <div><dt>Orçamento</dt><dd>{String(briefing.budget_range ?? "Não informado")}</dd></div>
          <div><dt>Preferências</dt><dd>{joinJson(briefing.payment_preferences_json) || "Não informadas"}</dd></div>
          <div><dt>Condições</dt><dd className="workflow-briefing-text">{String(briefing.payment_conditions ?? "Não informadas neste campo")}</dd></div>
        </dl>
        <h2 className="workflow-subheading">Observações</h2>
        <p className="workflow-briefing-text">{String(briefing.additional_notes ?? "Sem observações adicionais.")}</p>
      </section>
      <section className="commercial-admin-card commercial-admin-wide">
        <h2>Anexos temporários</h2>
        <div className="workflow-admin-attachments">
          {attachments.map((attachment) => <article key={attachment.id}><a href={`/api/admin/briefings/${briefing.id}/attachments/${attachment.id}`} target="_blank" rel="noreferrer">{attachment.original_filename}</a><span>{formatBytes(attachment.size_bytes)} · expira {formatDate(attachment.expires_at)}</span><button type="button" onClick={() => void deleteAttachment(attachment.id)}>Excluir agora</button></article>)}
          {attachments.length === 0 && <p>Nenhum anexo disponível.</p>}
        </div>
      </section>
    </div>
  );
}

function BriefingCommercialSteps({ briefingStatus, progress, editing, openingProposal, onOpenProposal }: {
  briefingStatus: BriefingStatus;
  progress: BriefingCommercialProgress | null;
  editing: boolean;
  openingProposal: boolean;
  onOpenProposal: () => void;
}) {
  const accepted = progress?.proposal_status === "ACCEPTED";
  const depositPaid = accepted && progress?.deposit_status === "PAID";
  const materialsApproved = !!progress?.project_status
    && ["APPROVED", "AWAITING_BALANCE", "READY_FOR_DELIVERY", "COMPLETED"].includes(progress.project_status);
  const proposalLabel = progress ? "Abrir proposta" : "Criar proposta";
  const proposalState = progress?.proposal_status === "DRAFT" ? "Em rascunho"
    : progress?.proposal_status === "EXPIRED" ? "Expirada"
    : progress?.proposal_status === "REJECTED" ? "Recusada"
    : progress ? "Publicada" : "A definir valores";
  const materialsState = materialsApproved ? "Material aprovado" : progress?.project_status === "WAITING_CLIENT"
    ? "Aguardando aprovação do cliente" : progress?.project_status === "REVISION_REQUESTED"
      ? "Cliente solicitou ajustes" : "Enviar prévias e gerar link de revisão";

  return (
    <section className="commercial-admin-card briefing-commercial-steps">
      <h2>Etapas da solicitação</h2>
      <ol className="proposal-content-steps">
        <li className={briefingStatus === "CONVERTED" ? "is-complete" : ""}>
          <strong>1. Analisar briefing</strong>
          <span>{briefingStatus === "DRAFT" ? "Em preenchimento" : "Confira o escopo e as condições informadas"}</span>
        </li>
        <li className={progress ? "is-complete" : ""}>
          <strong>2. Proposta e valores</strong>
          <span>{progress ? `${progress.proposal_number} · ${proposalState}` : proposalState}</span>
        </li>
        <li className={depositPaid ? "is-complete" : ""}>
          <strong>3. Aceite e entrada</strong>
          <span>{depositPaid ? "Entrada de 50% confirmada" : accepted ? "Aguardando entrada de 50%" : "Aguardando o aceite da proposta"}</span>
        </li>
        <li className={materialsApproved ? "is-complete" : ""}>
          <strong>4. Material e aprovação</strong>
          <span>{depositPaid || materialsApproved ? materialsState : "Disponível após a confirmação da entrada"}</span>
        </li>
      </ol>
      <div className="commercial-admin-actions commercial-admin-actions-block">
        <button
          className="workflow-primary-action"
          type="button"
          disabled={openingProposal}
          onClick={onOpenProposal}
        >
          {openingProposal ? "Abrindo proposta..." : editing ? `Salvar e ${proposalLabel.toLowerCase()}` : proposalLabel}
        </button>
        {(depositPaid || materialsApproved) && progress?.project_id && (
          <Link href={`/admin/conteudos/${progress.project_id}`}>Abrir materiais e aprovação</Link>
        )}
      </div>
    </section>
  );
}

function BriefingShareLink({ briefing, copyUrl, initialUrl }: { briefing: BriefingRow; copyUrl: (url: string) => Promise<void>; initialUrl: string }) {
  const [url, setUrl] = useState(initialUrl);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function prepareLink() {
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/briefings/${briefing.id}`, { method: "POST", credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.publicUrl) throw new Error(data.error ?? "Falha ao preparar link.");
      setUrl(data.publicUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao preparar link.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="commercial-admin-card commercial-admin-wide">
      <h2>Link para a cliente</h2>
      <p>{canEditBriefing(briefing.status) ? "A cliente pode abrir o briefing completo, editar e salvar as alterações pelo link." : "O link dá acesso à consulta deste briefing."}</p>
      {error && <div role="alert" className="commercial-admin-alert commercial-admin-alert-error">{error}</div>}
      {url ? (
        <div className="workflow-generated-link">
          <input aria-label="Endereço do briefing" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
          <button type="button" onClick={() => void copyUrl(url)}>Copiar link</button>
        </div>
      ) : (
        <div className="commercial-admin-actions commercial-admin-actions-block">
          <button type="button" disabled={pending} onClick={() => void prepareLink()}>{pending ? "Preparando..." : "Gerar link para compartilhar"}</button>
        </div>
      )}
    </section>
  );
}

function StatusBadge({ status }: { status: string }) { return <span className={`workflow-status workflow-status-${status.toLowerCase()}`}>{status}</span>; }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function formatBytes(value: number) { return value < 1024 * 1024 ? `${Math.ceil(value / 1024)} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`; }
function joinJson(value: unknown) { try { const parsed = JSON.parse(String(value ?? "[]")); return Array.isArray(parsed) ? parsed.join(", ") : ""; } catch { return ""; } }
