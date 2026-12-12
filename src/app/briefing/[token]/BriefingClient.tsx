"use client";

import { useCallback, useEffect, useState } from "react";
import { canEditBriefing, type BriefingStatus } from "@/lib/briefings/types";

type BriefingForm = {
  legalName: string;
  tradeName: string;
  responsibleName: string;
  responsibleRole: string;
  email: string;
  whatsapp: string;
  site: string;
  instagram: string;
  projectName: string;
  brandName: string;
  requestType: string;
  contentTypes: string[];
  formats: string[];
  platforms: string[];
  quantity: number;
  duration: string;
  scopeDescription: string;
  deadlineRequested: string;
  budgetRange: string;
  paymentPreferences: string[];
  paymentConditions: string;
  additionalNotes: string;
  privacyConsent: boolean;
};

type Attachment = {
  id: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  expires_at: string;
};

type PublicBriefing = {
  reference_number: string;
  status: BriefingStatus;
  updated_at: string;
  legal_name: string | null;
  trade_name: string | null;
  responsible_name: string | null;
  responsible_role: string | null;
  email: string | null;
  whatsapp: string | null;
  site: string | null;
  instagram: string | null;
  project_name: string | null;
  brand_name: string | null;
  request_type: string | null;
  quantity: number | null;
  duration: string | null;
  scope_description: string | null;
  deadline_requested: string | null;
  budget_range: string | null;
  additional_notes: string | null;
  privacy_consent: number;
  contentTypes: string[];
  formats: string[];
  platforms: string[];
  paymentPreferences: string[];
  payment_conditions: string | null;
};

const emptyForm: BriefingForm = {
  legalName: "",
  tradeName: "",
  responsibleName: "",
  responsibleRole: "",
  email: "",
  whatsapp: "",
  site: "",
  instagram: "",
  projectName: "",
  brandName: "",
  requestType: "",
  contentTypes: [],
  formats: [],
  platforms: [],
  quantity: 1,
  duration: "",
  scopeDescription: "",
  deadlineRequested: "",
  budgetRange: "",
  paymentPreferences: [],
  paymentConditions: "",
  additionalNotes: "",
  privacyConsent: false,
};

const options = {
  contentTypes: ["Reel", "Story", "UGC", "Anúncio", "Carrossel", "Imagem", "Vídeo YouTube", "Institucional", "Outro"],
  formats: ["9:16", "16:9", "1:1", "4:5", "Ainda não sei"],
  platforms: ["Instagram", "Facebook", "TikTok", "YouTube", "LinkedIn", "Site", "Mídia paga", "Outro"],
  paymentPreferences: ["PIX", "Cartão de crédito", "Boleto", "Transferência bancária", "A definir"],
};

type BriefingClientProps = { token: string } | {
  adminBriefingId: string;
  proposalSubmitId: string;
  proposalSubmitLabel: string;
  onSaved: (briefing: PublicBriefing, continueToProposal: boolean) => void;
};

