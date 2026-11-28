import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";

/** Retired: the external rating-site credit link is not shown on OPENLINKD. */
@customElement("ofstats-credit")
export class OfstatsCredit extends LitElement {
  render() {
    return html``;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ofstats-credit": OfstatsCredit;
  }
}
