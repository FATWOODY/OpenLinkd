// OPENLINKD: PayPal checkout for Plutonium packs, custom amounts and the
// Supporter subscription. Orders are created and captured server-side by the
// self-hosted shop API (shop-api/); this file only renders PayPal's JS SDK
// buttons and relays the order / subscription ids. Nothing here trusts the
// browser for amounts: the server prices the order from the catalog.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

// Legal (OPENLINKD is operated by Guardmount LLC).
export const LEGAL = {
  operator: "Guardmount LLC",
  terms: "https://legal.openlinkd.com/openlinkd/terms",
  privacy: "https://legal.openlinkd.com/openlinkd/privacy",
  purchases: "https://legal.openlinkd.com/openlinkd/purchases",
} as const;
export const PURCHASE_NOTICE =
  "Sold by Guardmount LLC. All sales are final. You must be 13 or older to buy.";

export interface PayPalConfig {
  clientId: string | null;
  env: string;
  currency: string;
  supporterPlanId: string | null;
  supporterPriceLabel: string;
  supporterMonthlyPlutonium: number;
}

export type PayPalRequest =
  | { kind: "currency_pack"; packName: string }
  | { kind: "custom_currency"; hardAmount: number };

export type PayPalResult =
  | { outcome: "completed" }
  | { outcome: "cancelled"; quiet: true }
  | { outcome: "error"; message: string; refetchCatalog: boolean };

// Minimal surface of the PayPal JS SDK we use.
interface PayPalButtons {
  render(container: HTMLElement): Promise<void>;
  close?(): Promise<void>;
  isEligible?(): boolean;
}
interface PayPalNamespace {
  Buttons(options: Record<string, unknown>): PayPalButtons;
}

let configPromise: Promise<PayPalConfig | null> | null = null;
export function getPayPalConfig(): Promise<PayPalConfig | null> {
  configPromise ??= fetch(`${getApiBase()}/payments/paypal/config`)
    .then((r) => (r.ok ? (r.json() as Promise<PayPalConfig>) : null))
    .catch(() => null);
  return configPromise;
}

const sdkPromises = new Map<string, Promise<PayPalNamespace>>();
function loadSdk(
  clientId: string,
  mode: "capture" | "subscription",
): Promise<PayPalNamespace> {
  const namespace = mode === "capture" ? "paypal_checkout" : "paypal_subs";
  const existing = sdkPromises.get(namespace);
  if (existing) return existing;
  const params = new URLSearchParams({
    "client-id": clientId,
    currency: "USD",
    intent: mode,
    components: "buttons",
  });
  if (mode === "subscription") params.set("vault", "true");
  const promise = new Promise<PayPalNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.paypal.com/sdk/js?${params.toString()}`;
    script.dataset.namespace = namespace;
    script.async = true;
    script.onload = () => {
      const ns = (window as unknown as Record<string, PayPalNamespace>)[
        namespace
      ];
      if (ns) resolve(ns);
      else reject(new Error("PayPal SDK loaded without its namespace"));
    };
    script.onerror = () => {
      sdkPromises.delete(namespace);
      reject(new Error("PayPal SDK failed to load"));
    };
    document.head.appendChild(script);
  });
  sdkPromises.set(namespace, promise);
  return promise;
}

async function postJson(path: string, body: unknown): Promise<Response> {
  return fetch(`${getApiBase()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: await getAuthHeader(),
    },
    body: JSON.stringify(body),
  });
}

/** A modal with a heading, a line of text and a slot for PayPal's buttons. */
function openDialog(
  heading: string,
  detail: string,
): {
  slot: HTMLElement;
  status: HTMLElement;
  close: () => void;
  closed: Promise<void>;
} {
  const backdrop = document.createElement("div");
  backdrop.setAttribute("data-paypal-dialog", "");
  backdrop.style.cssText =
    "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px";
  const panel = document.createElement("div");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.style.cssText =
    "width:100%;max-width:420px;max-height:90vh;overflow:auto;background:#151a23;border:1px solid rgba(255,255,255,.15);border-radius:16px;padding:20px;color:#fff;font-family:inherit";
  const h = document.createElement("h2");
  h.textContent = heading;
  h.style.cssText = "margin:0 0 6px;font-size:18px;font-weight:700";
  const p = document.createElement("p");
  p.textContent = detail;
  p.style.cssText = "margin:0 0 16px;font-size:14px;opacity:.75";
  const slot = document.createElement("div");
  slot.style.cssText =
    "background:#fff;border-radius:12px;padding:12px;min-height:60px";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText =
    "margin:12px 0 0;font-size:13px;color:#fcd34d;min-height:1em";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.style.cssText =
    "margin-top:12px;width:100%;padding:10px;border-radius:10px;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.15);cursor:pointer;font-weight:700";
  // Purchase terms, shown right at checkout.
  const legal = document.createElement("p");
  legal.style.cssText = "margin:0 0 12px;font-size:12px;opacity:.7";
  legal.append(`${PURCHASE_NOTICE} `);
  const terms = document.createElement("a");
  terms.href = LEGAL.purchases;
  terms.target = "_blank";
  terms.rel = "noopener";
  terms.textContent = "Purchase Terms";
  terms.style.cssText = "color:#7dd3fc;text-decoration:underline";
  legal.append(terms);
  panel.append(h, p, legal, slot, status, cancel);
  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);
  let done!: () => void;
  const closed = new Promise<void>((r) => (done = r));
  const close = () => {
    if (!backdrop.isConnected) return;
    backdrop.remove();
    done();
  };
  cancel.addEventListener("click", close);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  return { slot, status, close, closed };
}

