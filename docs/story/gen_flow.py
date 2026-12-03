import html
E=html.escape

AV = {"claude": '<span class="avatar" aria-label="Claude"><svg class="i sm" aria-hidden="true"><use href="#i-asterisk"/></svg></span>',
      "grok": '<span class="avatar" aria-label="Grok"><svg class="i sm" aria-hidden="true"><use href="#i-sparkles"/></svg></span>',
      "sunny": '<span class="avatar" aria-label="Sunny"><svg class="i sm" aria-hidden="true"><use href="#i-sparkles"/></svg></span>'}


def row(who, title, meta, chip=None, chipcls="", btn=None):
    c = f'<span class="chip {chipcls}">{E(chip)}</span>' if chip else ""
    b = f'<span class="btn" role="button">{E(btn)}</span>' if btn else ""
    lead = AV[who] if who else ""
    return (f'<div class="ledger-row" role="link">{lead}'
            f'<span class="grow"><span class="sm">{E(title)}</span><br><span class="canvas-meta">{meta}</span></span>{c}{b}</div>')


def sec(title, sub, body):
    s_ = f'<p class="canvas-sub">{sub}</p>' if sub else ""
    return f'<div class="screen-section"><div class="goal-title"><h2>{E(title)}</h2></div>{s_}{body}</div>'


def M(num, rest):
    return f'<span class="mono">{E(num)}</span> · {E(rest)}'


NEEDS = [row(None, "Approve the drawn story: sort movements yourself", M("PR 174", "story · waiting 40 min"), btn="Approve"),
         row(None, "Merge the share grants export", M("PR 189", "green · changes live data · waiting 2 h"), btn="Merge"),
         row(None, "Keep or drop the idea: US estate tax", M("#131", "idea · waiting 1 day"), btn="Decide")]
FRESH = '<span class="canvas-meta">Updated 2 min ago, after PR 183 merged</span>'
ANSWER = f'<div class="goal-title"><h2>3 things need you</h2></div><p class="canvas-sub">The rest is moving. {FRESH}</p>'
S_NEEDS = '<div class="canvas-list">' + "".join(NEEDS) + '</div>'

STATS = ('<div class="canvas-stats"><div role="link"><span class="canvas-label">Stuck</span><span class="v">3</span></div>'
         '<div role="link"><span class="canvas-label">Moving</span><span class="v">5</span></div>'
         '</div>')
STUCK = [row("claude", "See what you spent at the same place before", M("PR 188", "1 check red"), "Fixing", "warn"),
         row("claude", "Weekly review panel", M("#39", "nothing for 2 days"), "Quiet", "warn"),
         row("sunny", "Sunny's own sign-in, part 2", M("#142", "nothing for 1 day"), "Quiet", "warn")]
MOV = [row("claude", "Sort movements, part 1b", M("PR 184", "CI running")),
       row("claude", "Share grants: the export's average price", M("PR 190", "green, merges itself")),
       row("claude", "Transfer to your own Excellence account", M("#168", "Sunny replied 25 min ago")),
       row("grok", "Say when unsorted investments hide a suggestion", M("#123", "asked 3 h ago")),
       row("sunny", "27 Cal bank payments match no statement", M("#176", "asked 1 h ago"))]
WORK = STATS + '<div class="canvas-list">' + "".join(STUCK) + "".join(MOV) + '</div>'
WORK_WHO = '<div class="canvas-list">' + "".join(MOV) + '</div>'
WORK_STUCK = STATS + '<div class="canvas-list">' + "".join(STUCK) + "".join(MOV[:2]) + '</div>'


def epic(num, name, d, p, t):
    tot = d + p + t
    return (f'<div class="ledger-row"><span class="grow"><span class="sm">{E(name)}</span><br>'
            f'<span class="canvas-meta"><span class="mono">{num}</span> · {d} of {tot} done · {p} in progress</span>'
            f'<span class="alloc-bar" role="img" aria-label="{d} of {tot} done, {p} in progress, {t} to do">'
            f'<span class="alloc-seg acc" style="flex:{d}"></span><span class="alloc-seg ink" style="flex:{p}"></span>'
            f'<span class="alloc-seg slate" style="flex:{t}"></span></span></span></div>')


EPICS = ('<div class="canvas-list">' + epic("#58", "The everyday Sunup app", 23, 2, 1)
         + epic("#32", "Investments", 9, 3, 6) + epic("#80", "Agent tools", 6, 2, 3) + '</div>')
