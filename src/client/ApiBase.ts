import { ClientEnv } from "./ClientEnv";

// The account/shop API origin (api.<audience>). Lives apart from Api.ts so
// modules that Api.ts itself depends on (ServerList) can reach it without an
// import cycle; Api.ts re-exports both for its existing importers.

export function getApiBase() {
  // OPENLINKD: the self-hosted account/shop API (shop-api/), served
  // same-origin under /api-shop, is named by the page (API_PUBLIC_BASE).
  const override = apiBaseOverride();
  if (override) return override;
  const domainname = getAudience();

  if (domainname === "localhost") {
    const apiDomain = process.env.API_DOMAIN;
    if (apiDomain) {
      return `https://${apiDomain}`;
    }
    return localStorage.getItem("apiHost") ?? "http://localhost:8787";
  }

  return `https://api.${domainname}`;
}

/**
 * OPENLINKD: true when the page names a self-hosted account/shop API
 * (API_PUBLIC_BASE → BOOTSTRAP_CONFIG.apiBase). That deployment sells through
 * PayPal, signs in with email + username + password (and magic links), and
 * offers the Supporter subscription instead of Stripe/Steam tiers, tribes and
 * Discord/Google/Steam sign-in. Without it the upstream behaviour is unchanged.
 */
export function selfHostedShop(): boolean {
  return apiBaseOverride() !== undefined;
}

// Tolerates a page without BOOTSTRAP_CONFIG (and partial ClientEnv stubs):
// no override then.
function apiBaseOverride(): string | undefined {
  try {
    return ClientEnv.apiBase?.();
  } catch {
    return undefined;
  }
}

export function getAudience() {
  // Sourced from BOOTSTRAP_CONFIG (server/desktop-injected) rather than
  // window.location, so the desktop app (app://openfront) targets real infra.
  return ClientEnv.jwtAudience();
}
