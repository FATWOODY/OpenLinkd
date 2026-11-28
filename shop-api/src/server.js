import { loadConfig } from "./config.js";
import { createApp } from "./app.js";

const cfg = loadConfig();
const app = await createApp(cfg);
app.server().listen(cfg.port, () => console.log(`openlinkd-shop-api on :${cfg.port} (paypal=${cfg.paypalEnv}, mail=${cfg.mailLogOnly ? "log-only" : cfg.smtpUrl ? "smtp" : "off"})`));
