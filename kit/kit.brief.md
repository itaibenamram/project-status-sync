---
product: Project status
one_liner: A status page that keeps itself up to date from GitHub events, with no AI tokens, so the owner sees what needs them, how the work is moving and how far each epic has come
starting_point: existing
platform: responsive
frames: [390x844, 1280x800]
theme: dark
density: compact
accent_means: "The action you can take, the item you've selected, and the primary brand/chart focal signal (hero ambient sheen, primary observed wealth/income series, and monogram mark)."
brand: { logo: "Sunup Daybreak · Horizon Glow (kit v2.4)", accent: "#5350E0", accent_dark: "#8B85FF", gradient: "radial ambient hero glow & vertical periwinkle chart area fill", font: "Inter / Segoe UI Variable sans + JetBrains Mono metadata" }
building_blocks: [items waiting on someone, who has the work next, stuck and quiet work, epic progress, latest merges, app version, page freshness]
include: { skeletons: true, motion: state, data_viz: true, forms: true, tables: true, overlays: true, empty_error: true, rtl: true, drift_audit: false }
stories: { check_prefix: H, decision_prefix: D-, status: [not started, partly, done], approver: the product owner }
kit_dir: kit
proof: show                   # off | show (default) | require: how hard the build holds checks to their evidence
tracker: { kind: github, repo: itaibenamram/project-status-sync }
---

## Product

Project status is one page that always shows where a project stands: what waits on the owner, on Grok, on Sunny and on Claude, what is being built, what is ready, what has gone quiet and what merged. A reusable GitHub Action refreshes it on every GitHub event, with no AI calls, and a small Worker serves it behind Cloudflare Access. Sunup (itaibenamram/Personal-finance) is its first user.

## Design idea

This kit is Sunup's approved kit (kit v2.11, Linear Craft), copied unchanged from `itaibenamram/Personal-finance` `kit/` on 2026-12-03. The status page follows the Project status look Itai kept: one column, a status word on each row, a number on every row, light progress bars, and Sunup's tokens in light and dark. The tokens, frames and parts above are Sunup's, so the page looks the same as the app it reports on. When this product needs a part Sunup's kit doesn't have, add it here (kitflow:kit-build update mode); this copy doesn't sync back.

## House rules

- Use the kit for every visual decision. Draw screens only with classes from `kit/kit.css`.
- Lead with the answer: what needs the owner, then the work, then progress. Give every row its issue or PR number and how long it has waited.
- Only exceptions get a word (Fixing, Quiet). Pair every status color with text.
- Keep keyboard focus visible, and distinguish loading, empty, stale and error states.
- Use example values from a real day of work, never secrets or private data.

## Story conventions

Checks use `H<flow number>.<n>`. Decisions use `D-<n>`. The status-sync story keeps the number it had in Sunup (flow 23, checks H23.n, decisions D-92 and D-94 to D-98), so links from Sunup's #185 still match. Statuses are `not started`, `partly`, and `done`. The product owner approves each story.