export function BriefingClient(props: BriefingClientProps) {
  const isAdmin = "adminBriefingId" in props;
  const [form, setForm] = useState<BriefingForm>(emptyForm);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [reference, setReference] = useState("");
  const [status, setStatus] = useState<BriefingStatus>("DRAFT");
  const [updatedAt, setUpdatedAt] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const locked = !canEditBriefing(status);
  const alreadySubmitted = status === "SUBMITTED" || status === "IN_REVIEW";
  const endpoint = isAdmin ? `/api/admin/briefings/${props.adminBriefingId}` : `/api/briefings/${props.token}`;

  const load = useCallback(async () => {
    setIsLoading(true);
    setReference("");
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Não foi possível abrir o briefing.");
      const briefing = data.briefing as PublicBriefing;
      setReference(briefing.reference_number);
      setStatus(briefing.status);
      setUpdatedAt(briefing.updated_at);
      setAttachments(data.attachments ?? []);
      setForm(mapBriefingToForm(briefing));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao abrir briefing.");
    } finally {
      setIsLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  function update<K extends keyof BriefingForm>(key: K, value: BriefingForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggle(key: "contentTypes" | "formats" | "platforms" | "paymentPreferences", value: string) {
    setForm((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((item) => item !== value)
        : [...current[key], value],
    }));
  }

  async function saveDraft(showSuccess = true, continueToProposal = false) {
    setIsSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, updatedAt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Falha ao salvar.");
      const saved = data.briefing as PublicBriefing;
      setUpdatedAt(saved.updated_at);
      setForm(mapBriefingToForm(saved));
      if (isAdmin) props.onSaved(saved, continueToProposal);
      if (showSuccess) setMessage(alreadySubmitted
        ? "Alterações salvas. A FIRMANT já pode ver a versão atualizada."
        : "Rascunho salvo com segurança.");
      if (showSuccess) window.scrollTo({ top: 0, behavior: "smooth" });
      return saved;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao salvar.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  async function submitBriefing() {
    if (!window.confirm("Confirma o envio deste briefing para análise da FIRMANT?")) return;
    const saved = await saveDraft(false);
    if (!saved) return;
    setIsSaving(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit", updatedAt: saved.updated_at }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Falha ao enviar briefing.");
      setStatus(data.briefing.status);
      setUpdatedAt(data.briefing.updated_at);
      setMessage("Briefing enviado. A FIRMANT já pode analisá-lo.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao enviar briefing.");
    } finally {
      setIsSaving(false);
    }
  }

  async function uploadImages(files: FileList | null) {
    if (!files?.length) return;
    setIsUploading(true);
    setError("");
    setMessage("");
    try {
      for (const file of Array.from(files)) {
        const body = new FormData();
        body.set("file", file);
        const response = await fetch(`${endpoint}/attachments`, { method: "POST", body });
        const data = await response.json();
        if (!response.ok) throw new Error(`${file.name}: ${data.error ?? "Falha no upload."}`);
        setAttachments((current) => [...current, data.attachment as Attachment]);
      }
      setMessage("Imagem(ns) anexada(s). Os arquivos expiram automaticamente em sete dias.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha no upload.");
    } finally {
      setIsUploading(false);
    }
  }

  async function deleteAttachment(id: string) {
    if (!window.confirm("Excluir esta imagem agora?")) return;
    const response = await fetch(`${endpoint}/attachments/${id}`, { method: "DELETE" });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? "Falha ao excluir imagem.");
      return;
    }
    setAttachments((current) => current.filter((item) => item.id !== id));
    setMessage("Imagem excluída.");
  }

  const content = isLoading ? <p role="status">Carregando briefing...</p> : (
    <>
        {isAdmin ? <h2>Editar briefing {reference}</h2> : <header className="workflow-public-header">
          <span>Solicitação exclusiva · {reference}</span>
          <h1>{alreadySubmitted || locked ? "Briefing do projeto" : "Conte-nos o que sua marca precisa."}</h1>
          <p>Este briefing reúne as informações necessárias para a FIRMANT analisar o projeto e preparar uma proposta comercial precisa.</p>
        </header>}

        {error && <div role="alert" className="workflow-alert workflow-alert-error">{error}</div>}
        {message && <div role="status" className="workflow-alert workflow-alert-success">{message}</div>}

        {reference && (
          <form className="workflow-form" onSubmit={(event) => {
            event.preventDefault();
            if (locked || isSaving || isUploading) return;
            if (isAdmin) {
              const submitter = (event.nativeEvent as SubmitEvent).submitter;
              void saveDraft(true, submitter?.id === props.proposalSubmitId);
            } else if (alreadySubmitted) void saveDraft();
            else void submitBriefing();
          }}>
            {!isAdmin && (alreadySubmitted || locked) && (
              <div className="workflow-success-panel">
                <strong>{locked ? "Briefing para consulta" : "Briefing enviado para análise"}</strong>
                <p>{locked ? "Confira abaixo os dados registrados." : "Confira os dados abaixo. Você pode editar e salvar as alterações pelo mesmo link."}</p>
              </div>
            )}
            <fieldset className="workflow-form workflow-briefing-fields" disabled={locked || isSaving}>
            <FormSection title="1. Cliente e contato" description={isAdmin ? "Preencha os dados de contato da solicitação." : "Para preparar a proposta, precisamos apenas do seu nome, e-mail e WhatsApp. Documentos e endereço serão solicitados na etapa de contratação, após a aprovação."}>
              <div className="workflow-field-grid">
                <TextField required={!isAdmin} label="Nome" value={form.responsibleName} onChange={(value) => update("responsibleName", value)} />
                <TextField required={!isAdmin} type="email" label="E-mail" value={form.email} onChange={(value) => update("email", value)} />
                <TextField required={!isAdmin} type="tel" label="WhatsApp com código do país" placeholder="Ex.: +44 7700 900123 ou +55 11 99999-9999" value={form.whatsapp} onChange={(value) => update("whatsapp", value)} />
                <TextField label="Empresa / marca (opcional)" value={form.tradeName} onChange={(value) => update("tradeName", value)} />
                <TextField label="Instagram (opcional)" value={form.instagram} onChange={(value) => update("instagram", value)} />
                <TextField label="Site (opcional)" value={form.site} onChange={(value) => update("site", value)} />
                {form.legalName && form.legalName !== form.responsibleName && (
                  <label className="workflow-field"><span>Razão social / nome cadastrado</span><input readOnly value={form.legalName} /></label>
                )}
                {form.responsibleRole && (
                  <label className="workflow-field"><span>Cargo cadastrado</span><input readOnly value={form.responsibleRole} /></label>
                )}
              </div>
            </FormSection>

            <FormSection title="2. Projeto" description="Explique a necessidade com o máximo de contexto possível.">
              <div className="workflow-field-grid">
                <TextField required={!isAdmin} label="Nome do projeto" value={form.projectName} onChange={(value) => update("projectName", value)} />
                <TextField label="Marca envolvida" value={form.brandName} onChange={(value) => update("brandName", value)} />
                <TextField label="Tipo principal da solicitação" value={form.requestType} onChange={(value) => update("requestType", value)} />
                <TextField type="number" min={1} label="Quantidade estimada de peças" value={String(form.quantity)} onChange={(value) => update("quantity", Math.max(1, Number(value) || 1))} />
                <TextField label="Duração prevista" placeholder="Ex.: 30 segundos" value={form.duration} onChange={(value) => update("duration", value)} />
                <TextField type="date" label="Prazo desejado" value={form.deadlineRequested} onChange={(value) => update("deadlineRequested", value)} />
              </div>
              <TextAreaField required={!isAdmin} label="Descrição da necessidade e objetivo" value={form.scopeDescription} onChange={(value) => update("scopeDescription", value)} />
              <OptionGroup title="Tipos de conteúdo" values={options.contentTypes} selected={form.contentTypes} onToggle={(value) => toggle("contentTypes", value)} />
              <OptionGroup title="Formatos" values={options.formats} selected={form.formats} onToggle={(value) => toggle("formats", value)} />
              <OptionGroup title="Plataformas" values={options.platforms} selected={form.platforms} onToggle={(value) => toggle("platforms", value)} />
            </FormSection>

            <FormSection title="3. Investimento e condições de pagamento" description="O orçamento e as condições informados aqui orientam a preparação da proposta comercial.">
              <TextField label="Faixa de orçamento disponível" placeholder="Ex.: até £1.500, R$ 1.500 ou a definir" value={form.budgetRange} onChange={(value) => update("budgetRange", value)} />
              <OptionGroup title="Preferências de pagamento" values={options.paymentPreferences} selected={form.paymentPreferences} onToggle={(value) => toggle("paymentPreferences", value)} />
              <TextAreaField label="Condições de pagamento (opcional)" placeholder="Ex.: entrada, parcelas, vencimentos e moeda" value={form.paymentConditions} onChange={(value) => update("paymentConditions", value)} />
              <TextAreaField label="Observações adicionais" value={form.additionalNotes} onChange={(value) => update("additionalNotes", value)} />
            </FormSection>

            {!isAdmin && <FormSection title="4. Referências visuais" description="Até 10 imagens JPG ou PNG, com no máximo 10 MB cada. Exclusão automática em sete dias.">
              {!locked && <label className="workflow-upload">
                <input type="file" accept="image/jpeg,image/png" multiple disabled={isUploading || attachments.length >= 10} onChange={(event) => { void uploadImages(event.target.files); event.currentTarget.value = ""; }} />
                <strong>{isUploading ? "Enviando imagens..." : "Selecionar imagens"}</strong>
                <small>{attachments.length}/10 arquivos enviados</small>
              </label>}
              <div className="workflow-attachment-grid">
                {attachments.map((attachment) => (
                  <article key={attachment.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${endpoint}/attachments/${attachment.id}`} alt={attachment.original_filename} />
                    <div><strong>{attachment.original_filename}</strong><span>{formatBytes(attachment.size_bytes)}</span></div>
                    {!locked && <button type="button" disabled={isUploading} onClick={() => void deleteAttachment(attachment.id)}>Excluir</button>}
                  </article>
                ))}
              </div>
            </FormSection>}

            {!isAdmin && <label className="workflow-consent">
              <input type="checkbox" required checked={form.privacyConsent} onChange={(event) => update("privacyConsent", event.target.checked)} />
              <span>Autorizo o tratamento destes dados e arquivos pela FIRMANT exclusivamente para análise, elaboração da proposta e comunicação sobre este projeto.</span>
            </label>}

            {!locked && <div className="workflow-form-actions">
              {!isAdmin && !alreadySubmitted && <button type="button" disabled={isSaving || isUploading} onClick={() => void saveDraft()}>Salvar rascunho</button>}
              <button className="workflow-primary-action" type="submit" disabled={isSaving || isUploading}>
                {isSaving ? "Salvando..." : isAdmin || alreadySubmitted ? "Salvar alterações" : "Enviar briefing para análise"}
              </button>
              {isAdmin && <button type="submit" id={props.proposalSubmitId} disabled={isSaving}>{props.proposalSubmitLabel}</button>}
            </div>}
            </fieldset>
          </form>
        )}
    </>
  );
  return isAdmin
    ? <section className="workflow-form">{content}</section>
    : <section className="workflow-public-page"><div className="workflow-public-shell">{content}</div></section>;
}

function FormSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <section className="workflow-form-section"><header><h2>{title}</h2><p>{description}</p></header>{children}</section>;
}

function TextField({ label, value, onChange, type = "text", required, placeholder, maxLength, min }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; placeholder?: string; maxLength?: number; min?: number }) {
  return <label className="workflow-field"><span>{label}{required ? " *" : ""}</span><input type={type} value={value} required={required} placeholder={placeholder} maxLength={maxLength} min={min} onChange={(event) => onChange(event.target.value)} /></label>;
}

function TextAreaField({ label, value, onChange, required, placeholder }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; placeholder?: string }) {
  return <label className="workflow-field workflow-field-wide"><span>{label}{required ? " *" : ""}</span><textarea value={value} required={required} maxLength={5000} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}

function OptionGroup({ title, values, selected, onToggle }: { title: string; values: string[]; selected: string[]; onToggle: (value: string) => void }) {
  return <fieldset className="workflow-options"><legend>{title}</legend><div>{Array.from(new Set([...values, ...selected])).map((value) => <label key={value}><input type="checkbox" checked={selected.includes(value)} onChange={() => onToggle(value)} /><span>{value}</span></label>)}</div></fieldset>;
}

function mapBriefingToForm(briefing: PublicBriefing): BriefingForm {
  return {
    legalName: briefing.legal_name ?? "",
    tradeName: briefing.trade_name ?? "",
    responsibleName: briefing.responsible_name ?? "",
    responsibleRole: briefing.responsible_role ?? "",
    email: briefing.email ?? "",
    whatsapp: briefing.whatsapp ?? "",
    site: briefing.site ?? "",
    instagram: briefing.instagram ?? "",
    projectName: briefing.project_name ?? "",
    brandName: briefing.brand_name ?? "",
    requestType: briefing.request_type ?? "",
    contentTypes: briefing.contentTypes,
    formats: briefing.formats,
    platforms: briefing.platforms,
    quantity: briefing.quantity ?? 1,
    duration: briefing.duration ?? "",
    scopeDescription: briefing.scope_description ?? "",
    deadlineRequested: briefing.deadline_requested ?? "",
    budgetRange: briefing.budget_range ?? "",
    paymentPreferences: briefing.paymentPreferences,
    paymentConditions: briefing.payment_conditions ?? "",
    additionalNotes: briefing.additional_notes ?? "",
    privacyConsent: Boolean(briefing.privacy_consent),
  };
}

function formatBytes(value: number) {
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
