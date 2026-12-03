import { html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { resetPassword } from "./Auth";
import { BaseModal } from "./components/BaseModal";
import { modalHeader } from "./components/ui/ModalHeader";

const MESSAGES: Record<string, string> = {
  weak_password: "Use a password of at least 10 characters.",
  invalid: "This reset link is invalid. Request a new one from Sign in.",
  consumed: "This reset link was already used. Request a new one from Sign in.",
  expired: "This reset link has expired. Request a new one from Sign in.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  mismatch: "The two passwords do not match.",
  failed: "Something went wrong. Try again.",
};

@customElement("reset-password")
export class ResetPasswordModal extends BaseModal {
  private token: string | null = null;

  @state() private password = "";
  @state() private confirm = "";
  @state() private message = "";
  @state() private busy = false;
  @state() private done = false;

  protected modalConfig() {
    return { maxWidth: "620px" };
  }

  protected renderHeaderSlot() {
    return modalHeader({
      title: this.done ? "Password updated" : "Set a new password",
      onBack: () => this.close(),
      ariaLabel: "Back",
    });
  }

  protected renderBody() {
    const input =
      "w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/20 focus:outline-none focus:ring-2 focus:ring-malibu-blue/50 focus:border-malibu-blue/50 transition-all font-medium hover:bg-white/10";
    if (this.done) {
      return html`
        <div class="flex-1 flex flex-col gap-4 p-6">
          <p class="text-sm text-white/80" role="status">
            Your password has been updated. You're signed in.
          </p>
        </div>
      `;
    }
    return html`
      <div class="flex-1 flex flex-col gap-4 p-6">
        <p class="text-sm text-white/60">
          Choose a new password of at least 10 characters.
        </p>
        <input
          class=${input}
          type="password"
          autocomplete="new-password"
          placeholder="Password (10+ characters)"
          .value=${this.password}
          @input=${(e: Event) =>
            (this.password = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter") void this.submit();
          }}
        />
        <input
          class=${input}
          type="password"
          autocomplete="new-password"
          placeholder="Confirm password"
          .value=${this.confirm}
          @input=${(e: Event) =>
            (this.confirm = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter") void this.submit();
          }}
        />
        ${
          this.message
            ? html`<p class="text-sm text-amber-200" role="status">
                ${this.message}
              </p>`
            : nothing
        }
        <o-button
          variant="primary"
          width="block"
          size="md"
          title="Set new password"
          ?disable=${this.busy}
          @click=${this.submit}
        ></o-button>
      </div>
    `;
  }

  public openWithToken(token: string): void {
    this.token = token;
    this.password = "";
    this.confirm = "";
    this.message = "";
    this.busy = false;
    this.done = false;
    this.open();
  }

  public open(args?: Record<string, unknown>): void {
    if (!this.token) return;
    super.open(args);
  }

  protected onClose(): void {
    this.token = null;
    this.password = "";
    this.confirm = "";
    this.message = "";
    this.busy = false;
    this.done = false;
  }

  private submit = async (): Promise<void> => {
    if (this.busy || this.done) return;
    if (this.password !== this.confirm) {
      this.message = MESSAGES.mismatch;
      return;
    }
    if (!this.token) {
      this.message = MESSAGES.invalid;
      return;
    }
    this.busy = true;
    try {
      const r = await resetPassword(this.token, this.password);
      if (r === "ok") {
        this.done = true;
        this.message = "";
        window.setTimeout(() => {
          window.location.assign("/");
        }, 800);
        return;
      }
      this.message = MESSAGES[r] ?? MESSAGES.failed;
    } finally {
      this.busy = false;
    }
  };
}
