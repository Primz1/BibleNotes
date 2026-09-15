import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextInputKeyPressEventData,
  type TextInputSelectionChangeEventData,
  type TextStyle,
} from 'react-native';
import { ChevronDown } from 'lucide-react-native';

import type { Block, EditorDocument, Mark } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { RibbonVerse } from '@/src/features/references/RibbonVerse';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type as typeScale } from '@/src/theme/tokens';
import {
  detectReferenceInText,
  findReferenceNearCaret,
  parseReference,
  scanReferenceRanges,
} from '@/src/utils/parseReference';
import { addMark, remapMarks } from '@/src/utils/marks';
import { MarkedText } from './MarkedText';
import { useVersePreviewStore } from '@/src/features/references/versePreviewStore';
import { BlockToolbar, type BlockInsertType, type FormatOptions } from './BlockToolbar';
import {
  canInsertBlockType,
  isAutoCleanableUnusedBlock,
} from './blockInsertGuard';
import {
  convertBlockToType,
  createSameType,
  isFormattedLine,
  planFormatEnter,
  planFormatEnterAtCaret,
  unwrapToParagraph,
  type FormatEnterPlan,
} from './blockFormat';
import {
  bulletBlockFields,
  bulletMarkerLabel,
  consecutiveBulletIndex,
  getBulletListStyle,
} from './bulletListStyle';
import { headingBlockFields, headingTypeScale, getHeadingLevel } from './headingStyle';
import { noteHasScriptureRef } from './scriptureRefs';

type Props = {
  document: EditorDocument;
  onChange: (doc: EditorDocument) => void;
  showToolbar?: boolean;
  /** Fired when the user focuses or types in the writing surface. */
  onEngage?: () => void;
  /**
   * Study mode: every line renders as it would unfocused — marked references
   * stay tinted and tappable, nothing accepts a tap-to-edit. The toggle lives
   * one level up (the note screen owns the button); this prop is the one
   * place the editor has to honour it.
   */
  readOnly?: boolean;
};

export type BlockEditorHandle = {
  /** Convert the focused line, or append a new block if nothing is focused. */
  applyFormat: (kind: BlockInsertType, opts?: FormatOptions) => void;
};

type Selection = { start: number; end: number };

/** All six toolbar insert types + paragraphs (writing surface). */
function isTextCapable(block: Block): boolean {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
    case 'scripture':
    case 'noteLink':
      return true;
    default:
      return false;
  }
}

function getBlockText(block: Block): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
      return block.text;
    case 'scripture':
      return block.note ?? '';
    case 'noteLink':
      return block.label;
    default:
      return '';
  }
}

function appendBlockText(block: Block, suffix: string): Block {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
      return { ...block, text: block.text + suffix };
    case 'scripture':
      return { ...block, note: (block.note ?? '') + suffix };
    case 'noteLink':
      return { ...block, label: block.label + suffix };
    default:
      return block;
  }
}

function updateBlock(blocks: Block[], id: string, updater: (b: Block) => Block): Block[] {
  return blocks.map((block) => {
    if (block.id === id) return updater(block);
    if (block.type === 'section') {
      return { ...block, children: updateBlock(block.children, id, updater) };
    }
    return block;
  });
}

/** Insert `next` immediately after the block with `id` (walks sections). */
function insertBlockAfter(blocks: Block[], id: string, next: Block): Block[] {
  return blocks.flatMap((block) => {
    if (block.id === id) return [block, next];
    if (block.type === 'section') {
      return [{ ...block, children: insertBlockAfter(block.children, id, next) }];
    }
    return [block];
  });
}

/** Insert `prev` immediately before the block with `id` (walks sections). */
function insertBlockBefore(blocks: Block[], id: string, prev: Block): Block[] {
  return blocks.flatMap((block) => {
    if (block.id === id) return [prev, block];
    if (block.type === 'section') {
      return [{ ...block, children: insertBlockBefore(block.children, id, prev) }];
    }
    return [block];
  });
}

function setTextCapableText(block: Block, text: string): Block {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
      return { ...block, text };
    case 'noteLink':
      return { ...block, label: text };
    case 'scripture':
      return { ...block, note: text };
    default:
      return block;
  }
}

function removeBlock(blocks: Block[], id: string): Block[] {
  return blocks
    .filter((b) => b.id !== id)
    .map((b) =>
      b.type === 'section' ? { ...b, children: removeBlock(b.children, id) } : b
    );
}

function ensureBaseline(blocks: Block[]): Block[] {
  if (blocks.length === 0) {
    return [{ id: createBlockId(), type: 'paragraph', text: '' }];
  }
  return blocks;
}

/** Document-order text-capable blocks (sections flattened). */
function collectTextCapable(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (isTextCapable(b)) out.push(b);
    if (b.type === 'section') out.push(...collectTextCapable(b.children));
  }
  return out;
}

