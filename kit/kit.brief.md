---
product: Project status
one_liner: A status page for a project worked on by Claude threads and other agents, kept up to date from GitHub events with no AI tokens, so the owner sees what needs them, how the work is moving and how far each epic has come
starting_point: fresh
platform: responsive
frames: [390x844, 1280x800]
theme: system
density: quiet
accent_means: "Something needs you: the count of what waits on you, the marker on those rows and their one action. Selection and focus use ink."
brand: { logo: "simple mark: a cobalt dot inside a thin ring, like a status light, beside the name Project status", accent: "#1F4FD8", accent_dark: "#7C9DFF", font: "Inter, tabular numbers for counts and times" }
building_blocks: [items waiting on you, who has each item next, work states (moving, fixing, quiet, ready), epic progress, latest merges, app version, page freshness]
include: { skeletons: true, motion: state, data_viz: true, forms: false, tables: true, overlays: true, empty_error: true, rtl: false, drift_audit: false }
stories: { check_prefix: H, decision_prefix: D-, status: [not started, partly, done], approver: the product owner }
kit_dir: kit
proof: show                   # off | show (default) | require: how hard the build holds checks to their evidence
tracker: { kind: github, repo: itaibenamram/project-status-sync }
---

## Product

Project status is one page that always shows where a project stands: what waits on the owner, on Grok, on Sunny and on Claude, what is being built, what is ready, what has gone quiet and what merged. A reusable GitHub Action refreshes it on every GitHub event with no AI calls, and a small Worker serves it behind Cloudflare Access. It is its own product, used by Claude projects; Sunup (itaibenamram/Personal-finance) is its first user. It is opened many times a day, mostly from the phone's home screen, for a few seconds at a time.

## Design idea

A quiet, dense instrument panel: a neutral page where the only colour that speaks is cobalt (`#1F4FD8` light, `#7C9DFF` dark), and cobalt always means "this needs you". Everything else is ink and greys, with red for Fixing, amber for Quiet and green only for checks that passed. Icons carry the actions and states (approve, merge, decide, retry, who has it, fixing, quiet), so a row reads at a glance with few words. Type is Inter, 13px body on desktop and 15px on the phone, 12px metadata in a muted grey, tabular numbers for every count, time and number, and a 24px bold answer line ("3 things need you"). Shapes are soft: 12px cards and sheets, 8px controls, pill tags; 32px controls on desktop, 36px buttons with a 44px tap area on the phone. Follows the system light or dark theme with one `light-dark()` token set.

## House rules

- **Cobalt means "needs you", nothing else.** Only the count of what waits on you, the marker on those rows and their one action are cobalt. Selection, focus and links use ink.
- **Icons over words.** Every action on a row is an icon button (approve, merge, decide, retry, open) with an accessible name and a tooltip. Who has an item next is their mark. States (fixing, quiet, ready) are an icon plus at most one word. Text only where an icon alone would be ambiguous.
- **Answer first, one story.** At most three sections, always in this order, weight stepping down: the answer and what needs you, the work, getting there. The page is the canvas: section headings and rows split by lines, no cards around lists. (From Sunup STYLE S8, S9.)
- **Mark the exception, not the rule.** Only stuck work gets a state (Fixing, Quiet); moving work has none. Say each fact once. (S10, S13.)
- **Every row has its number and its age.** Issue or PR number and how long it has waited, in tabular numbers, on every row.
- **No colour code to remember.** Red, amber and green always come with their icon or word; bars carry no labels and no legend is needed. (S17, S18.)
- **Phone first, pixel perfect at 360px.** Nothing clipped, crammed or wrapped badly; 44px tap areas. (S16, S20.)
- **Empty, loading, stale and error each look different.** "Nothing needs you" is a calm answer, not an empty list; a page more than an hour behind says so. (S21.)

## Story conventions

Checks use `H<flow number>.<n>`. Decisions use `D-<n>`. The status-sync story keeps the number it had in Sunup (flow 23, checks H23.n, decisions D-92 and D-94 to D-98), so links from Sunup's #185 still match. Statuses are `not started`, `partly`, and `done`. The product owner approves each story.