MERGED = ('<div class="canvas-list">'
          + row(None, "Sort movements, part 1a", M("PR 183", "today 14:20"))
          + row(None, "How to ask Sunny for live-data work", M("PR 182", "today 13:18"))
          + row(None, "Dollar rate from the Bank of Israel", M("PR 177", "today 12:40"))
          + '<div class="ledger-row" role="link"><span class="grow sm">All 14 this week</span>'
            '<svg class="i sm" aria-hidden="true"><use href="#i-right"/></svg></div></div>')
VERSION = '<div class="canvas-list"><div class="ledger-row"><span class="grow sm">Phone app</span><span class="mono sm">0.1.8</span></div></div>'
THERE = EPICS + '<div class="canvas-label">Merged lately</div>' + MERGED + VERSION

SEC_NEEDS = '<div class="screen-section">' + ANSWER + S_NEEDS + '</div>'


def SEC_WORK(body):
    return sec("The work", "Stuck first, then what's moving. The mark says who has it next.", body)


SEC_THERE = sec("Getting there", "", THERE)


def phone(body, h=844):
    return ('<div class="steps row"><div class="frame phone ledger-phone" style="height:%dpx">'
            '<div class="phone-scroll" style="position:relative">'
            '<div class="status" aria-hidden="true"><span>9:41</span><span class="mono">5G · 94%%</span></div>'
            '<header class="phone-header"><div class="wordmark">Status</div><span class="canvas-meta">Sunup</span></header>'
            '<div class="phone-body canvas-phone"><div class="col" style="gap:var(--space-lg)">%s</div></div>'
            '</div></div></div>') % (h, body)


def desktop(body, h=940):
    return ('<div class="desktop-scroll" role="region" aria-label="Step 1 desktop: the whole page" tabindex="0">'
            '<div class="frame desktop" style="height:%dpx"><div class="pad col" style="gap:var(--space-lg)">%s</div></div></div>') % (h, body)


def step(n, frames, h3, p, checks, data_from=None):
    df = f' data-from="{E(data_from)}"' if data_from else ""
    ck = "".join(f'<span class="check" data-check="{c}">{c} {E(t)} · not started</span>' for c, t in checks)
    return (f'<section class="step"{df}>\n<div class="step-frames">{frames}</div>\n'
            f'<div class="cap"><span class="num">{n}</span><div><h3>{E(h3)}</h3><p>{p}</p><div class="checks">{ck}</div></div></div>\n</section>')


CK = {
    "H23.1": "The page opens on one line saying how many things need the owner, then those items, each with what it is, its number, how long it has waited and the one action it needs; with none it says Nothing needs you",
    "H23.2": "Every open item in The work shows who has it next with that actor's mark (Claude, Grok, Sunny), including issues whose last word is the owner's, Grok's or Sunny's with no Claude reply after it",
    "H23.3": "The work opens with counts of stuck and moving work, and lists a PR with a red check as Fixing",
    "H23.4": "Open work with no commit, comment or CI run for 24 hours is marked Quiet, and stuck items come before the rest",
    "H23.5": "Getting there lists the latest PRs merged in the last 7 days, newest first, with all of them one tap away, and the phone app's current version",
    "H23.6": "Each epic shows how many of its sub-issues are done and in progress, as numbers and a light bar",
    "H23.7": "The page says when it last changed and which event changed it, and warns that it may be behind when the last update is over an hour old while work is open",
    "H23.8": "Every issue, PR, label, assignment, comment, review, merge or CI-done event refreshes the page within about a minute with no AI calls, and a burst of events makes one refresh",
    "H23.9": "building and review are no longer labels, and needs you comes off by itself when the owner replies without the Claude Code footer",
    "H23.10": "A PR labelled ready squash-merges itself once every check is green and the branch is up to date, and the deploys that run after a merge still run",
    "H23.11": "The owner's own issue comments are relayed to open PRs that mention the issue, like Grok's and Sunny's",
}


def C(*ids):
    return [(i, CK[i]) for i in ids]


STALE = ('<div class="alert warn" role="status"><svg class="i sm" aria-hidden="true"><use href="#i-clock"/></svg>'
         '<div><b>Last update 3 h ago</b><br><span class="sm">Work is still open, so this page may be behind.</span></div></div>')
NONE = ('<div class="screen-section"><div class="goal-title"><h2>Nothing needs you</h2></div><p class="canvas-sub">5 things are moving, none stuck. '
        '<span class="canvas-meta">Updated 4 min ago, after PR 190 merged</span></p></div>')

