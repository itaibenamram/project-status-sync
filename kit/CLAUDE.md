# kit/

Kitflow writes and maintains this folder: the UI kit, the user stories, and the storybook (`kit/index.html`). Use the `kitflow` plugin skills (`/kit`, `/story`). The plugin is installed from [itaibenamram/kitflow](https://github.com/itaibenamram/kitflow) through `.claude/settings.json`; it is not copied into this repo.

- The kit is Sunup's approved kit (v2.11), copied from `itaibenamram/Personal-finance` `kit/` on 2026-12-03 (see `kit.brief.md`). It doesn't sync back: a new part for this product is added here.
- Draw screens only with classes from `kit/kit.css`. If a part is missing, add it to the kit first (a "Product components" rule in `kit.css` plus a captioned figure in `kit/src/kit.html`), then use it.
- No colors written straight into `style="..."` or a page `<style>`. Use tokens.
- No outside links, fonts or scripts. Every page must open offline.
- Edit `kit/src/` and `kit/stories/*.brief.md`, never the built pages or `stories/<slug>.md`. Run `node kit/build.mjs` after each edit.
- `build.mjs`, `validate.mjs`, `storybook.mjs` and `erd.mjs` are copied from the plugin's `assets/`. Don't edit them here; `/kit` and `/story` copy them again when the plugin is newer.
