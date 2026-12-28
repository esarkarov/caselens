---
name: react-component-design
description: Design React components, hooks and state ownership in the web app and renderer. Use when creating or splitting a component or deciding where state lives.
---

# React component design

## Purpose

Components that are easy to read, test and change, with one owner for each piece of state.

## When to use

A new component or hook, a component that grew too many props, shared UI, forms, or an accessibility question.

## Workflow

1. Say what the component shows, what it owns and what it asks its parent for.
2. Place each state: URL for shareable view state, TanStack Query for server data, the renderer store for surface state, local state for the rest.
3. Derive during render. Use an effect only to synchronize with something outside React.
4. Prefer composition and explicit variants to growing sets of boolean props.
5. Give controls a name, a keyboard path and visible focus; announce changes that matter.
6. Test what a user sees and does (`testing-strategy`).

## CaseLens conventions

- Kebab-case files and PascalCase component exports. In the web app components go in the feature's `components/`, and hooks, query hooks included, in `hooks/` as `use-<x>.ts` ([standard](../../../docs/architecture/frontend/folder-and-coding-standard.md)). Older hooks still stand at feature roots; don't copy that, and don't move them outside an approved batch.
- No shared component or hook before a second consumer. A feature's own folder needs one real file.
- Atomic Design only in `shared/ui/`, and only where it adds clarity.
- No blanket `memo`, `useMemo` or `useCallback`.
- In `packages/renderer`, model text is only a React text child, classes come from enumerated tokens, and props or events of catalog components are frozen ([ADR 0008](../../../docs/adr/0008-generative-ui-runtime.md), `gate-a-review`).
- Every animation, transition and duration class carries `motion-safe:` (`tests/repo/src/motion-safe.test.ts`), and nothing is told by motion alone.
- A field for a person's own data names its `autoComplete` value. Where the browser must not fill it in, set `autoComplete="off"` on purpose.
- Compound components with a context interface only when real variants exist, not in anticipation.
- A new library (URL-state helpers, list virtualization, form or motion libraries) is a dependency decision; [ADR 0009](../../../docs/adr/0009-frontend-stack.md) lists the rejected and deferred ones.

## Common mistakes

- Copying server data into local state.
- An effect that only computes a value from props.
- A generic component with a configuration object and one use.
- `div` with a click handler instead of a button or link.

## Deliverables

Component and state ownership, tests, accessibility notes and anything not checked in a browser.

## Official documentation

[You might not need an effect](https://react.dev/learn/you-might-not-need-an-effect), [Sharing state](https://react.dev/learn/sharing-state-between-components), [ARIA authoring practices](https://www.w3.org/WAI/ARIA/apg/).
