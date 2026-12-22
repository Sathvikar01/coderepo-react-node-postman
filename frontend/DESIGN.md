# Tracer UI — "Trace rail"

Tracer is an HTTP workspace for API engineers. It sends requests, records every
execution as evidence, and checks whether a change is safe. The UI has one job:
make the path from **request → response → evidence → verdict** easy to follow
and easy to trust.

## Principles

1. **Ink on paper.** Cool paper canvas, white work sheets, navy ink. Color is
   for state only (2xx/4xx/5xx, verdicts, focus). No decorative gradients,
   glows or tinted cards.
2. **One thread.** The workbench draws a vertical trace line through Request,
   Response and Evidence. Its nodes show state. This is the signature; nothing
   else competes with it.
3. **One bold mark.** The verdict stamp (`<Verdict>`) is the only loud
   element. Backend states (`VERIFIED`, `BLOCKED`, `STALE`, …) are shown
   exactly as the backend states them. The UI never invents a verdict.
4. **Hairlines, not cards.** Group with space and 1px rules (`.rows`,
   `.panel`, `.table-wrap`). Do not chop content into rows of identical rounded
   cards with shadows. Shadows are for overlays and menus only.
5. **Dense but calm.** 14px body, 13px data, 32px controls (44px on touch).
   Left-aligned text. Line length under 75 characters for prose.
6. **Plain words.** Sentence case. Buttons are a verb + object ("Save request",
   "Run collection"). The same action keeps the same name in the button, the
   toast and the menu. Errors say what happened and what to do next. Empty
   states invite the next action.

## Tokens (`src/styles/tokens.css`)

Use only semantic tokens. Never write raw hex values in feature CSS.

| Token | Use |
| --- | --- |
| `--paper`, `--paper-deep` | App canvas, wells, rail |
| `--sheet`, `--sheet-raised`, `--sheet-hover`, `--sheet-selected` | Work surfaces, overlays, hover, selection |
| `--ink`, `--ink-soft`, `--ink-faint`, `--ink-inverse` | Text levels, primary button fill |
| `--rule`, `--rule-strong` | Hairlines, control borders |
| `--signal`, `--signal-soft`, `--signal-ink` | Focus, selection, links, info |
| `--ok`, `--warn`, `--fail` (+ `-soft`) | Status and verdict tones |
| `--method-*`, `--code-*` | HTTP methods, JSON syntax colors |
| `--space-1..12` | 4px grid |
| `--radius-stamp/control/panel/overlay` | 2 / 6 / 8 / 12 px, by hierarchy |
| `--ease-out`, `--ease-drawer`, `--dur-*` | Motion |

Both themes (`data-theme="light"|"dark"` on `<html>`) must stay correct. Check
contrast in both.

## Type

- UI: **Instrument Sans** (variable). Weights: 420 body, 520 medium, 620
  semibold. Condensed width (`font-stretch: 78%`) only inside the verdict stamp.
- Code and HTTP data: **IBM Plex Mono**. Use mono only for real data: URLs,
  headers, bodies, JSON, IDs, hashes, cURL. Never for labels or UI chrome.
- Numbers in UI (durations, sizes, counts): add `.num` (tabular figures).
- No all-caps labels and no eyebrow text above headings. HTTP methods and
  backend state words are data and keep their case.
- Do not join metadata with middle dots (`A · B · C`). Use separate cells, a
  `.facts` list or spacing.

## Icons

`lucide-react`. Sizes: 14 (dense rows), 16 (controls), 18–20 (rail, headers).
`strokeWidth={1.75}`. Decorative icons get `aria-hidden="true"` (lucide adds it).
Icon-only buttons always use `<IconButton label="…">`.

## Primitives (`src/shared/ui`, import from `../../shared/ui/index.js`)

| Component | Notes |
| --- | --- |
| `Button` | `variant`: primary (one per surface) / secondary / ghost / danger. `size`: sm / md / lg. `icon`, `iconEnd` take a lucide component. `pending` shows a spinner and disables. |
| `IconButton` | `icon`, `label` (required), `variant`, `size`. |
| `Kbd` | Shortcut hint. |
| `Dialog` | Centered modal for short tasks. `size`: sm / md / lg / xl. |
| `Sheet` | Right-side full-height overlay for deep work. `size`: md / lg / xl. |
| `FullscreenView` | Whole-viewport reader (docs, product guide). |
| `DialogHeader` | `title`, `description`, `meta`, `actions`, `icon`. Adds the close button. |
| `DialogBody` | Scrolling body. `flush` removes padding. |
| `DialogFooter` | Actions right, primary last. `start` slot for status text. |
| `ConfirmDialog` | Destructive confirmations. Name the object and the result. |
| `Tabs`, `TabList`, `Tab`, `TabPanel` | WAI-ARIA tabs. `Tab` has `count`. `TabList` has `end` slot. |
| `SegmentedControl` | 2–5 exclusive options shown together (radio group). |
| `Field` | Visible label, `hint`, `error`, `optional`. Wraps exactly one control. |
| `TextInput`, `TextArea` | `code` prop for monospace data entry. `size` sm/md. |
| `Select` | Native select. `options` = `[{ value, label }]` or children. |
| `SearchInput` | Filter boxes. Needs `label`. |
| `Checkbox`, `Switch` | Switch applies at once; checkbox is part of a form. |
| `Menu` | Overflow / action menus. `items` = `[{ label, icon, onSelect, tone: "danger", disabled, hint }, { separator: true }]`. Children make a text trigger. |
| `Notice` | Inline message. `tone`: info / ok / warn / fail / neutral. `title`, `action`. No side stripes. |
| `EmptyState` | `icon`, `title`, children (one sentence), `action`. `size` sm / md. |
| `Skeleton`, `Spinner` | Loading. Skeleton reserves final height. |
| `Badge` | Short tone label: counts, roles. Not for actions. |
| `Verdict` | The stamp. `state` = backend word. `size` sm / md / lg. |
| `MethodTag`, `StatusCode` | HTTP method; status code + reason, toned by class. |
| `CodeBlock`, `CopyButton` | Read-only code with optional copy. |