ENGINE = """on: issues · issue_comment · pull_request · pull_request_review · workflow_run (completed)
concurrency: one at a time, newest wins

14:20:41  PR 183 merged          → read GitHub (1 GraphQL call) → work out status → write KV   23 s
14:20:44  issue #169 closed      → cancelled by the next run
14:20:47  PR 184 labelled ready  → one refresh for both                                        21 s

Labels kept by the Action:   needs you  removed when Itai replies without the footer
Labels retired:              building, review   (the page reads them from the PR)
Model calls:                 0"""
MERGE = """A thread's PR meets STANDARDS "Merging"   → it adds the label  ready
PR changes live data or secrets           → only Itai adds ready (D-95)

automerge.yml (off-the-shelf merge Action)
  waits for every check · updates the branch from main · squash-merges
  merges with MERGE_TOKEN, so the deploys that run on main still start"""
RELAY = """Itai comments on issue #150 (no Claude Code footer)
→ quoted on every open PR that mentions #150, which wakes the thread watching it

Sunny comments on issue #168, and no open PR mentions it
→ nothing to wake, so #168 shows in The work with Claude's mark (step 2)"""

s1 = step(1, phone(SEC_NEEDS + SEC_WORK(WORK))
          + desktop(SEC_NEEDS + '<div class="grid2" style="align-items:start; gap:var(--space-xl)">'
                    + SEC_WORK(WORK) + SEC_THERE + '</div>'),
          "Answer first: what needs you",
          "The page answers the one question Itai comes with: does anything need me? Its heading is the answer, \"3 things need you\", then the items, each a single action (S12): approve a story, merge a PR that changes live data (D-95), decide an idea. Each row opens its issue or PR. Below come The work, then Getting there, always in that order. The phone stacks the three; the desktop puts the answer and what needs you across the top and the other two side by side.",
          C("H23.1"), "Phone home screen › Status")
s2 = step(2, phone(SEC_WORK(WORK_WHO)), "Who has each piece of work",
          "The work is one list, not a group per agent. Each row starts with the mark of who has it next (S19): Claude's asterisk, Grok's and Sunny's sparkles. An issue where Sunny replied and no Claude thread answered (#168) is Claude's turn, so a missed reply can't hide.",
          C("H23.2"))
s3 = step(3, phone(SEC_WORK(WORK_STUCK)), "What's stuck comes first",
          "Two counts open The work: stuck and moving, each a tap to its rows. What merged lives once, under Getting there (S10). Only the exceptions get a word (S13): Fixing for a red check, Quiet after 24 hours with nothing (D-97). They sort to the top; work moving normally has no mark.",
          C("H23.3", "H23.4"))
s4 = step(4, phone(SEC_THERE), "Getting there",
          "The long view comes last: each epic with how much is done, the three latest merges with all 14 one tap away, and the phone app's version. The numbers lead and the bar is light, with no colour key to learn (S18).",
          C("H23.5", "H23.6"))
s5 = step(5, phone(NONE + sec("The work", "", '<div class="canvas-list">' + "".join(MOV[:3]) + '</div>'))
          + phone(STALE + SEC_NEEDS),
          "Nothing needs you, and when the page is behind",
          "With nothing waiting, the heading says \"Nothing needs you\" and the page goes straight to The work. If the last update is over an hour old while work is open (the home runner was off and the fallback failed), a quiet warning sits above the answer.",
          C("H23.7"))
s6 = step(6, '<div class="surface pad"><pre class="code">' + E(ENGINE) + '</pre></div>', "No one keeps it up to date",
          "The same Action runs on every GitHub event. It reads the facts, works out each item's place with plain rules and writes the result where the page reads it. Bursts collapse into one refresh. It runs on the home runners, falling back to GitHub's (D-98).",
          C("H23.8", "H23.9"))
s7 = step(7, '<div class="surface pad"><pre class="code">' + E(MERGE) + '</pre></div>', "Green PRs merge themselves",
          "Merging stops depending on a thread hearing that CI finished. The label is the decision and the Action does the waiting. Itai creates one fine-grained token for it when this part is built (D-96).",
          C("H23.10"))
s8 = step(8, '<div class="surface pad"><pre class="code">' + E(RELAY) + '</pre></div>', "Every reply reaches a thread",
          "The relay that already carries Grok's and Sunny's replies now also carries Itai's own. A reply with nowhere to go shows on the page as Claude's turn instead of being missed.",
          C("H23.11"))

