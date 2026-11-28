// Minimal PayPal REST client: Orders v2, Subscriptions v1, webhook signature verification.
export class PayPal {
  constructor(cfg, fetchImpl = fetch) {
    this.cfg = cfg; this.fetch = fetchImpl; this.token = null; this.tokenExp = 0;
  }
  get configured() { return Boolean(this.cfg.paypalClientId && this.cfg.paypalSecret); }

  async accessToken() {
    if (this.token && Date.now() < this.tokenExp - 60_000) return this.token;
    const basic = Buffer.from(`${this.cfg.paypalClientId}:${this.cfg.paypalSecret}`).toString("base64");
    const r = await this.fetch(`${this.cfg.paypalApi}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (!r.ok) throw new Error(`paypal oauth ${r.status}`);
    const j = await r.json();
    this.token = j.access_token; this.tokenExp = Date.now() + j.expires_in * 1000;
    return this.token;
  }

  async call(method, path, body, extraHeaders = {}) {
    const r = await this.fetch(`${this.cfg.paypalApi}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json", ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* keep null */ }
    return { status: r.status, ok: r.ok, json };
  }

  /** Orders v2 create. `requestId` makes the create idempotent on PayPal's side. */
  createOrder({ usdCents, description, customId, requestId }) {
    const value = (usdCents / 100).toFixed(2);
    return this.call("POST", "/v2/checkout/orders", {
      intent: "CAPTURE",
      purchase_units: [{
        amount: { currency_code: "USD", value },
        description: description.slice(0, 127),
        custom_id: customId.slice(0, 127),
      }],
      payment_source: { paypal: { experience_context: { brand_name: "OPENLINKD", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW" } } },
    }, { "PayPal-Request-Id": requestId });
  }
  getOrder(id) { return this.call("GET", `/v2/checkout/orders/${encodeURIComponent(id)}`); }
  captureOrder(id) {
    return this.call("POST", `/v2/checkout/orders/${encodeURIComponent(id)}/capture`, {}, { "PayPal-Request-Id": `cap-${id}` });
  }
  getSubscription(id) { return this.call("GET", `/v1/billing/subscriptions/${encodeURIComponent(id)}`); }

  async verifyWebhook(headers, rawBody) {
    if (!this.cfg.paypalWebhookId) return false;
    const h = (n) => headers[n] ?? headers[n.toLowerCase()];
    const r = await this.call("POST", "/v1/notifications/verify-webhook-signature", {
      auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"),
      transmission_id: h("paypal-transmission-id"), transmission_sig: h("paypal-transmission-sig"),
      transmission_time: h("paypal-transmission-time"), webhook_id: this.cfg.paypalWebhookId,
      webhook_event: JSON.parse(rawBody),
    });
    return r.ok && r.json?.verification_status === "SUCCESS";
  }
}

/** The completed capture of an order response, or null. */
export function completedCapture(order) {
  for (const pu of order?.purchase_units ?? []) {
    for (const c of pu.payments?.captures ?? []) if (c.status === "COMPLETED") return { pu, capture: c };
  }
  return null;
}
