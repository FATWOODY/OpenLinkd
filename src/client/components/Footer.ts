import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "../ClientEnv";
import { composeVersionDisplay, desktopVersion } from "../DesktopShell";
import { currentGameVersion } from "../GameVersion";

const SOURCE_REPO = "https://github.com/FATWOODY/OpenLinkd";
const SHA_RE = /^[0-9a-f]{7,40}$/i;

// Link to the exact commit this build was made from, so AGPL section 13
// points players at the source of the version they are running. Falls back
// to the repo when BOOTSTRAP_CONFIG is missing (tests) or the commit is
// not a sha ("DEV").
function sourceCodeUrl(): string {
  try {
    const commit = ClientEnv.gitCommit().trim();
    if (SHA_RE.test(commit)) {
      return `${SOURCE_REPO}/tree/${commit}`;
    }
  } catch {
    // ClientEnv.get() throws without BOOTSTRAP_CONFIG.
  }
  return SOURCE_REPO;
}

@customElement("page-footer")
export class Footer extends LitElement {
  // Per instance, not at module scope: currentGameVersion reads
  // BOOTSTRAP_CONFIG, which the server injects into the page and which is not
  // guaranteed to exist at the moment this module is first imported.
  private readonly gameVersion = currentGameVersion();

  // Starts as the game version alone and gains the shell version once the
  // bridge answers, so the line is never blank while that call is in flight.
  @state() private versionLabel = this.gameVersion;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    // desktopVersion() resolves null off the desktop shell and on its own
    // timeout, so this can only ever leave the label as-is or extend it.
    void desktopVersion().then((shellVersion) => {
      this.versionLabel = composeVersionDisplay(this.gameVersion, shellVersion);
    });
  }

  render() {
    // Scaled to 3/4 on compact screens (styles.css), like the nav bar, from sm
    // up so phones keep their full-size footer.
    return html`
      <footer
        class="[.in-game_&]:hidden bg-zinc-900/90 backdrop-blur-md flex flex-col items-center justify-center gap-1 pt-1 pb-3 text-white/50 w-full border-t border-white/10 shrink-0 relative z-50 sm:compact:[zoom:0.75]"
      >
        <div class="flex w-full flex-col items-center gap-1">
          <div
            class="footer-version text-xs mt-2 text-center px-4 font-semibold tracking-wide"
          >
            ${this.versionLabel}
          </div>
          <div class="text-xs mt-1 flex items-center justify-center gap-4 px-4">
            <a
              href="https://legal.openlinkd.com/openlinkd/terms"
              data-i18n="main.terms_of_service"
              target="_blank"
              rel="noopener"
              class="hover:text-white transition-colors"
            ></a>
            <span data-i18n="main.copyright"></span>
            <a
              href="https://legal.openlinkd.com/openlinkd/privacy"
              data-i18n="main.privacy_policy"
              target="_blank"
              rel="noopener"
              class="hover:text-white transition-colors"
            ></a>
          </div>
          <!-- AGPL-3.0 attribution: the upstream project is credited and the
               corresponding source of this deployment is linked. -->
          <div
            class="text-[11px] flex flex-wrap items-center justify-center gap-x-2 px-4 text-white/40"
          >
            <span data-i18n="main.based_on"></span>
            <span aria-hidden="true">&middot;</span>
            <a
              href=${sourceCodeUrl()}
              target="_blank"
              rel="noopener noreferrer"
              data-i18n="main.source"
              class="hover:text-white transition-colors"
            ></a>
            <span aria-hidden="true">&middot;</span>
            <a
              href="/credits.html"
              target="_blank"
              rel="noopener"
              class="hover:text-white transition-colors"
              >Credits</a
            >
          </div>
        </div>

        <!-- Single instance: translateText() resolves the active language via
             document.querySelector("lang-selector"), so a second one would
             shadow it. -->
        <lang-selector
          class="absolute right-4 top-3 lg:top-1/2 lg:-translate-y-1/2"
        ></lang-selector>
      </footer>
    `;
  }
}