needs="".join(f'<tr><td>{k}</td><td>{E(v)}</td><td><span class="chip">not started</span></td></tr>' for k,v in CK.items())

page=f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="kit:type" content="flow">
  <meta name="kit:preset" content="blueprint">
  <meta name="kit:status" content="for approval">
  <meta name="kit:version" content="2">
  <meta name="kit:epic" content="80">
  <meta name="kit:issues" content="185">
  <title>Flow · See where the project stands without asking</title>
  <style>/*KIT_CSS*/</style>
</head>
<body>
<!--KIT_ICONS-->
<header class="kit-bar">
  <a class="kit-name" href="kit.html">
    <svg class="sunup-mark sm brand-for-dark" aria-hidden="true"><use href="#sunup-mark-dark"/></svg>
    <svg class="sunup-mark sm brand-for-light" aria-hidden="true"><use href="#sunup-mark-light"/></svg>
    Sunup
  </a>
  <span class="chip line mono">flow 23</span>
  <span class="grow"></span>
  <div class="seg" role="group" aria-label="Desktop frame width">
    <button type="button" data-width-set="1280" aria-pressed="false">1280</button>
    <button type="button" data-width-set="full" aria-pressed="true">Full</button>
  </div>
  <div class="seg" role="group" aria-label="Preview theme">
    <button type="button" data-scheme="light dark" data-default-scheme aria-pressed="true">Auto</button>
    <button type="button" data-scheme="dark" aria-pressed="false">Dark</button>
    <button type="button" data-scheme="light" aria-pressed="false">Light</button>
  </div>
</header>

<main class="page flow-page">
  <div class="flow-head">
    <h1>Flow · See where the project stands without asking</h1>
    <span class="grow"></span>
    <span class="chip line mono">flow 23 · v2</span>
    <span class="chip warn">for approval</span>
  </div>
  <p class="story"><b>As an owner,</b> I want one page that always shows where the project stands: what's waiting on me, on Grok, on Sunny and on Claude, what's being built, what's ready, what has gone quiet and what merged. It updates itself on every GitHub change, with no AI and no one asking. Green PRs merge themselves, and an answer left on an issue always reaches someone, so I stop being the messenger.</p>
  <ul class="roles">
    <li><b>Owner (Itai)</b> opens the page instead of asking; adds ready to PRs that change live data.</li>
    <li><b>Claude threads</b> add ready when a PR meets the merge bar, and name the issue in every PR.</li>
    <li><b>Grok and Sunny</b> show up by what's assigned to them and by their replies.</li>
  </ul>
  <p class="lede xs mute">Drawn phone first at 390×844, with the whole page at 1280 on desktop. The rows are an example from the Dec 3 project; the page itself reads them live. The tool lives in its own repo, project-status-sync, and Sunup is its first user (D-92).</p>

  <div class="ops" id="decisions">
    <div class="ops-tile"><div class="k">Where</div><div class="v">Its own site behind the storybook's sign-in, linked from the storybook (D-94)</div></div>
    <div class="ops-tile"><div class="k">When</div><div class="v">On every GitHub event, never on a schedule</div></div>
    <div class="ops-tile"><div class="k">Cost</div><div class="v">No AI calls; under a minute of runner time per event</div></div>
    <div class="ops-tile"><div class="k">Truth</div><div class="v">GitHub itself; labels only for what GitHub can't tell (needs you, story)</div></div>
  </div>

  <section class="module" id="architecture">
    <h2 class="sec-hd">How it fits</h2>
    <p>One reusable Action in project-status-sync does three jobs on every event. Sunup's workflow calls it with Sunup's settings file.</p>