function describe(request: PayPalRequest): string {
  return request.kind === "custom_currency"
    ? `${request.hardAmount} Plutonium for $${(request.hardAmount / 20).toFixed(2)} USD`
    : "Plutonium pack";
}

/** Buy Plutonium with PayPal. Resolves when captured, cancelled or failed. */
export async function payWithPayPal(
  request: PayPalRequest,
  label?: string,
): Promise<PayPalResult> {
  const config = await getPayPalConfig();
  if (!config?.clientId) {
    return {
      outcome: "error",
      message: "PayPal checkout isn't available right now.",
      refetchCatalog: false,
    };
  }
  if (!(await getAuthHeader())) {
    return {
      outcome: "error",
      message: "Sign in to buy Plutonium.",
      refetchCatalog: false,
    };
  }
  let paypal: PayPalNamespace;
  try {
    paypal = await loadSdk(config.clientId, "capture");
  } catch {
    return {
      outcome: "error",
      message: "PayPal couldn't load. Check your connection and try again.",
      refetchCatalog: false,
    };
  }
  const dialog = openDialog("Checkout with PayPal", label ?? describe(request));
  let result: PayPalResult = { outcome: "cancelled", quiet: true };
  const buttons = paypal.Buttons({
    style: { layout: "vertical", shape: "rect", label: "pay" },
    createOrder: async () => {
      dialog.status.textContent = "";
      const r = await postJson("/payments/paypal/order", request);
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.orderId) {
        const reason = body?.reason;
        dialog.status.textContent =
          reason === "email_unverified"
            ? "Verify your email before buying."
            : r.status === 429
              ? "Too many attempts. Try again in a few minutes."
              : "Couldn't start the order. Try again.";
        if (reason === "Pack not available") {
          result = {
            outcome: "error",
            message: "That pack is no longer sold.",
            refetchCatalog: true,
          };
        }
        throw new Error(`order failed: ${r.status}`);
      }
      return body.orderId as string;
    },
    onApprove: async (data: { orderID: string }) => {
      dialog.status.textContent = "Finishing your purchase…";
      const r = await postJson("/payments/paypal/capture", {
        orderId: data.orderID,
      });
      const body = await r.json().catch(() => null);
      if (r.ok && body?.status === "settled") {
        result = { outcome: "completed" };
        dialog.close();
        return;
      }
      dialog.status.textContent =
        "Payment received but not yet confirmed. Your Plutonium will appear shortly.";
    },
    onError: (err: unknown) => {
      console.error("PayPal error", err);
      if (!dialog.status.textContent) {
        dialog.status.textContent =
          "PayPal reported an error. You haven't been charged.";
      }
    },
  });
  try {
    await buttons.render(dialog.slot);
  } catch (e) {
    console.error("PayPal render failed", e);
    dialog.close();
    return {
      outcome: "error",
      message: "PayPal checkout couldn't open.",
      refetchCatalog: false,
    };
  }
  await dialog.closed;
  return result;
}

/**
 * Subscribe to OPENLINKD Supporter with PayPal. The plan id comes from the
 * server (PAYPAL_SUPPORTER_PLAN_ID); custom_id ties the subscription to the
 * signed-in account and the server re-checks both before granting anything.
 */
export async function subscribeSupporter(
  userId: string,
): Promise<"active" | "pending" | "cancelled" | "unavailable" | "error"> {
  const config = await getPayPalConfig();
  if (!config?.clientId || !config.supporterPlanId) return "unavailable";
  let paypal: PayPalNamespace;
  try {
    paypal = await loadSdk(config.clientId, "subscription");
  } catch {
    return "error";
  }
  const dialog = openDialog(
    "OPENLINKD Supporter",
    `${config.supporterPriceLabel}: verified badge, ${config.supporterMonthlyPlutonium} Plutonium every month and the Supporter Sigil pattern. Cancel any time in PayPal.`,
  );
  let outcome: "active" | "pending" | "cancelled" | "error" = "cancelled";
  const buttons = paypal.Buttons({
    style: { layout: "vertical", shape: "rect", label: "subscribe" },
    createSubscription: (
      _data: unknown,
      actions: {
        subscription: { create(o: Record<string, unknown>): Promise<string> };
      },
    ) =>
      actions.subscription.create({
        plan_id: config.supporterPlanId,
        custom_id: userId,
        application_context: { shipping_preference: "NO_SHIPPING" },
      }),
    onApprove: async (data: { subscriptionID: string }) => {
      dialog.status.textContent = "Activating…";
      const r = await postJson("/payments/paypal/subscription/confirm", {
        subscriptionId: data.subscriptionID,
      });
      const body = await r.json().catch(() => null);
      outcome = r.ok && body?.status === "ACTIVE" ? "active" : "pending";
      dialog.close();
    },
    onError: (err: unknown) => {
      console.error("PayPal subscription error", err);
      outcome = "error";
      dialog.status.textContent =
        "PayPal reported an error. You haven't been charged.";
    },
  });
  try {
    await buttons.render(dialog.slot);
  } catch {
    dialog.close();
    return "error";
  }
  await dialog.closed;
  return outcome;
}
