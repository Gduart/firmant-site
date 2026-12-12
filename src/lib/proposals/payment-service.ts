import { getEnvValue, getRequiredEnvValue } from "@/lib/cloudflare-runtime";
import { AsaasApiError } from "@/lib/payments/asaas/client";
import { buildAsaasCheckoutUrl, cancelAsaasCheckout, createAsaasCheckout } from "@/lib/payments/asaas/checkouts";
import { createAsaasPaymentLink } from "@/lib/payments/asaas/payment-links";
import { findOrCreateAsaasCustomer } from "@/lib/payments/asaas/customers";
import { createAsaasDirectPayment, deleteAsaasPayment } from "@/lib/payments/asaas/payments";
import type { AsaasBillingType, AsaasCheckoutRequest } from "@/lib/payments/asaas/types";
import { getOrderById, insertOrder, updateOrder } from "@/lib/payments/orders-repository";
import type { CheckoutPaymentMethod } from "@/lib/payments/types";
import {
  canReuseProposalCheckout,
  isPaidOrder,
  isProposalCheckoutExpired,
} from "@/lib/proposals/payment-status";
import {
  attachOrderToMilestone,
  claimProposalMilestoneCheckout,
  getProposalMilestone,
  releaseProposalMilestoneCheckout,
  replaceOrderOnMilestone,
} from "@/lib/proposals/repository";
import type { ProposalSnapshot } from "@/lib/proposals/types";
import { normalizeInstallmentCount, quoteProposalCardPayment } from "@/lib/proposals/card-installments";

type CheckoutInput = {
  milestoneId: string;
  paymentMethod: CheckoutPaymentMethod;
  snapshot: ProposalSnapshot;
  forceNew?: boolean;
  installmentCount?: number;
  customerCpfCnpj?: string;
};

export async function createProposalMilestoneCheckout(input: CheckoutInput) {
  const milestone = await getProposalMilestone(input.milestoneId);
  if (!milestone || milestone.proposal_id !== input.snapshot.proposal.id
    || !input.snapshot.milestones.some((stage) => stage.id === milestone.id && stage.amount_cents === milestone.amount_cents)) {
    throw new Error("Etapa de pagamento não encontrada.");
  }
  await claimProposalMilestoneCheckout(milestone.id);
  let uncertain = false;
  try {
    const result = await buildMilestoneCheckout(input, () => { uncertain = true; }, () => { uncertain = false; });
    uncertain = false;
    return result;
  } finally {
    if (!uncertain) {
      await releaseProposalMilestoneCheckout(milestone.id).catch((error) => {
        console.error("Failed to release proposal payment claim", { milestoneId: milestone.id, error });
      });
    }
  }
}