function findBlock(blocks: Block[], id: string): Block | null {
  for (const b of blocks) {
    if (b.id === id) return b;
    if (b.type === 'section') {
      const hit = findBlock(b.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Backspace at caret 0:
 * 1. Formatted line (bullet/heading/…) → unwrap to paragraph, keep text
 * 2. Previous block is scripture → remove that verse card (atomic)
 * 3. Empty/unused insert → remove
 * 4. Otherwise merge text into the previous block
 * Keeps at least one empty paragraph baseline.
 */
function backspaceAtBlockStart(
  blocks: Block[],
  currentId: string
): { blocks: Block[]; focusId: string | null; caret: number } | null {
  const current = findBlock(blocks, currentId);
  if (!current || !isTextCapable(current)) return null;

  const flat = collectTextCapable(blocks);
  const idx = flat.findIndex((b) => b.id === currentId);
  if (idx < 0) return null;

  const soleParagraph =
    blocks.length === 1 &&
    blocks[0].type === 'paragraph' &&
    blocks[0].id === currentId;
  if (soleParagraph) return null;

  const text = getBlockText(current);
  const unused = isAutoCleanableUnusedBlock(current);
  const empty = text.length === 0 || unused;

  // Cursor before first word on a formatted line → strip the format, keep text.
  if (!empty && current.type !== 'paragraph') {
    const plain = unwrapToParagraph(current);
    if (plain) {
      return {
        blocks: updateBlock(blocks, currentId, () => plain),
        focusId: currentId,
        caret: 0,
      };
    }
  }

  if (idx === 0) {
    if (!empty) return null;
    // First block unused/empty — remove unless it's the only paragraph baseline
    if (current.type === 'paragraph' && blocks.length === 1) return null;
    const remaining = ensureBaseline(removeBlock(blocks, currentId));
    // Always explicitly refocus back into the body — never leave focus
    // undecided at the top of the note, which is how a stray Backspace can
    // end up landing in the title field above instead of staying put.
    const newFirst = collectTextCapable(remaining)[0] ?? null;
    return { blocks: remaining, focusId: newFirst?.id ?? null, caret: 0 };
  }

  const prev = flat[idx - 1];

  // Scripture cards are atomic: Backspace at the start of the block after one
  // removes the verse (so you can tap below the ribbon and delete it).
  if (prev.type === 'scripture') {
    return {
      blocks: ensureBaseline(removeBlock(blocks, prev.id)),
      focusId: currentId,
      caret: 0,
    };
  }

  if (empty) {
    return {
      blocks: ensureBaseline(removeBlock(blocks, currentId)),
      focusId: prev.id,
      caret: getBlockText(prev).length,
    };
  }

  // Merge current text into previous text-capable block
  const caret = getBlockText(prev).length;
  const merged = updateBlock(blocks, prev.id, (b) => appendBlockText(b, text));
  return {
    blocks: ensureBaseline(removeBlock(merged, currentId)),
    focusId: prev.id,
    caret,
  };
}

function createBlock(kind: BlockInsertType, opts?: FormatOptions): Block {
  const id = createBlockId();
  switch (kind) {
    case 'heading':
      return { id, type: 'heading', text: '', ...headingBlockFields(opts?.headingLevel, opts?.underline) };
    case 'bullet':
      return { id, type: 'bullet', text: '', ...bulletBlockFields(opts?.listStyle) };
    case 'checklist':
      return { id, type: 'checklist', text: '', checked: false };
    case 'quote':
      return { id, type: 'quote', text: '' };
    case 'scripture':
      return { id, type: 'scripture', refId: id, label: '', note: '' };
    case 'verseMark':
      // Marking tags an existing span; it never creates a block. Callers
      // handle it before they get here.
      return { id, type: 'paragraph', text: '' };
  }
}

export const BlockEditor = forwardRef<BlockEditorHandle, Props>(function BlockEditor(
  { document, onChange, showToolbar = true, onEngage, readOnly = false },
  ref
) {
  const { colors } = useTheme();
  const [suggestion, setSuggestion] = useState<{
    blockId: string;
    label: string;
  } | null>(null);

  const inputRefs = useRef(new Map<string, TextInput | null>());
  const selectionRef = useRef(new Map<string, Selection>());
  const pendingFocusRef = useRef<{ id: string; caret: number } | null>(null);
  /** Last focused text block — kept across toolbar taps (which blur the input). */
  const focusedBlockIdRef = useRef<string | null>(null);
  /** Empty list items created by Enter — skip prune-on-blur until focus settles. */
  const pruneGuardRef = useRef(new Set<string>());
  /** Blur-prunes waiting to run, so a toolbar tap can cancel them. */
  const pendingPruneRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** Prevents submitBehavior + newline onChangeText from both creating a bullet. */
  const enterLockRef = useRef(false);
  /** Newly mounted block should take focus via autoFocus (more reliable than focus()). */
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null);
  /** Quote currently offering its "— who said it" line. Never persisted: an
   *  attribution left blank disappears again as soon as you move on. */
  const [attrOpenId, setAttrOpenId] = useState<string | null>(null);
  const attrCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [editingScriptureRefId, setEditingScriptureRefId] = useState<string | null>(null);
  const [scriptureRefDraft, setScriptureRefDraft] = useState('');
  /**
   * Verse card armed for deletion.
   *
   * A verse used to vanish on the first Backspace out of its own empty
   * "Write a note…" line — the one place your caret naturally sits after
   * inserting it — so brushing the key silently destroyed the reference.
   * Deleting an atomic card now takes two presses: the first arms it and shows
   * it selected, the second removes it. Anything else you do disarms it.
   */
  const [armedScriptureId, setArmedScriptureId] = useState<string | null>(null);
  /**
   * Which line is being edited, as state rather than only a ref.
   *
   * A line carrying marks renders as styled `Text` when it is not focused and
   * as the ordinary `TextInput` when it is, so this has to drive rendering.
   */
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const referenceCheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // detectReferenceInText re-scans the whole block's text; running it on every
  // keystroke of a long paragraph is real per-keystroke cost. It only drives
  // a "insert as verse?" suggestion chip, not blocking, so debounce it.
  useEffect(() => {
    return () => {
      if (referenceCheckTimer.current) clearTimeout(referenceCheckTimer.current);
    };
  }, []);

  const documentRef = useRef(document);
  documentRef.current = document;
  const onEngageRef = useRef(onEngage);
  onEngageRef.current = onEngage;

  const setBlocks = useCallback(
    (blocks: Block[]) => {
      onChange({ ...documentRef.current, blocks: ensureBaseline(blocks) });
    },
    [onChange]
  );

  // Empty notes always have a paragraph ready to receive focus.
  useEffect(() => {
    if (document.blocks.length === 0) {
      setBlocks([]);
    }
  }, [document.blocks.length, setBlocks]);

  const focusLastEditable = useCallback(() => {
    onEngageRef.current?.();
    let blocks = documentRef.current.blocks;
    if (blocks.length === 0) {
      const id = createBlockId();
      blocks = [{ id, type: 'paragraph', text: '' }];
      onChange({ ...documentRef.current, blocks });
      pendingFocusRef.current = { id, caret: 0 };
      setFocusTick((t) => t + 1);
      return;
    }
    const capable = collectTextCapable(blocks);
    const target = capable[capable.length - 1];
    if (!target) {
      const id = createBlockId();
      const next = [...blocks, { id, type: 'paragraph' as const, text: '' }];
      onChange({ ...documentRef.current, blocks: next });
      pendingFocusRef.current = { id, caret: 0 };
      setFocusTick((t) => t + 1);
      return;
    }
    // Tapping the pad below a finished quote means "I'm done quoting" — start a
    // plain line rather than dropping the caret back inside the quote.
    if (target.type === 'quote' && getBlockText(target).trim()) {
      const id = createBlockId();
      const next = [...blocks, { id, type: 'paragraph' as const, text: '' }];
      onChange({ ...documentRef.current, blocks: next });
      pendingFocusRef.current = { id, caret: 0 };
      setFocusTick((t) => t + 1);
      return;
    }

    const caret = getBlockText(target).length;
    const input = inputRefs.current.get(target.id);
    if (input) {
      input.focus();
      input.setNativeProps?.({ selection: { start: caret, end: caret } });
      selectionRef.current.set(target.id, { start: caret, end: caret });
      return;
    }
    pendingFocusRef.current = { id: target.id, caret };
    setFocusTick((t) => t + 1);
  }, [onChange]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    const id = pending.id;
    const caret = pending.caret;
    let attempts = 0;
    const tryFocus = () => {
      const input = inputRefs.current.get(id);
      if (input) {
        input.focus();
        // Selection after focus — some Android builds ignore setNativeProps
        // if applied in the same frame as focus.
        requestAnimationFrame(() => {
          input.setNativeProps?.({
            selection: { start: caret, end: caret },
          });
          selectionRef.current.set(id, { start: caret, end: caret });
        });
        return;
      }
      if (attempts++ < 10) {
        requestAnimationFrame(tryFocus);
      }
    };
    requestAnimationFrame(tryFocus);
  }, [document.blocks, focusTick]);

  const onInsert = useCallback(
    (kind: BlockInsertType, opts?: FormatOptions) => {
      // Tapping the toolbar blurred the input and queued a prune of the block
      // we're about to format. Cancel it, or we restyle a block that is about
      // to be deleted out from under us.
      for (const timer of pendingPruneRef.current.values()) clearTimeout(timer);
      pendingPruneRef.current.clear();

      const focusId = focusedBlockIdRef.current;
      const focused = focusId ? findBlock(documentRef.current.blocks, focusId) : null;

      // Marking a verse changes no block structure at all — it tags a span of
      // the line you're already on. Handle it before any of the convert /
      // insert machinery below, none of which applies.
      if (kind === 'verseMark') {
        if (!focusId) return;
        if (!markVerseAtCaret(focusId)) {
          setSuggestion(null);
        }
        return;
      }

      if (focused && isTextCapable(focused)) {
        if (focused.type === kind) {
          // Already a bullet — allow switching list style (tap vs long-press).
          if (kind === 'bullet' && opts?.listStyle) {
            const nextStyle = opts.listStyle;
            const currentStyle =
              focused.type === 'bullet' ? getBulletListStyle(focused) : 'disc';
            if (currentStyle !== nextStyle) {
              const sel = selectionRef.current.get(focusId!);
              const caret = sel?.start ?? getBlockText(focused).length;
              setBlocks(
                updateBlock(documentRef.current.blocks, focusId!, (b) =>
                  convertBlockToType(b, kind, opts)
                )
              );
              pendingFocusRef.current = { id: focusId!, caret };
              setFocusTick((t) => t + 1);
              return;
            }
          }
          // Already this type — keep focus; tapping again is a no-op.
          const sel = selectionRef.current.get(focusId!);
          const caret = sel?.start ?? getBlockText(focused).length;
          pendingFocusRef.current = { id: focusId!, caret };
          setFocusTick((t) => t + 1);
          return;
        }
        const sel = selectionRef.current.get(focusId!);
        const caret = sel?.start ?? getBlockText(focused).length;
        if (kind === 'scripture') {
          // Convert in place, then put an empty paragraph under the verse so
          // the user can type after it / Backspace to remove the card.
          const afterId = createBlockId();
          const after: Block = { id: afterId, type: 'paragraph', text: '' };
          const converted = updateBlock(documentRef.current.blocks, focusId!, (b) =>
            convertBlockToType(b, kind, opts)
          );
          setBlocks(insertBlockAfter(converted, focusId!, after));
          // Open the reference field — never invent a default verse.
          setEditingScriptureRefId(focusId!);
          setScriptureRefDraft('');
          pendingFocusRef.current = null;
          focusedBlockIdRef.current = focusId!;
          pruneGuardRef.current.add(focusId!);
          pruneGuardRef.current.add(afterId);
          setTimeout(() => {
            pruneGuardRef.current.delete(focusId!);
            pruneGuardRef.current.delete(afterId);
          }, 500);
          setFocusTick((t) => t + 1);
          return;
        }
        setBlocks(
          updateBlock(documentRef.current.blocks, focusId!, (b) =>
            convertBlockToType(b, kind, opts)
          )
        );
        pendingFocusRef.current = { id: focusId!, caret };
        setFocusTick((t) => t + 1);
        return;
      }

      // Picking a list style is deliberate intent — never let the
      // "an unused block of this kind already exists" guard swallow it.
      const explicitListStyle = kind === 'bullet' && !!opts?.listStyle;
      if (!explicitListStyle && !canInsertBlockType(documentRef.current.blocks, kind)) return;
      const created = createBlock(kind, opts);
      if (kind === 'scripture') {
        const afterId = createBlockId();
        const after: Block = { id: afterId, type: 'paragraph', text: '' };
        setBlocks([...documentRef.current.blocks, created, after]);
        setEditingScriptureRefId(created.id);
        setScriptureRefDraft('');
        pendingFocusRef.current = null;
        focusedBlockIdRef.current = created.id;
        pruneGuardRef.current.add(created.id);
        pruneGuardRef.current.add(afterId);
        setTimeout(() => {
          pruneGuardRef.current.delete(created.id);
          pruneGuardRef.current.delete(afterId);
        }, 500);
        setFocusTick((t) => t + 1);
        return;
      }
      setBlocks([...documentRef.current.blocks, created]);
      pendingFocusRef.current = { id: created.id, caret: 0 };
      focusedBlockIdRef.current = created.id;
      // Toolbar-created blocks start empty; hold off the blur-prune until
      // focus actually lands on them (same protection Enter-created ones get).
      pruneGuardRef.current.add(created.id);
      setTimeout(() => pruneGuardRef.current.delete(created.id), 500);
      setFocusTick((t) => t + 1);
    },
    [setBlocks]
  );

  useImperativeHandle(ref, () => ({ applyFormat: onInsert }), [onInsert]);

  /**
   * Deferred so a toolbar tap can cancel it. Tapping the toolbar blurs the
   * input, and an immediate prune deleted a brand-new empty bullet before the
   * user picked a list style — the style then landed on a block that no longer
   * existed, which read as "every pick is still a plain bullet".
   */
  const pruneIfUnused = useCallback(
    (blockId: string) => {
      if (pruneGuardRef.current.has(blockId)) return;
      const queued = pendingPruneRef.current.get(blockId);
      if (queued) clearTimeout(queued);
      const timer = setTimeout(() => {
        pendingPruneRef.current.delete(blockId);
        if (pruneGuardRef.current.has(blockId)) return;
        if (pendingFocusRef.current?.id === blockId) return;
        const blocks = documentRef.current.blocks;
        const block = findBlock(blocks, blockId);
        if (!block || !isAutoCleanableUnusedBlock(block)) return;
        // Never wipe the sole empty paragraph baseline
        if (
          blocks.length === 1 &&
          blocks[0].type === 'paragraph' &&
          blocks[0].id === blockId
        ) {
          return;
        }
        setBlocks(ensureBaseline(removeBlock(blocks, blockId)));
      }, 220);
      pendingPruneRef.current.set(blockId, timer);
    },
    [setBlocks]
  );

  useEffect(() => {
    const pending = pendingPruneRef.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      if (attrCloseTimerRef.current) clearTimeout(attrCloseTimerRef.current);
    };
  }, []);

  /** Offer the attribution line while the user is working in this quote. */
  const openAttribution = useCallback((blockId: string) => {
    if (attrCloseTimerRef.current) clearTimeout(attrCloseTimerRef.current);
    setAttrOpenId(blockId);
  }, []);

  /**
   * Deferred so moving between the quote body and its attribution doesn't
   * close the line mid-tap. Once focus really leaves the quote, a blank
   * attribution disappears rather than leaving an empty line behind.
   */
  const scheduleCloseAttribution = useCallback(() => {
    if (attrCloseTimerRef.current) clearTimeout(attrCloseTimerRef.current);
    attrCloseTimerRef.current = setTimeout(() => setAttrOpenId(null), 220);
  }, []);

  const guardPrune = useCallback((id: string) => {
    pruneGuardRef.current.add(id);
  }, []);

  const releasePruneGuard = useCallback((id: string) => {
    // Keep the new empty bullet alive through focus/layout churn after Enter.
    setTimeout(() => {
      pruneGuardRef.current.delete(id);
    }, 500);
  }, []);

  const requestFocus = useCallback((id: string, caret: number, opts?: { isNew?: boolean }) => {
    pendingFocusRef.current = { id, caret };
    focusedBlockIdRef.current = id;
    if (opts?.isNew) {
      guardPrune(id);
      setAutoFocusId(id);
    }
    setFocusTick((t) => t + 1);
  }, [guardPrune]);

  const syncSelectionOnType = useCallback((blockId: string, prevText: string, nextText: string) => {
    const sel = selectionRef.current.get(blockId);
    // Typing at end often skips selection events on Android — keep caret in sync.
    if (
      sel &&
      sel.start === sel.end &&
      sel.start === prevText.length &&
      nextText.length > prevText.length &&
      nextText.startsWith(prevText)
    ) {
      selectionRef.current.set(blockId, {
        start: nextText.length,
        end: nextText.length,
      });
    }
  }, []);

  /**
   * The one place a text-capable block's text changes.
   *
   * Every block type used to write its own `updateBlock`, which is fine until
   * marks exist — then each of them would need to remap offsets, and the one
   * that forgot would leave a reference tinting the wrong characters.
   */
  const applyTextEdit = useCallback(
    (blockId: string, prevText: string, nextText: string) => {
      syncSelectionOnType(blockId, prevText, nextText);
      setBlocks(
        updateBlock(documentRef.current.blocks, blockId, (b) => {
          const next = setTextCapableText(b, nextText) as Block & { marks?: Mark[] };
          const marks = remapMarks(next.marks, prevText, nextText);
          if (marks.length) return { ...next, marks };
          if (!next.marks) return next;
          const { marks: _dropped, ...rest } = next;
          return rest as Block;
        })
      );
    },
    [setBlocks, syncSelectionOnType]
  );

  /**
   * Open a marked reference in the light passage sheet.
   *
   * One indexed read, no chapter reader, no pane resize. Reading the full
   * chapter is a button inside the sheet rather than the cost of every tap.
   */
  const openMarkedRef = useCallback((mark: Extract<Mark, { type: 'ref' }>) => {
    const parsed = parseReference(mark.label);
    if (!parsed) return;
    useVersePreviewStore.getState().open({
      label: parsed.label,
      bookId: parsed.bookId,
      chapter: parsed.chapter,
      verseStart: parsed.verseStart,
      verseEnd: parsed.verseEnd ?? null,
    });
  }, []);

  /**
   * Turn the reference nearest the caret into a marked verse.
   *
   * Deliberately a mark on the text rather than a `scripture` block: the
   * characters stay in the line, so the verse reads inline mid-sentence and
   * Backspace takes it away like any other text.
   */
  const markVerseAtCaret = useCallback(
    (blockId: string): boolean => {
      const block = findBlock(documentRef.current.blocks, blockId);
      if (!block || !isTextCapable(block)) return false;

      const text = getBlockText(block);
      if (!text.trim()) return false;

      const sel = selectionRef.current.get(blockId);
      const caret = sel && sel.start === sel.end ? sel.start : text.length;
      const hit = findReferenceNearCaret(text, caret);
      if (!hit) return false;

      setBlocks(
        updateBlock(documentRef.current.blocks, blockId, (b) => {
          const current = b as Block & { marks?: Mark[] };
          const marks = addMark(
            current.marks,
            { type: 'ref', start: hit.start, end: hit.end, label: hit.ref.label },
            text.length
          );
          return { ...current, marks } as Block;
        })
      );
      return true;
    },
    [setBlocks]
  );

  /**
   * The read-only face of a marked line, or null to render the input as usual.
   *
   * Only a line that actually carries marks and isn't being edited swaps out,
   * so ordinary paragraphs keep exact tap-to-caret placement.
   *
   * In study mode the "isn't being edited" half never applies — `readOnly`
   * wins over `focusedBlockId` unconditionally, and a tap on the plain-text
   * run does nothing instead of requesting focus. A marked reference is the
   * one thing on the line that still does something: it opens the preview
   * sheet exactly as it does outside study mode.
   */
  const markedDisplay = useCallback(
    (block: Block, style: StyleProp<TextStyle>) => {
      const marks = (block as Block & { marks?: Mark[] }).marks;
      if (!marks?.length) return null;
      if (!readOnly && focusedBlockId === block.id) return null;
      return (
        <MarkedText
          text={getBlockText(block)}
          marks={marks}
          style={style}
          onEditAt={
            readOnly
              ? () => {}
              : (caret) => {
                  setFocusedBlockId(block.id);
                  requestFocus(block.id, caret);
                }
          }
          onOpenRef={openMarkedRef}
        />
      );
    },
    [focusedBlockId, openMarkedRef, readOnly, requestFocus]
  );

  /**
   * Entering study mode drops whatever mid-edit state the line surface was
   * holding — a suggestion chip, an armed-for-delete verse, an open reference
   * editor — none of which can still mean anything once nothing is editable,
   * and would otherwise linger on screen with no way left to act on them.
   */
  useEffect(() => {
    if (!readOnly) return;
    setFocusedBlockId(null);
    setEditingScriptureRefId(null);
    setArmedScriptureId(null);
    setSuggestion(null);
    Keyboard.dismiss();
  }, [readOnly]);

  const handleBackspaceAtStart = useCallback(
    (blockId: string) => {
      const sel = selectionRef.current.get(blockId);
      if (sel && (sel.start !== 0 || sel.end !== 0)) return;

      // A verse sitting directly above the caret gets the same two-step as the
      // card's own note line: arm first, delete on the next press. Backspacing
      // into an atomic card is the other way a reference used to disappear
      // without ever being selected.
      const flat = collectTextCapable(documentRef.current.blocks);
      const idx = flat.findIndex((b) => b.id === blockId);
      const prev = idx > 0 ? flat[idx - 1] : null;
      if (prev?.type === 'scripture' && armedScriptureId !== prev.id) {
        setArmedScriptureId(prev.id);
        return;
      }

      const result = backspaceAtBlockStart(documentRef.current.blocks, blockId);
      if (!result) return;

      setArmedScriptureId(null);
      if (result.focusId) {
        requestFocus(result.focusId, result.caret);
      }
      setBlocks(result.blocks);
    },
    [armedScriptureId, requestFocus, setBlocks]
  );

  /** Apply a FormatEnterPlan (create next bullet, unwrap, etc.) and focus. */
  const applyFormatEnterPlan = useCallback(
    (blockId: string, block: Block, plan: FormatEnterPlan): boolean => {
      if (plan.kind === 'unwrap') {
        const plain = unwrapToParagraph(block);
        if (!plain) return false;
        requestFocus(blockId, 0);
        setBlocks(updateBlock(documentRef.current.blocks, blockId, () => plain));
        return true;
      }

      if (plan.kind === 'insertAbove') {
        const empty = createSameType(block, createBlockId());
        if (!empty) return false;
        let next = updateBlock(documentRef.current.blocks, blockId, (b) =>
          setTextCapableText(b, plan.text)
        );
        next = insertBlockBefore(next, blockId, empty);
        requestFocus(empty.id, 0, { isNew: true });
        setBlocks(next);
        return true;
      }

      if (plan.kind === 'exitToParagraph') {
        const paragraph: Block = { id: createBlockId(), type: 'paragraph', text: '' };
        const withText = updateBlock(documentRef.current.blocks, blockId, (b) =>
          setTextCapableText(b, plan.text)
        );
        requestFocus(paragraph.id, 0, { isNew: true });
        setBlocks(insertBlockAfter(withText, blockId, paragraph));
        return true;
      }

      // Mid/end: keep format on both halves (continue list / same type).
      const belowId = createBlockId();
      const below = createSameType(block, belowId, plan.after);
      if (!below) return false;
      const withText = updateBlock(documentRef.current.blocks, blockId, (b) =>
        setTextCapableText(b, plan.before)
      );
      requestFocus(belowId, 0, { isNew: true });
      setBlocks(insertBlockAfter(withText, blockId, below));
      return true;
    },
    [requestFocus, setBlocks]
  );

  /** Enter on bullet/heading/quote/… — newline fallback (see planFormatEnter). */
  const handleFormattedTextChange = useCallback(
    (blockId: string, text: string): boolean => {
      if (enterLockRef.current) {
        // Submit already handled this Enter — strip the newline only.
        return true;
      }
      const block = findBlock(documentRef.current.blocks, blockId);
      if (!block) return false;
      const plan = planFormatEnter(block, text);
      if (!plan) return false;
      enterLockRef.current = true;
      setTimeout(() => {
        enterLockRef.current = false;
      }, 80);
      return applyFormatEnterPlan(blockId, block, plan);
    },
    [applyFormatEnterPlan]
  );

  /** Enter via submitBehavior="submit" — moves cursor to the next list item. */
  const handleFormatSubmit = useCallback(
    (blockId: string) => {
      if (enterLockRef.current) return;
      const block = findBlock(documentRef.current.blocks, blockId);
      if (!block || !isFormattedLine(block)) return;
      const text = getBlockText(block);
      const sel = selectionRef.current.get(blockId);
      // Prefer a real caret when we have one; default to end (next bullet).
      const caret =
        sel && sel.start === sel.end ? sel.start : text.length;
      const plan = planFormatEnterAtCaret(block, text, caret);
      if (!plan) return;
      enterLockRef.current = true;
      setTimeout(() => {
        enterLockRef.current = false;
      }, 80);
      applyFormatEnterPlan(blockId, block, plan);
    },
    [applyFormatEnterPlan]
  );


  const bindInput = useCallback(
    (blockId: string) => ({
      ref: (node: TextInput | null) => {
        if (node) inputRefs.current.set(blockId, node);
        else inputRefs.current.delete(blockId);
      },
      // The one property every text-capable block shares, so study mode
      // cannot miss a block type by forgetting to thread it through by hand.
      editable: !readOnly,
      onFocus: () => {
        focusedBlockIdRef.current = blockId;
        setFocusedBlockId(blockId);
        // Moving the caret anywhere else disarms a verse — arming is a
        // momentary "this is what Backspace will take", not a mode.
        setArmedScriptureId((cur) => (cur && cur !== blockId ? null : cur));
        if (autoFocusId === blockId) setAutoFocusId(null);
        if (pruneGuardRef.current.has(blockId)) releasePruneGuard(blockId);
        onEngageRef.current?.();
      },
      onSelectionChange: (e: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
        selectionRef.current.set(blockId, e.nativeEvent.selection);
      },
      onKeyPress: (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
        if (e.nativeEvent.key !== 'Backspace') return;
        const block = findBlock(documentRef.current.blocks, blockId);
        // Unused toolbar inserts (empty H/list/quote/link, default ✝) — remove on any backspace
        if (block && isAutoCleanableUnusedBlock(block)) {
          handleBackspaceAtStart(blockId);
          return;
        }
        const sel = selectionRef.current.get(blockId);
        if (sel) {
          if (sel.start !== 0 || sel.end !== 0) return;
        } else if (block && getBlockText(block).length > 0) {
          // No caret on record but there is text to delete. Android skips
          // selection events after plain typing, and assuming "start" here
          // stripped the list marker while the letters were still on the line
          // — you'd delete one character and lose the number. Defer to the
          // native delete; the caret will be known by the time it matters.
          return;
        }
        // Empty field often has no selection update yet — treat as start.
        handleBackspaceAtStart(blockId);
      },
      onBlur: () => {
        setFocusedBlockId((cur) => (cur === blockId ? null : cur));
        pruneIfUnused(blockId);
      },
    }),
    [autoFocusId, handleBackspaceAtStart, pruneIfUnused, readOnly, releasePruneGuard]
  );

  /**
   * Accept the "mark as verse" suggestion — in place.
   *
   * This used to lift the reference out of your sentence into its own
   * `scripture` block, stripping the words from the line and pushing the rest
   * of the sentence below the card. Marking leaves every character where it
   * was: the reference stays part of the line you wrote.
   */
  const convertToScripture = useCallback(
    (blockId: string, label: string) => {
      const block = findBlock(documentRef.current.blocks, blockId);
      if (!block || !isTextCapable(block)) return;
      const text = getBlockText(block);

      const hits = scanReferenceRanges(text).filter((h) => h.ref.label === label);
      const hit = hits[hits.length - 1];
      if (!hit) {
        setSuggestion(null);
        return;
      }

      setBlocks(
        updateBlock(documentRef.current.blocks, blockId, (b) => {
          const current = b as Block & { marks?: Mark[] };
          return {
            ...current,
            marks: addMark(
              current.marks,
              { type: 'ref', start: hit.start, end: hit.end, label: hit.ref.label },
              text.length
            ),
          } as Block;
        })
      );
      setSuggestion(null);
    },
    [setBlocks]
  );

  const renderBlock = (block: Block, depth = 0, siblings: Block[] = document.blocks) => {
    const padLeft = depth * 9;
    const inputBind = isTextCapable(block) ? bindInput(block.id) : null;

    if (block.type === 'section') {
      return (
        <View key={block.id} style={{ marginTop: space[4], paddingLeft: padLeft }}>
          <Pressable
            onPress={() =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'section' ? { ...b, collapsed: !b.collapsed } : b
                )
              )
            }
            style={styles.sectionHeader}>
            <View style={[styles.sectionRule, { backgroundColor: colors.line }]} />
            <TextInput
              value={block.title}
              editable={!readOnly}
              onChangeText={(title) =>
                setBlocks(
                  updateBlock(document.blocks, block.id, (b) =>
                    b.type === 'section' ? { ...b, title } : b
                  )
                )
              }
              placeholder="Section"
              placeholderTextColor={colors.inkFaint}
              style={[
                styles.sectionTitle,
                { color: colors.ink, fontFamily: fonts.uiSemiBold },
              ]}
            />
            <ChevronDown
              size={14}
              color={colors.inkMuted}
              style={{
                transform: [{ rotate: block.collapsed ? '-90deg' : '0deg' }],
              }}
            />
          </Pressable>
          {!block.collapsed
            ? block.children.map((child) => renderBlock(child, depth + 1, block.children))
            : null}
        </View>
      );
    }

    if (block.type === 'scripture') {
      const rawLabel = (block.label ?? '').trim();
      const parsed = parseReference(rawLabel);
      const displayLabel = parsed?.label ?? rawLabel;
      const note = block.note ?? '';
      const editingRef = editingScriptureRefId === block.id;
      const hasReference = displayLabel.length > 0;

      const deleteScripture = () => {
        const flat = collectTextCapable(documentRef.current.blocks);
        const idx = flat.findIndex((b) => b.id === block.id);
        const prev = idx > 0 ? flat[idx - 1] : null;
        const nextBlocks = ensureBaseline(removeBlock(documentRef.current.blocks, block.id));
        if (prev) {
          pendingFocusRef.current = {
            id: prev.id,
            caret: getBlockText(prev).length,
          };
          focusedBlockIdRef.current = prev.id;
        } else {
          focusedBlockIdRef.current = null;
        }
        setEditingScriptureRefId(null);
        setArmedScriptureId(null);
        setBlocks(nextBlocks);
        setFocusTick((t) => t + 1);
      };

      const armed = armedScriptureId === block.id;

      return (
        <View
          key={block.id}
          style={[
            { marginLeft: padLeft, marginTop: space[2] },
            // Selection reads as a wash plus a left rule, never an underline —
            // an underline in accent would collide with the red-letter and
            // reference treatments that already own that colour.
            armed && {
              backgroundColor: colors.accentTint,
              borderLeftColor: colors.accent,
              borderLeftWidth: 2,
              borderRadius: radius.card,
              paddingLeft: 10,
              paddingRight: 8,
              paddingVertical: 6,
              marginLeft: padLeft - 10,
            },
          ]}
          accessibilityState={{ selected: armed }}>
          <TextInput
            {...inputBind}
            value={note}
            onChangeText={(nextNote) => {
              setArmedScriptureId(null);
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'scripture' ? { ...b, note: nextNote } : b
                )
              );
            }}
            onKeyPress={(e) => {
              if (e.nativeEvent.key !== 'Backspace') return;
              if (note.length > 0) return;
              // Two-step: arm on the first press, delete on the second.
              if (armed) deleteScripture();
              else setArmedScriptureId(block.id);
            }}
            placeholder="Write a note…"
            placeholderTextColor={colors.inkFaint}
            multiline
            textAlignVertical="top"
            style={[
              styles.readingInput,
              {
                color: colors.ink,
                fontFamily: fonts.reading,
                marginBottom: 4,
              },
            ]}
          />
          {editingRef || !hasReference ? (
            <TextInput
              value={editingRef ? scriptureRefDraft : ''}
              editable={!readOnly}
              onChangeText={(t) => {
                setEditingScriptureRefId(block.id);
                setScriptureRefDraft(t);
              }}
              onFocus={() => {
                setEditingScriptureRefId(block.id);
                setScriptureRefDraft(displayLabel);
                focusedBlockIdRef.current = block.id;
                onEngageRef.current?.();
              }}
              onKeyPress={(e) => {
                if (e.nativeEvent.key !== 'Backspace') return;
                if (scriptureRefDraft.length > 0) return;
                deleteScripture();
              }}
              onBlur={() => {
                const raw = scriptureRefDraft.trim();
                const hit = parseReference(raw);
                if (hit) {
                  setBlocks(
                    updateBlock(document.blocks, block.id, (b) =>
                      b.type === 'scripture' ? { ...b, label: hit.label } : b
                    )
                  );
                  setEditingScriptureRefId(null);
                  return;
                }
                if (!raw) {
                  deleteScripture();
                  return;
                }
                setEditingScriptureRefId(null);
              }}
              autoFocus={!readOnly && (editingRef || !hasReference)}
              placeholder="Type a reference (e.g. Romans 8:28)"
              placeholderTextColor={colors.inkFaint}
              style={[styles.scriptureEdit, { color: colors.accent, fontFamily: fonts.uiMedium }]}
            />
          ) : (
            // No wrapping Pressable. One used to sit here to arm the card, and
            // it swallowed every tap before the ribbon's own header could see
            // one — which is why these stopped opening. The ribbon owns both
            // gestures now: tap opens it, double-tap arms it for Backspace.
            //
            // `alignSelf: 'flex-start'` still bounds the card to its own width
            // so it does not stretch across the note and catch taps aimed at
            // the text beside it.
            <View style={{ alignSelf: 'flex-start' }}>
              <RibbonVerse
                label={displayLabel}
                selected={armed}
                // Study mode keeps the one gesture that only reads — a plain
                // tap, handled inside RibbonVerse regardless of these props —
                // and drops the two that edit: arm-for-delete and the
                // long-press into the reference editor.
                onDoubleTap={readOnly ? undefined : () => setArmedScriptureId(armed ? null : block.id)}
                onLongPress={
                  readOnly
                    ? undefined
                    : () => {
                        setArmedScriptureId(null);
                        setEditingScriptureRefId(block.id);
                        setScriptureRefDraft(displayLabel);
                      }
                }
              />
            </View>
          )}
        </View>
      );
    }

    if (block.type === 'checklist') {
      return (
        <View key={block.id} style={[styles.row, { paddingLeft: padLeft + 9 }]}>
          <Pressable
            onPress={
              readOnly
                ? undefined
                : () =>
                    setBlocks(
                      updateBlock(document.blocks, block.id, (b) =>
                        b.type === 'checklist' ? { ...b, checked: !b.checked } : b
                      )
                    )
            }
            style={[
              styles.checkbox,
              {
                borderColor: colors.inkFaint,
                backgroundColor: block.checked ? colors.ink : 'transparent',
              },
            ]}
          />
          <TextInput
            {...inputBind}
            value={block.text}
            autoFocus={autoFocusId === block.id}
            onChangeText={(text) => {
              if (text.includes('\n')) {
                if (handleFormattedTextChange(block.id, text)) return;
                // Locked duplicate Enter — keep document text (no newline).
                return;
              }
              applyTextEdit(block.id, block.text, text);
            }}
            onSubmitEditing={() => handleFormatSubmit(block.id)}
            submitBehavior="submit"
            returnKeyType="next"
            placeholder="Checklist item"
            placeholderTextColor={colors.inkFaint}
            multiline
            textAlignVertical="top"
            style={[
              styles.uiInput,
              {
                color: colors.ink,
                fontFamily: fonts.ui,
                textDecorationLine: block.checked ? 'line-through' : 'none',
              },
            ]}
          />
        </View>
      );
    }

    if (block.type === 'bullet') {
      const style = getBulletListStyle(block);
      const index = consecutiveBulletIndex(siblings, block.id);
      const marker = bulletMarkerLabel(style, index);
      return (
        <View key={block.id} style={[styles.row, { paddingLeft: padLeft + 9 }]}>
          <Text
            style={[
              typeScale.uiBody,
              styles.bulletMarker,
              { color: colors.inkMuted },
            ]}>
            {marker}
          </Text>
          {markedDisplay(block, [
            styles.uiInput,
            { color: colors.ink, fontFamily: fonts.ui },
          ]) ?? (
            <TextInput
              {...inputBind}
              value={block.text}
              autoFocus={autoFocusId === block.id}
              onChangeText={(text) => {
                if (text.includes('\n')) {
                  if (handleFormattedTextChange(block.id, text)) return;
                  return;
                }
                applyTextEdit(block.id, block.text, text);
              }}
              onSubmitEditing={() => handleFormatSubmit(block.id)}
              submitBehavior="submit"
              returnKeyType="next"
              placeholder="List item"
              placeholderTextColor={colors.inkFaint}
              multiline
              textAlignVertical="top"
              style={[styles.uiInput, { color: colors.ink, fontFamily: fonts.ui }]}
            />
          )}
        </View>
      );
    }

    if (block.type === 'quote') {
      const attribution = block.attribution ?? '';
      // Offered while the quote is being worked on; kept only once filled in.
      const showAttribution =
        !!attribution.trim() || (attrOpenId === block.id && !!block.text.trim());
      return (
        <View
          key={block.id}
          style={[styles.quote, { borderLeftColor: colors.line, marginLeft: padLeft }]}>
          <TextInput
            {...inputBind}
            onFocus={() => {
              inputBind?.onFocus();
              openAttribution(block.id);
            }}
            onBlur={() => {
              inputBind?.onBlur();
              scheduleCloseAttribution();
            }}
            value={block.text}
            onChangeText={(text) => {
              if (handleFormattedTextChange(block.id, text)) return;
              applyTextEdit(block.id, block.text, text);
            }}
            placeholder="Quote"
            placeholderTextColor={colors.inkFaint}
            multiline
            textAlignVertical="top"
            style={[
              styles.readingInput,
              { color: colors.inkMuted, fontFamily: fonts.readingItalic },
            ]}
          />
          {showAttribution ? (
            <TextInput
              value={attribution}
              editable={!readOnly}
              onFocus={() => openAttribution(block.id)}
              onBlur={scheduleCloseAttribution}
              onChangeText={(next) =>
                setBlocks(
                  updateBlock(document.blocks, block.id, (b) =>
                    b.type === 'quote' ? { ...b, attribution: next } : b
                  )
                )
              }
              placeholder="— Who said it?"
              placeholderTextColor={colors.inkFaint}
              accessibilityLabel="Quote attribution"
              style={[
                styles.quoteAttribution,
                { color: colors.inkFaint, fontFamily: fonts.uiMedium },
              ]}
            />
          ) : null}
        </View>
      );
    }

    if (block.type === 'noteLink') {
      return (
        <View key={block.id} style={{ paddingLeft: padLeft + 9, marginTop: space[2] }}>
          <TextInput
            {...inputBind}
            value={block.label}
            onChangeText={(label) => {
              if (handleFormattedTextChange(block.id, label)) return;
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'noteLink' ? { ...b, label } : b
                )
              );
            }}
            placeholder="[[Note title]]"
            placeholderTextColor={colors.inkFaint}
            multiline
            textAlignVertical="top"
            style={[styles.uiInput, { color: colors.ink, fontFamily: fonts.uiMedium }]}
          />
        </View>
      );
    }

    // Recordings live in the Audio bottom pane only — never in the writing pad.
    if (block.type === 'audio') {
      return null;
    }

    const isHeading = block.type === 'heading';
    const bodyStyle: StyleProp<TextStyle> = [
      isHeading ? styles.headingInput : styles.readingInput,
      {
        color: colors.ink,
        fontFamily: isHeading ? fonts.uiSemiBold : fonts.reading,
        marginTop: isHeading ? space[4] : space[2],
      },
      isHeading && block.type === 'heading'
        ? headingTypeScale(getHeadingLevel(block))
        : null,
    ];
    const display = markedDisplay(block, bodyStyle);
    return (
      <View key={block.id}>
        {display ?? (
        <TextInput
          {...inputBind}
          value={block.text}
          onChangeText={(text) => {
            if (block.type === 'heading' && handleFormattedTextChange(block.id, text)) return;
            applyTextEdit(block.id, block.text, text);
            if (referenceCheckTimer.current) clearTimeout(referenceCheckTimer.current);
            referenceCheckTimer.current = setTimeout(() => {
              const hit = detectReferenceInText(text);
              setSuggestion((prev) => {
                if (hit) return { blockId: block.id, label: hit.label };
                return prev?.blockId === block.id ? null : prev;
              });
            }, 180);

            const wiki = text.match(/\[\[([^\]]+)\]\]/);
            if (wiki && (block.type === 'paragraph' || block.type === 'heading')) {
              const label = wiki[1].trim();
              if (label) {
                const cleaned = text.replace(wiki[0], '').trim();
                const link: Block = {
                  id: createBlockId(),
                  type: 'noteLink',
                  targetId: '',
                  label,
                };
                const next = document.blocks.flatMap((b) => {
                  if (b.id !== block.id) return [b];
                  const updated = { ...b, text: cleaned } as Block;
                  return cleaned ? [updated, link] : [link];
                });
                setBlocks(next);
              }
            }
          }}
          placeholder={isHeading ? 'Heading' : 'Start writing…'}
          placeholderTextColor={colors.inkFaint}
          multiline
          textAlignVertical="top"
          {...(isHeading
            ? {
                onSubmitEditing: () => handleFormatSubmit(block.id),
                submitBehavior: 'submit' as const,
                returnKeyType: 'next' as const,
                autoFocus: autoFocusId === block.id,
              }
            : null)}
          style={bodyStyle}
        />
        )}
        {/* A drawn rule, not textDecorationLine: an underline on a multiline
            input would break per wrapped line instead of ruling the heading. */}
        {isHeading && block.type === 'heading' && block.underline ? (
          <View style={[styles.headingRule, { backgroundColor: colors.line }]} />
        ) : null}
        {!readOnly && suggestion?.blockId === block.id ? (
          <Pressable
            onPress={() => convertToScripture(block.id, suggestion.label)}
            style={[styles.suggest, { backgroundColor: colors.accentTint }]}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 13 }}>
              Mark {suggestion.label} as verse
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.body}>
        {document.blocks.map((block) => renderBlock(block, 0, document.blocks))}
        {/* Tap empty pad area → focus last paragraph. Study mode leaves this
            patch of the pane with nothing to do, same as everywhere else. */}
        <Pressable
          style={styles.padFill}
          onPress={readOnly ? undefined : focusLastEditable}
          accessibilityRole="button"
          accessibilityLabel="Tap to write"
        />
      </View>
      {showToolbar && !readOnly ? (
        <BlockToolbar onInsert={onInsert} blocks={document.blocks} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flexGrow: 1,
  },
  body: {
    paddingHorizontal: space[5],
    paddingBottom: space[4],
    minHeight: 280,
    flexGrow: 1,
  },
  padFill: {
    flexGrow: 1,
    minHeight: 120,
  },
  readingInput: {
    ...typeScale.reading,
    padding: 0,
    // Matches MarkedText, which stands in for this input on a marked line.
    includeFontPadding: false,
    textAlignVertical: 'top',
  },
  headingRule: {
    height: 2,
    borderRadius: 1,
    marginTop: 4,
    marginBottom: 2,
  },
  headingInput: {
    fontSize: 17,
    lineHeight: 22,
    padding: 0,
    includeFontPadding: false,
    textAlignVertical: 'top',
  },
  uiInput: {
    ...typeScale.uiBody,
    flex: 1,
    padding: 0,
    includeFontPadding: false,
    textAlignVertical: 'top',
  },
  bulletMarker: {
    minWidth: 22,
    textAlign: 'right',
    marginTop: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    marginTop: space[2],
  },
  checkbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.6,
    marginTop: 4,
  },
  quote: {
    borderLeftWidth: 2,
    paddingLeft: space[3],
    marginTop: space[3],
  },
  quoteAttribution: {
    ...typeScale.label,
    padding: 0,
    marginTop: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionRule: {
    width: 3,
    alignSelf: 'stretch',
    minHeight: 18,
  },
  sectionTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    padding: 0,
  },
  scriptureEdit: {
    fontSize: 12,
    padding: 0,
    marginTop: 2,
  },
  suggest: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
});