<pre class="code">GitHub event ─▶ project-status-sync Action (in Sunup's workflow, on the home runner)
                 ├─ read: issues, PRs, checks, sub-issues, assignees, last comments (1 GraphQL call)
                 ├─ derive: each item's place (pure rules, no AI)
                 ├─ write: the Status to Cloudflare KV          ─▶ Status site (Worker + Access) ─▶ Itai's phone
                 ├─ labels: take off needs you after Itai's reply
                 └─ relay: Itai's, Grok's and Sunny's issue replies ─▶ open PRs ─▶ the Claude thread watching
automerge.yml (off-the-shelf) ─ ready label + green checks ─▶ squash merge ─▶ deploys run as usual</pre>
  </section>

  <section class="module" id="data-model">
    <h2 class="sec-hd">Data model</h2>
<pre class="model">
*Status | one snapshot · made after an event | 0,1
Item | an open issue or PR · waiting on · state | 1,0
Epic | sub-issues counted | 1,1
Merged PR | last 7 days | 1,2
Status -> Item : lists
Status -> Epic : shows progress of
Status -> Merged PR : lists
Epic -> Item : holds
</pre>
    <table class="tbl">
      <thead><tr><th scope="col">Thing</th><th scope="col">What it holds</th><th scope="col">Rule</th></tr></thead>
      <tbody>
        <tr><td>Status</td><td>Every group on the page, the app version, when it was made and the event that caused it</td><td>Each refresh replaces the last; GitHub keeps the history</td></tr>
        <tr><td>Item</td><td>Number, title, epic, waiting on (owner, Grok, Sunny, Claude or no one), state (story, building, fixing, ready, quiet), last activity</td><td>Worked out from GitHub on every refresh, never stored by hand</td></tr>
        <tr><td>Epic</td><td>Done, in progress and to do</td><td>Done = closed; in progress = has an open PR; the rest to do</td></tr>
        <tr><td>Merged PR</td><td>Number, title, when</td><td>Last 7 days, newest first</td></tr>
      </tbody>
    </table>
    <p class="xs mute">Stored as one JSON value, key status, in a KV namespace bound to the Status Worker.</p>
  </section>

  <section class="module" id="edges">
    <h2 class="sec-hd">Edge cases</h2>
    <table class="tbl">
      <thead><tr><th scope="col">When</th><th scope="col">What happens</th></tr></thead>
      <tbody>
        <tr><td>The home PC is off</td><td>The run falls back to GitHub's runners; if that fails too, step 6's warning shows after an hour</td></tr>
        <tr><td>A burst of 20 events after a merge</td><td>Runs cancel each other; the newest writes once</td></tr>
        <tr><td>A PR names no issue</td><td>It still shows under Moving, without an epic; STANDARDS asks every PR to name its issue</td></tr>
        <tr><td>An item is both needs you and assigned to Grok</td><td>It shows once, under Waiting on you</td></tr>
        <tr><td>A comment from itaibenamram with the Claude Code footer</td><td>Counts as Claude, not Itai: it doesn't clear needs you and isn't relayed as his</td></tr>
        <tr><td>A ready PR goes red after a push</td><td>It waits; it merges when green again, or a thread takes ready off</td></tr>
      </tbody>
    </table>
  </section>

  <section class="module" id="code-hygiene">
    <h2 class="sec-hd">Code hygiene</h2>
    <p>Per Sunup's STANDARDS: Python with uv for tooling, a pure core with I/O at the edges, pytest, tests against real local backends and no mocks; TypeScript for the Worker with vitest in the Workers runtime. Nothing in project-status-sync names Sunup: people, agents and epics come from the settings file.</p>
<pre class="code">itaibenamram/project-status-sync (NEW repo)
  action.yml                       the reusable Action (uses: itaibenamram/project-status-sync@v1)
  src/status_sync/derive.py        pure: GitHub facts → Status (every rule in steps 1–6)
  src/status_sync/github.py        one GraphQL read
  src/status_sync/publish.py       write the Status to Cloudflare KV
  src/status_sync/labels.py        take needs you off after the owner's reply
  src/status_sync/relay.py         quote replies onto open PRs (replaces Sunup's agent-bridge)
  src/status_sync/cli.py           entrypoint
  page/                            Worker: / and /status.json from KV, behind Cloudflare Access
  README.md                        setup for any repo, the settings file, the one owner step

itaibenamram/Personal-finance
  .github/status-sync.yml          NEW  Sunup's settings: owner, Grok, Sunny, Claude's footer, epics, app version file
  .github/workflows/status-sync.yml NEW runs the Action on events, CI_RUNNER with hosted fallback
  .github/workflows/automerge.yml  NEW  off-the-shelf merge Action, label ready, squash
  .github/workflows/agent-bridge.yml REMOVED  moved into the Action's relay
  STANDARDS.md                     Asking Itai and Merging: labels, ready, every PR names its issue
  kit (storybook)                  a link to the Status site</pre>
    <p>Migration: no schema change; one new KV namespace. Labels building and review are deleted from the repo.</p>
    <p>Tests, by check:</p>
    <ul>
      <li>H23.1 to H23.7: <span class="mono">tests/test_derive.py</span>, one test per rule, from recorded GitHub answers (data files, not mocks); the Worker's <span class="mono">page.test.ts</span> renders a Status and the stale warning; screenshots of the live page on phone and desktop.</li>
      <li>H23.8: <span class="mono">tests/test_publish.py</span> against local Miniflare KV; the workflow's run log shows one refresh for a burst and no model calls.</li>
      <li>H23.9: <span class="mono">tests/test_labels.py</span> footer and no-footer comments.</li>
      <li>H23.10: a test PR labelled ready merges after green, and the storybook deploy runs after it.</li>
      <li>H23.11: <span class="mono">tests/test_relay.py</span> who is relayed and who isn't; a live test comment on a test issue.</li>
    </ul>
  </section>

  <section class="module" id="left-out">
    <h2 class="sec-hd">Left out</h2>
    <ul>
      <li>The GitHub Projects board: it keeps its built-in automations and nothing writes to it.</li>
      <li>Phone notifications when something new waits on you; the coordinator's ping covers this for now.</li>
      <li>History or charts of how status changed over time.</li>
      <li>Anything that needs an AI model to decide a status.</li>
    </ul>
  </section>

  <h2 class="sec-hd">Screens</h2>
  <div class="steps">
{s1}
{s2}
{s3}
{s4}
{s5}
{s6}
{s7}
{s8}
  </div>

  <h2 class="sec-hd">What it needs</h2>
  <table class="needs">
    <thead><tr><th scope="col">Check</th><th scope="col">What the screen shows</th><th scope="col">Today</th></tr></thead>
    <tbody>{needs}</tbody>
  </table>

  <section id="changed">
    <h2 class="sec-hd">Changed</h2>
    <table class="tbl">
      <thead><tr><th scope="col">Was (v1)</th><th scope="col">Now (v2)</th><th scope="col">Why</th></tr></thead>
      <tbody>
        <tr><td>Seven groups of equal weight (Waiting on you, on Grok, on Sunny, on Claude, Moving, Gone quiet, Merged lately) and epics, one after another</td><td>Three sections in one order: an answer line and Needs you, then The work, then Getting there</td><td>"Not clear at all. sections need to be clearer. what's the story we're telling here?" (Itai, Dec 3, on step 1)</td></tr>
        <tr><td>No lead: the page opened on a small "Updated" line and the first group</td><td>The page opens on one line, "3 things need you", then those items, each with its one action</td><td>"where should the eyes go first? what's the visual hierarchy here?" (Itai, Dec 3)</td></tr>
        <tr><td>A group per agent</td><td>One list of the work, each row starting with the mark of who has it next (S19)</td><td>Fewer sections to scan; who has it is a fact of each row, not a section</td></tr>
        <tr><td>Moving and Gone quiet as separate groups, a state chip on every PR</td><td>Counts of stuck, moving and merged this week, stuck rows first, a word only on Fixing and Quiet (S13)</td><td>Mark the exception, not the rule</td></tr>
        <tr><td>Nine steps</td><td>Eight: the empty state and the stale warning share a step; steps 2 to 4 follow the page's three sections</td><td>One step per idea (S25)</td></tr>
      </tbody>
    </table>
  </section>

  <section id="decided">
    <h2 class="sec-hd">Decided</h2>
    <ol class="decided">
      <li><b>D-92</b> The status tool is its own product in a private repo, project-status-sync, used by Sunup the way Kitflow is.</li>
      <li><b>D-94</b> The page is its own site behind the same Cloudflare Access sign-in as the storybook, saved to the phone's home screen and linked from the storybook; the Project status artifact retires.</li>
      <li><b>D-95</b> Any thread may add ready to a PR that meets STANDARDS "Merging"; a PR that changes production data or secrets waits for Itai to add ready himself.</li>
      <li><b>D-96</b> Itai creates a fine-grained MERGE_TOKEN (this repo, Contents and Pull requests read and write) when auto-merge is built.</li>
      <li><b>D-97</b> Work is quiet after 24 hours with no commit, comment or CI run.</li>
      <li><b>D-98</b> Refreshes run on the home runners and fall back to GitHub's.</li>
    </ol>
  </section>

  <section id="open">
    <h2 class="sec-hd">Open for you</h2>
    <ol class="open-q">
      <li>Approve this flow, or mark changes on it.</li>
    </ol>
  </section>
</main>
</body>
</html>
'''
open('/home/user/pf/kit/src/flow-status-sync.html','w').write(page)
rows="".join(f'| {k} | {v} | not started | flow-status-sync |  |  |\n' for k,v in CK.items())
pass