async function buildMilestoneCheckout(input: CheckoutInput, markUncertain: () => void, markResolved: () => void) {
  const milestone = await getProposalMilestone(input.milestoneId);
  if (!milestone) throw new Error("Etapa de pagamento não encontrada.");
  if (milestone.amount_cents <= 0) {
    throw new Error("A etapa de pagamento precisa ter valor maior que zero.");
  }

  const existingOrder = milestone.order_id ? await getOrderById(milestone.order_id) : null;
  if (milestone.status === "PAID" || isPaidOrder(existingOrder?.status)) {
    throw new Error("Esta etapa já está paga e não pode gerar outra cobrança.");
  }
  const existingExpired = existingOrder ? isProposalCheckoutExpired({
    status: existingOrder.status,
    createdAt: existingOrder.createdAt,
    paymentMethod: input.paymentMethod,
    checkoutUrl: existingOrder.checkoutUrl,
    asaasCheckoutId: existingOrder.asaasCheckoutId,
    asaasPaymentId: existingOrder.asaasPaymentId,
  }) : false;
  if (existingOrder && !input.forceNew && canReuseProposalCheckout(existingOrder, input.paymentMethod)) {
      return {
        orderId: existingOrder.id,
        checkoutUrl: existingOrder.checkoutUrl,
        statusUrl: `/pagamento/status/${existingOrder.id}`,
        reused: true,
        replaced: false,
      };
  }
  if (existingOrder && !input.forceNew && !existingExpired && existingOrder.checkoutUrl) {
    throw new Error("Já existe uma cobrança ativa para esta etapa. Use o link existente.");
  }
  if (existingOrder && input.forceNew && !existingExpired && input.paymentMethod === "BOLETO" && !existingOrder.asaasPaymentId) {
    throw new Error("Use a cobrança de boleto existente para evitar duplicidade.");
  }

  const installmentCount = input.paymentMethod === "CREDIT_CARD"
    ? normalizeInstallmentCount(input.installmentCount ?? readInstallmentCount(existingOrder?.notes) ?? 1)
    : undefined;
  const proposal = input.snapshot.proposal;
  const briefing = input.snapshot.briefing ?? {};
  const baseAmount = milestone.amount_cents / 100;
  const customerCpfCnpj = optionalDigits(input.customerCpfCnpj) ?? optionalDigits(briefing.tax_id) ?? existingOrder?.customerCpfCnpj ?? undefined;
  if ((installmentCount || milestone.due_date) && ![11, 14].includes(customerCpfCnpj?.length ?? 0)) {
    throw new Error("Informe o CPF ou CNPJ do pagador para gerar a fatura do Asaas.");
  }
  const cardQuote = installmentCount
    ? await quoteProposalCardPayment(baseAmount, installmentCount)
    : null;
  let canceledExistingCheckout = false;
  if (existingOrder && input.forceNew && !existingExpired && (existingOrder.asaasPaymentId || input.paymentMethod !== "BOLETO")) {
    if (existingOrder.asaasPaymentId) {
      await deleteAsaasPayment(existingOrder.asaasPaymentId);
    } else if (existingOrder.asaasCheckoutId) {
      await cancelAsaasCheckout(existingOrder.asaasCheckoutId);
    } else {
      throw new Error("A cobrança atual não possui identificador para cancelamento.");
    }
    await updateOrder(existingOrder.id, { status: "CANCELED" });
    canceledExistingCheckout = true;
  }

  const orderId = crypto.randomUUID();
  const amount = cardQuote?.totalValue ?? baseAmount;
  // O Asaas limita externalReference a 100 caracteres. O UUID do pedido já é
  // único e o vínculo com proposta/etapa permanece registrado no banco e notes.
  const externalReference = `firmant:proposal-payment:${orderId}`;
  const order = await insertOrder({
    id: orderId,
    customerName: proposal.client_name,
    customerEmail: proposal.client_email,
    customerPhone: digits(textValue(briefing.whatsapp)),
    customerCompany: optionalText(briefing.trade_name) ?? optionalText(briefing.legal_name) ?? null,
    customerCpfCnpj: customerCpfCnpj ?? null,
    serviceSnapshot: JSON.stringify([{
      categoryId: "proposal",
      categoryTitle: `Proposta ${proposal.proposal_number}`,
      serviceId: milestone.id,
      serviceLabel: milestone.label,
      qty: 1,
      unit: "etapa",
      total: amount,
      recurring: false,
    }]),
    billingModel: "ONE_TIME",
    paymentMethodPreference: input.paymentMethod,
    oneTimeAmount: amount,
    recurringAmount: 0,
    amount,
    currency: "BRL",
    status: "DRAFT",
    externalReference,
    asaasCustomerId: null,
    asaasPaymentId: null,
    asaasCheckoutId: null,
    asaasSubscriptionId: null,
    checkoutUrl: null,
    notes: JSON.stringify({
      purpose: "proposal_milestone",
      proposalId: proposal.id,
      proposalNumber: proposal.proposal_number,
      milestoneId: milestone.id,
      milestoneLabel: milestone.label,
      dueDate: milestone.due_date ?? null,
      address: optionalText(briefing.address),
      addressNumber: optionalText(briefing.address_number),
      complement: optionalText(briefing.address_complement),
      postalCode: optionalDigits(briefing.postal_code),
      province: optionalText(briefing.province),
      city: optionalText(briefing.city),
      state: optionalText(briefing.state),
      installmentCount,
      baseAmount,
      cardQuote,
    }),
  });
  if (!order) throw new Error("Falha ao criar o pedido da proposta.");

  let checkout;
  let requestStarted = false;
  const useInvoice = Boolean(milestone.due_date) || Boolean(cardQuote);
  try {
    const customer = useInvoice ? await findOrCreateAsaasCustomer({
      name: proposal.client_name,
      email: proposal.client_email,
      mobilePhone: optionalDigits(briefing.whatsapp),
      cpfCnpj: customerCpfCnpj,
      externalReference: `firmant:proposal-client:${proposal.client_email.toLowerCase()}`,
    }) : null;
    const checkoutPayload = !useInvoice && input.paymentMethod !== "BOLETO"
      ? await buildCheckoutPayload({ snapshot: input.snapshot, milestoneLabel: milestone.label, orderId, externalReference, amount, paymentMethod: input.paymentMethod })
      : null;
    markUncertain();
    requestStarted = true;
    checkout = customer
      ? await createAsaasDirectPayment({
        customer: customer.id,
        billingType: input.paymentMethod,
        value: !cardQuote || cardQuote.installmentCount === 1 ? amount : undefined,
        dueDate: milestone.due_date ?? addDaysAsDateString(3),
        description: buildDescription(input.snapshot, milestone.label),
        externalReference,
        installmentCount: cardQuote && cardQuote.installmentCount > 1 ? cardQuote.installmentCount : undefined,
        installmentValue: cardQuote && cardQuote.installmentCount > 1 ? cardQuote.installmentValue : undefined,
      })
      : checkoutPayload
        ? await createAsaasCheckout(checkoutPayload)
        : await createAsaasPaymentLink({
          name: `FIRMANT - ${milestone.label}`.slice(0, 100),
          description: buildDescription(input.snapshot, milestone.label),
          value: amount,
          billingType: "BOLETO",
          chargeType: "DETACHED",
          dueDateLimitDays: 3,
          externalReference,
          notificationEnabled: false,
        });
  } catch (error) {
    if (!requestStarted || (error instanceof AsaasApiError && [400, 401, 403, 404, 422, 429].includes(error.status))) {
      markResolved();
      await updateOrder(orderId, { status: "FAILED" });
    }
    throw error;
  }
  let checkoutUrl: string;
  if (useInvoice) {
    if (!("invoiceUrl" in checkout) || !checkout.invoiceUrl) throw new Error("O Asaas não retornou o link da fatura. Confira a cobrança antes de tentar novamente.");
    checkoutUrl = checkout.invoiceUrl;
  } else if ("url" in checkout) {
    checkoutUrl = checkout.url;
  } else if ("invoiceUrl" in checkout) {
    if (!checkout.invoiceUrl) throw new Error("O Asaas não retornou o link da fatura. Confira a cobrança antes de tentar novamente.");
    checkoutUrl = checkout.invoiceUrl;
  } else if (checkout.id) {
    checkoutUrl = await buildAsaasCheckoutUrl(checkout.id);
  } else {
    throw new Error("O Asaas não retornou o link da cobrança.");
  }

  await updateOrder(orderId, {
    status: "CHECKOUT_CREATED",
    asaasCheckoutId: useInvoice ? null : checkout.id,
    asaasPaymentId: useInvoice ? checkout.id : null,
    checkoutUrl,
  });
  if (existingOrder) {
    await replaceOrderOnMilestone({
      milestoneId: milestone.id,
      oldOrderId: existingOrder.id,
      newOrderId: orderId,
      oldCheckoutUrl: existingOrder.checkoutUrl,
      oldOrderStatus: existingOrder.status,
      paymentMethod: input.paymentMethod,
      reason: existingExpired ? "EXPIRED" : "REGENERATED",
    });
    if (!isPaidOrder(existingOrder.status) && !["FAILED", "CANCELED", "REFUNDED"].includes(existingOrder.status)) {
      await updateOrder(existingOrder.id, { status: canceledExistingCheckout ? "CANCELED" : "FAILED" });
    }
  } else {
    await attachOrderToMilestone({
      milestoneId: milestone.id,
      orderId,
      paymentMethod: input.paymentMethod,
    });
  }

  return {
    orderId,
    checkoutUrl,
    statusUrl: `/pagamento/status/${orderId}`,
    reused: false,
    replaced: Boolean(existingOrder),
  };
}

