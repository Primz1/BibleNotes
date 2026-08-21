---
name: church-notes-ux
description: >-
  Church Notes Expo app UX conventions: ActionSheet menus, theme toggle,
  note list actions, InkSpinner loading, and on-brand tokens. Use when
  editing Notes/Bible/Search UI, menus, headers, loading states, theme,
  or note list/editor actions in this repo.
---

# Church Notes UX

Stay intuitive. Match existing patterns; don’t invent chrome.

## Menus

- Use `ActionSheet` (`src/components/ActionSheet.tsx`) for menus — **not** system `Alert` (grey Android dialogs).
- Soft scrim + tap-outside dismiss (already built into ActionSheet / PromptSheet).
- Short text prompts (Rename): use `PromptSheet` (`src/components/PromptSheet.tsx`).

## Headers

- Put `ThemeToggle` on major screens (Notes home, note editor, Bible), sized with `headerIcon` from `useLayoutScale`.
- Theme preference must persist via settings store + AsyncStorage (`hydrateTheme` on launch).

## Note list ⋯ actions

Canonical set (⋯ / long-press) — don’t clutter with obscure options:

1. Favorite / Remove favorite
2. Rename
3. Move to folder
4. Duplicate
5. Delete (destructive, confirm sheet)

Store helpers: `toggleFavorite`, `renameNote`, `moveNote`, `duplicateNote`, `deleteNote` in `src/features/notes/store.ts`.

## Loading

- Primary empty waits: centered `InkSpinner` (`src/components/InkSpinner.tsx`) — notes list while `loading`, note editor open, Bible chapter load.
- Transcription already uses `TranscriptionProgress` — leave it unless broken.
- Prefer InkSpinner / soft progress over raw `ActivityIndicator` where easy.

## Visual language

- Don’t invent purple/generic AI chrome — match `src/theme/tokens.ts` (warm paper/ink, accent red).
- Keep tab bar icon sizes as-is (do not enlarge Notes/Bible/Search tab icons).
- Header icons on Notes may stay slightly larger; ThemeToggle uses `headerIcon`.

## Expo

- SDK 57 — see `AGENTS.md` / https://docs.expo.dev/versions/v57.0.0/