Shared CSS helpers in `src/styles/ui.css`: `.stack` (grid gap, set `--gap`),
`.row`, `.row--wrap`, `.row--between`, `.spacer`, `.section-title`,
`.section-lede`, `.facts` (`<dl>` key/value grid), `.table-wrap` + `.table`,
`.rows` (hairline-divided list), `.panel` (quiet bordered region), `.muted`,
`.num`, `.code`, `.sr-only`.

Navigator panel helpers (left panel content, `src/styles/shell.css`):
`.navpanel` (column, fills height), `.navpanel__header` (title row, 48px),
`.navpanel__title`, `.navpanel__actions`, `.navpanel__tools` (search/filter
row), `.navpanel__body` (scrolls), `.navpanel__footer`.
List rows inside panels: `.navrow` (40px, hover `--sheet-hover`, selected
`[aria-current="true"]` or `.is-selected` → `--sheet-selected`),
`.navrow__main`, `.navrow__title`, `.navrow__meta`, `.navrow__actions`
(revealed on hover/focus-within, always visible on touch).

## Surfaces: which overlay to use

| Surface | Kind |
| --- | --- |
| Confirm, rename, new collection/folder, save request, create workspace | `Dialog sm` |
| Import, Local runtime, Example editor, Code snippet | `Dialog md/lg` |
| Environments, Versions, Workspace members/activity | `Sheet md` |
| Flight Recorder (Passport/Compare/Minimize/Capsule), Investigation, Why?, Verification proof, Change safety, Collection runner | `Sheet lg` (or `xl`) |
| Generated docs, Product guide | `FullscreenView` |

All overlays build on `shared/components/Modal.jsx` (native `<dialog>`, focus
return, one Escape closes only the top overlay). Do not build another modal.

## States every surface handles

Loading (Skeleton or Spinner in place), empty (EmptyState with the next
action), error (Notice tone fail with a retry action where possible),
permission (read-only: disable writes and say why once), success (toast or
in-place confirmation, using the same verb as the button).

## Motion

- Press: `transform: scale(0.97)` 120ms (built into `.btn`).
- Hover: color/background only, 160ms, gated by `(hover: hover)`.
- Overlays: dialog 220ms ease-out from `translateY(6px) scale(.98)`; sheet
  320ms drawer curve from `translateX(32px)`. Menus 160ms.
- Never animate width/height/top/left. Never animate keyboard-driven actions.
- `prefers-reduced-motion` stops movement (handled in `base.css`).

## Responsive

Breakpoints: 1100 (navigator becomes a drawer), 768 (rail becomes a bottom
bar, panes stack), 480 (phone). Everything must work at 1440, 1024, 768, 390
and 320 with no horizontal page scroll. Tables scroll inside `.table-wrap`.
Toolbars wrap. Touch targets are 44px on coarse pointers (tokens handle this
for primitives; feature CSS must not set smaller fixed heights).

### Scrolling

- One scroll bar for one thing. In the response only the content of the open
  tab scrolls; the status, the tabs and the tools stay in place.
- A wheel over a fixed row must not feel dead: `passWheel` sends it to the
  content below.
- At 767px wide or 560px high and below, the whole page scrolls instead and no
  box inside it traps the wheel.
- A control that turns something on or off must not move other controls.

### Panes

- The request pane gets more room before the first response (60%), the response
  after it (60%). A size that the user drags wins, and Enter on the splitter
  resets it. The sidebar has the same behavior (240 to 520px).

## Accessibility

- The sidebar tree is one Tab stop. Arrow keys, Home and End move inside it,
  Left and Right close and open, and Alt+Up and Alt+Down move the row. Every
  drag action has a key and a menu item.
- After a command from the palette, the focus goes to the thing it opened.
- After an error, the focus goes to the field that needs work.

Visible focus on every control (`:focus-visible`). Labels on every input.
Icon-only buttons named. Live regions for async results (`role="status"`).
Headings in order inside each overlay (overlay title is `h2`, sections `h3`).
Contrast 4.5:1 for text in both themes.

## File conventions

- Each feature owns one stylesheet next to its components, named
  `<feature>.css`, imported from `src/styles/index.css`. Prefix every class
  with a short feature block name (BEM-ish: `.runner__row`). Never style
  another feature's classes or bare elements globally.
- Keep component names, exports and props that `App.jsx` uses. Keep all
  `*.js` model/api files as they are.
- Stable hooks for browser tests: `data-testid` on key elements (named in the
  feature brief).