async function buildCheckoutPayload(input: {
  snapshot: ProposalSnapshot;
  milestoneLabel: string;
  orderId: string;
  externalReference: string;
  amount: number;
  paymentMethod: CheckoutPaymentMethod;
}): Promise<AsaasCheckoutRequest> {
  const [baseUrl, successUrl, cancelUrl, expiredUrl] = await Promise.all([
    getRequiredEnvValue("APP_BASE_URL"),
    getEnvValue("ASAAS_SUCCESS_URL"),
    getEnvValue("ASAAS_CANCEL_URL"),
    getEnvValue("ASAAS_EXPIRED_URL"),
  ]);
  const proposal = input.snapshot.proposal;
  const briefing = input.snapshot.briefing ?? {};
  const description = buildDescription(input.snapshot, input.milestoneLabel);
  const billingTypes: AsaasBillingType[] = input.paymentMethod === "PIX" ? ["PIX"] : ["CREDIT_CARD"];

  return {
    billingTypes: billingTypes.length ? billingTypes : ["PIX"],
    chargeTypes: ["DETACHED"],
    minutesToExpire: 180,
    externalReference: input.externalReference,
    description,
    callback: {
      successUrl: withOrderId(successUrl ?? `${baseUrl}/pagamento/sucesso`, input.orderId),
      cancelUrl: withOrderId(cancelUrl ?? `${baseUrl}/pagamento/cancelado`, input.orderId),
      expiredUrl: withOrderId(expiredUrl ?? `${baseUrl}/pagamento/expirado`, input.orderId),
    },
    items: [{
      name: `${proposal.proposal_number} - ${input.milestoneLabel}`.slice(0, 30),
      description,
      quantity: 1,
      value: input.amount,
    }],
    customerData: buildCheckoutCustomerData(proposal, briefing),
  };
}

