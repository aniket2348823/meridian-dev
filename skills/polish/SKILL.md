---
name: polish
description: "Final refinement pass on a finished interface: spacing, alignment, typography, interaction states. Use when asked to polish, finish, or ship it."
license: Apache-2.0 (adapted from pbakaus/impeccable, reference/polish.md v4.9.1)
---

# Polish

The last pass before shipping. The difference between good and great is invisible detail: correct optical spacing, every interaction state, motion that communicates, and nothing broken at the edges.

Polish is **refinement, never concealed redesign.** Preserve the incumbent visual world, content, behavior, and everything outside scope. If the concept itself is wrong, say so and recommend a redesign or `bolder` instead of smuggling in a replacement.

A clean automated scan is defect evidence, not proof of quality. Inspect the rendered result and walk the real interaction path.

## 0. Gate: is it polishable?

Confirm before touching anything:

- The path is functionally complete. Polishing something that does not work is wasted work.
- The quality bar is known (MVP, internal tool, flagship).
- Time available is known, so functional fixes ship before cosmetic ones.
- Known gaps are marked and preserved, not silently "fixed".
- If a prior critique exists, verify it targets the current revision. Stale findings are leads to recheck, not a live defect list.

If the flow itself is wrong, stop: polish cannot rescue a misshapen flow.

## 1. Establish the system

Read the project's design tokens, shared components, and two neighboring flows. If no formal system exists, derive the implicit one (spacing scale, radii, type sizes, color roles) and hold it.

Classify every drift before fixing it:

| Drift | Fix at this level |
| --- | --- |
| **Missing token** | Add the reusable value to the system |
| **One-off implementation** | Replace with the existing shared component or pattern |
| **Conceptual mismatch** | Align the flow, IA, or hierarchy with comparable areas |
| **Local defect** | Correct the implementation only |

Fix the cause at the narrowest correct level. Ask once when a binding principle cannot be inferred.

## 2. Gather evidence

Use the feature yourself. Web: 1440, 1024, 768, 390, plus 320 for overflow and 200% zoom for reflow. Native: shipped device classes on simulator or hardware. Record:

- what states exist and which are missing;
- real content lengths, long names, empty lists, huge numbers;
- input methods (mouse, keyboard, touch, screen reader);
- console errors, layout shift, and interaction latency.

Screenshots beat memory. Look at the rendered page before and after each batch of fixes.

## 3. Triage, in this order

1. Broken or blocked tasks, data loss, misleading state, inaccessible paths.
2. Missing loading, empty, error, success, disabled, and permission states.
3. Flow, hierarchy, responsive, and design-system drift.
4. Visual and motion inconsistency.
5. Code and asset cleanup.

Never perfect one corner while the rest sits below the same bar. Finish the whole path at one quality level, then raise the level.

## 4. Polish the path

### Flow and hierarchy

- Match neighboring mental models: terminology, disclosure, routing, save behavior, optimistic vs pessimistic updates.
- Make the primary task and current state obvious without flattening everything to equal weight.
- Connect arrival, transition, empty, and recovery paths instead of leaving isolated screens.
- One primary action per view. Secondary actions are quieter. Tertiary actions live in a menu.

### Layout and type

- Align to the spacing scale. No 13px gaps in a 4/8 rhythm.
- Fix optical alignment, not just mathematical: icons shift, optical text inset, concentric radii (`outer = inner + padding`).
- Group related content tightly, separate distinct groups generously.
- Keep same-role type consistent: one scale, one measure (<80 characters), deliberate weights.
- Use `tabular-nums` for numbers that change or align in columns.
- Test wrapping, localization expansion (30–40% longer strings), zoom, and font fallback.

### Color, imagery, icons

- Semantic tokens only. The same meaning keeps the same color in every state and theme.
- Verify text contrast ≥ 4.5:1 (≥ 3:1 for large text) and control/focus contrast ≥ 3:1 in every state.
- Color is never the only carrier of meaning: pair it with text, icon, or shape.
- One icon family, one stroke weight, one size token per hierarchy level. No emoji as structural icons.
- Images have intrinsic dimensions or aspect-ratio boxes; no layout shift, real alt text.

### Interaction and state

Every control needs: default, hover, focus-visible, active, disabled, loading, error, success.

- Visible keyboard focus everywhere. Never `outline: none` without a replacement.
- Logical tab order; no keyboard traps; modals restore focus and close on Escape.
- Touch targets ≥ 44×44 px, with spacing between adjacent targets.
- Hover styles gated behind `@media (hover: hover) and (pointer: fine)`.
- Gate every async action with a disabled/loading state; confirm success near the action.

### Motion

- Motion answers an action or explains a change. Decorative motion on frequent actions is noise.
- Animate only `transform` and `opacity`. Never `width`, `height`, `top`, `left`, `margin`.
- `transition: all` is a defect. Name the properties.
- Enter = `ease-out`; on-screen movement = `ease-in-out`; hover/color = `ease`. Use a strong custom curve, e.g. `cubic-bezier(0.23, 1, 0.32, 1)`.
- UI durations 150–250 ms; press feedback 100–160 ms; modals/drawers up to 500 ms. Exit faster than enter.
- Pressable elements get `:active { transform: scale(0.97) }`. Nothing enters from `scale(0)`; start at 0.95 + opacity.
- Prefer transitions over keyframes for interruptible UI; stagger 30–80 ms, never blocking input.
- Honor `prefers-reduced-motion: reduce`: remove movement, keep opacity/color.

### Content and code

- Consistent terminology, capitalization, punctuation. Buttons name the outcome ("Save changes", not "Submit") and the toast repeats that vocabulary.
- Errors say what happened and what to do, inline, without wiping input.
- Empty states are an invitation to act, not a mood.
- Delete debug output, dead code, unused styles, duplicate tokens, and polish-created duplication.
- Promote genuinely reusable values to tokens; do not invent abstraction for one exception.

## 5. Verify, then ship

Walk the whole path again with mouse, keyboard, and touch.

| Check | Pass condition |
| --- | --- |
| Viewports | 390 / 768 / 1024 / 1440 render without horizontal scroll or clipped content |
| Zoom | 200% keeps content and actions usable |
| States | Loading, empty, error, success, disabled, long-content all designed |
| Keyboard | Full flow completes; focus always visible; order matches visual order |
| Contrast | Text 4.5:1, large text 3:1, controls and focus 3:1 |
| Semantics | Headings in order, landmarks present, controls have accessible names |
| Motion | Reduced-motion respected; no jank; no `transition: all` |
| Console | No errors or unhandled rejections |
| Copy | Same term for the same thing across the flow |
| Diff | Only intended changes; no churn, no leftovers |

Run the project's QA commands on the permitted host. Fix real defects; document only narrow intentional exceptions.

Finish with the source diff as the final review: remove accidental churn, orphaned code, redundant values, and temporary artifacts. Ship only when the feature is functionally complete and uniformly finished.

## Output format

Report concisely:

```markdown
## Verdict
<ship / fix-then-ship / stop and redesign>

## Findings
| # | Area | Issue | Fix | Severity |
|---|------|-------|-----|----------|
| 1 | state | Save has no loading state, double-submit possible | disable + spinner on submit | P1 |

## Fixed
- <what changed and why, one line each>

## Left intentionally
- <narrow exceptions and their reason>
```

Do not pad the report with praise. State the bar, the defects, and what was done.
