import type { PaymentMilestoneInput } from "@/lib/proposals/types";

export const MAX_PAYMENT_STAGES = 24;
const TOTAL_BASIS_POINTS = 10_000;

export const defaultPaymentPlan: PaymentMilestoneInput[] = [
  { type: "DEPOSIT", label: "Entrada", percentageBasisPoints: 5000, amountCents: 0, dueTrigger: "Após o aceite da proposta" },
  { type: "BALANCE", label: "Saldo final", percentageBasisPoints: 5000, amountCents: 0, dueTrigger: "Após a aprovação, antes da entrega final" },
];

export function paymentStageAmounts(totalCents: number, basisPoints: number[]) {
  // Round cumulative amounts so the rows sum to the total, with no negative rounding residue.
  let cumulative = 0;
  let allocated = 0;
  return basisPoints.map((points) => {
    cumulative += points;
    const target = Math.floor(totalCents * cumulative / TOTAL_BASIS_POINTS);
    const amount = target - allocated;
    allocated = target;
    return amount;
  });
}

export function normalizePaymentPlan(input: PaymentMilestoneInput[], totalCents: number) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0 || totalCents > Number.MAX_SAFE_INTEGER / TOTAL_BASIS_POINTS) {
    throw new Error("Informe um valor total válido para a proposta.");
  }
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_PAYMENT_STAGES) {
    throw new Error(`Informe de 1 a ${MAX_PAYMENT_STAGES} etapas de pagamento.`);
  }
  const points = input.map((stage) => stage?.percentageBasisPoints ?? 0);
  if (points.some((value) => !Number.isInteger(value) || value <= 0)
    || points.reduce((sum, value) => sum + value, 0) !== TOTAL_BASIS_POINTS) {
    throw new Error("Cada etapa deve ter um percentual positivo e a soma deve ser 100%.");
  }
  const amounts = paymentStageAmounts(totalCents, points);
  let previousDate: string | null = null;
  return input.map((stage, index): PaymentMilestoneInput => {
    const label = stage.label?.trim();
    if (!label || label.length > 120) throw new Error("Informe um nome de até 120 caracteres para cada etapa.");
    const dueDate = stage.dueDate || null;
    if (dueDate && !isPaymentDate(dueDate)) throw new Error("Informe uma data de vencimento válida.");
    if (dueDate && previousDate && dueDate < previousDate) {
      throw new Error("Organize os vencimentos na ordem das etapas do pagamento.");
    }
    if (dueDate) previousDate = dueDate;
    if (totalCents > 0 && amounts[index] <= 0) throw new Error("Cada etapa deve ter um valor de pelo menos R$ 0,01.");
    return {
      type: index === 0 ? (input.length === 1 ? "FULL" : "DEPOSIT") : index === input.length - 1 ? "BALANCE" : "PROGRESS",
      label,
      percentageBasisPoints: points[index],
      amountCents: amounts[index],
      dueDate,
      dueTrigger: stage.dueTrigger?.trim().slice(0, 250) || undefined,
    };
  });
}

export function isPaymentDate(value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function paymentDateLabel(value?: string | null) {
  return value ? value.split("-").reverse().join("/") : "";
}

export function paymentToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
