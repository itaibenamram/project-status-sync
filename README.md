# project-status-sync

A project status page that keeps itself up to date from GitHub events, with no AI tokens. It shows what's waiting on you, on Claude, Grok and Sunny, what's stuck, and how far each epic has come. Green PRs merge themselves, and replies on issues always reach a thread.

Sunup (itaibenamram/Personal-finance) will be its first user once it's done.

## Story

The story is a [Kitflow](https://github.com/itaibenamram/kitflow) story in `kit/`:

- [kit/index.html](kit/index.html): the storybook (open in a browser)
- [kit/stories/status-sync.brief.md](kit/stories/status-sync.brief.md): the brief
- [kit/flow-status-sync.html](kit/flow-status-sync.html): the drawn story, v2, for approval (also at https://claude.ai/artifact/1zNJGLB9yjB1JQYj3gL6zB)
- [kit/stories/status-sync.md](kit/stories/status-sync.md): the same story as markdown
- [kit/stories/checks.md](kit/stories/checks.md) and [kit/stories/decisions.md](kit/stories/decisions.md): checks H1.1 to H1.11 and decisions D-1 to D-6 (flow 23, D-92 and D-94 to D-98 in Sunup)

Rebuild and check it with `node kit/build.mjs`.

## Kitflow

`.claude/settings.json` installs the Kitflow plugin for every Claude Code session in this repo. Cloud sessions also need it added once under your account's plugins at claude.ai/customize/plugins.
