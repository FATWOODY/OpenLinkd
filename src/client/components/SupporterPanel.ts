// OPENLINKD Supporter: the one subscription, billed through PayPal.
// Perks: verified badge next to your name (usernameStatus "premium" →
// accountVerifiedName in PlayerName.ts), a monthly Plutonium stipend, and the
// exclusive Supporter Sigil pattern. The plan id comes from the server.
import type { UserMeResponse } from "@openfront/shared/ApiSchemas";
import { html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  LEGAL,
  PURCHASE_NOTICE,
  getPayPalConfig,
  subscribeSupporter,
  type PayPalConfig,
} from "../PayPalCheckout";

@customElement("openlinkd-supporter-panel")
export class SupporterPanel extends LitElement {
  @property({ attribute: false }) userMeResponse: UserMeResponse | false =
    false;
  @state() private config: PayPalConfig | null = null;
  @state() private message = "";
  @state() private busy = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    void getPayPalConfig().then((c) => (this.config = c));
  }

  private get active(): boolean {
    const sub = this.userMeResponse
      ? this.userMeResponse.player.subscription
      : null;
    return sub?.tier === "supporter";
  }

  private subscribe = async () => {
    if (this.busy || this.userMeResponse === false) return;
    this.busy = true;
    this.message = "";
    try {
      const r = await subscribeSupporter(this.userMeResponse.player.publicId);
      if (r === "active" || r === "pending") {
        this.message =
          r === "active"
            ? "Thanks for supporting OPENLINKD! Your perks are live."
            : "Thanks! PayPal is finishing up; your perks appear within a few minutes.";
        const { broadcastFreshUserMe } = await import("../Cosmetics");
        await broadcastFreshUserMe();
      } else if (r === "unavailable") {
        this.message = "Supporter isn't available yet. Check back soon.";
      } else if (r === "error") {
        this.message = "PayPal reported an error. You haven't been charged.";
      }
    } finally {
      this.busy = false;
    }
  };

  render() {
    const c = this.config;
    const price = c?.supporterPriceLabel ?? "";
    const stipend = c?.supporterMonthlyPlutonium ?? 0;
    const signedIn = this.userMeResponse !== false;
    const sub = this.userMeResponse
      ? this.userMeResponse.player.subscription
      : null;
    return html`<div class="flex justify-center p-4 sm:p-8">
      <div
        class="w-full max-w-md rounded-2xl border border-sky-400/30 bg-gradient-to-b from-sky-500/15 to-transparent p-6 text-white"
      >
        <h3 class="text-xl font-bold">OPENLINKD Supporter</h3>
        ${price ? html`<p class="mt-1 text-sky-200 font-bold">${price}</p>` : nothing}
        <ul class="mt-4 space-y-2 text-sm text-white/80">
          <li>✔ Verified badge next to your name in every game</li>
          ${stipend ? html`<li>✔ ${stipend} Plutonium every month you're subscribed</li>` : nothing}
          <li>✔ Exclusive Supporter Sigil territory pattern</li>
          <li>✔ Helps keep the servers running</li>
        </ul>
        <p class="mt-3 text-xs text-white/50">
          ${PURCHASE_NOTICE} Renews monthly until you cancel in PayPal.
          <a
            class="underline text-sky-300"
            href=${LEGAL.purchases}
            target="_blank"
            rel="noopener"
            >Purchase Terms</a
          >
        </p>
        ${
          this.active
            ? html`<p
                class="mt-5 rounded-xl bg-emerald-500/15 p-3 text-sm text-emerald-200"
              >
                You're a
                Supporter${
                  sub?.currentPeriodEnd
                    ? html` until at least
                      ${new Date(sub.currentPeriodEnd).toLocaleDateString()}`
                    : nothing
                }.
                Manage or cancel any time from your PayPal account.
              </p>`
            : !signedIn
              ? html`<p class="mt-5 text-sm text-white/60">
                  Sign in to subscribe.
                </p>`
              : !c?.supporterPlanId
                ? html`<p class="mt-5 text-sm text-white/60">Coming soon.</p>`
                : html`<o-button
                    class="mt-5 block"
                    variant="primary"
                    width="block"
                    size="md"
                    title="Subscribe with PayPal"
                    ?disable=${this.busy}
                    @click=${this.subscribe}
                  ></o-button>`
        }
        ${this.message ? html`<p class="mt-3 text-sm text-amber-200" role="status">${this.message}</p>` : nothing}
      </div>
    </div>`;
  }
}
