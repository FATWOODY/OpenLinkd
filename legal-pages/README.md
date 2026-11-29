# OPENLINKD legal pages

This directory is a snapshot of the HTML served at
https://legal.openlinkd.com/openlinkd/ (terms, privacy, purchases, cookies,
conduct, credits, and the legal index). The live site's footer, account, and
checkout flows link here.

These files are included so the corresponding text of those pages is public
alongside the game source. They are not built into the game Docker image.

The live pages are served by a separate nginx stack that also hosts legal
documents for other sites on the same hostname prefix. That shared stack
(compose file, nginx config, and the other sites' HTML) is not in this
repository. Do not copy secrets or `.env` files into this tree.