function buildDescription(snapshot: ProposalSnapshot, milestoneLabel: string) {
  return `Proposta ${snapshot.proposal.proposal_number} - ${snapshot.proposal.project_name} - ${milestoneLabel}`
    .slice(0, 500);
}

function withOrderId(value: string, orderId: string) {
  const url = new URL(value);
  url.searchParams.set("orderId", orderId);
  return url.toString();
}

function textValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function optionalText(value: unknown) {
  const result = textValue(value).trim();
  return result || undefined;
}

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function optionalDigits(value: unknown) {
  const result = digits(textValue(value));
  return result || undefined;
}

function buildCheckoutCustomerData(
  proposal: ProposalSnapshot["proposal"],
  briefing: Record<string, unknown>,
) {
  const phone = optionalDigits(briefing.whatsapp);
  const cpfCnpj = optionalDigits(briefing.tax_id);
  const address = optionalText(briefing.address);
  const addressNumber = optionalText(briefing.address_number);
  const postalCode = optionalDigits(briefing.postal_code);
  const province = optionalText(briefing.province);

  if (!phone || !cpfCnpj || !address || !addressNumber || !postalCode || !province) {
    return undefined;
  }

  return {
    name: proposal.client_name,
    email: proposal.client_email,
    phone,
    cpfCnpj,
    address,
    addressNumber,
    complement: optionalText(briefing.address_complement),
    postalCode,
    province,
  };
}

function readInstallmentCount(notes?: string | null) {
  if (!notes) return null;
  try {
    const value = Number((JSON.parse(notes) as Record<string, unknown>).installmentCount);
    return Number.isInteger(value) ? value : null;
  } catch {
    return null;
  }
}

function addDaysAsDateString(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
