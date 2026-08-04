import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type TextInputKeyPressEventData,
  type TextInputSelectionChangeEventData,
} from 'react-native';
import { ChevronDown } from 'lucide-react-native';

import type { Block, EditorDocument } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { RibbonVerse } from '@/src/features/references/RibbonVerse';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type as typeScale } from '@/src/theme/tokens';
import { detectReferenceInText } from '@/src/utils/parseReference';
import { BlockToolbar, type BlockInsertType } from './BlockToolbar';
import {
  canInsertBlockType,
  DEFAULT_SCRIPTURE_LABEL,
  isAutoCleanableUnusedBlock,
} from './blockInsertGuard';
import { convertBlockToType } from './blockFormat';

type Props = {
  document: EditorDocument;
  onChange: (doc: EditorDocument) => void;
  showToolbar?: boolean;
  /** Fired when the user focuses or types in the writing surface. */
  onEngage?: () => void;
};

export type BlockEditorHandle = {
  /** Convert the focused line, or append a new block if nothing is focused. */
  applyFormat: (kind: BlockInsertType) => void;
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
      return block.label ?? '';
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
      return { ...block, label: (block.label ?? '') + suffix };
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
 * Backspace at caret 0: remove empty/unused current, or merge text into previous.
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

  if (idx === 0) {
    if (!empty) return null;
    // First block unused/empty — remove unless it's the only paragraph baseline
    if (current.type === 'paragraph' && blocks.length === 1) return null;
    return { blocks: ensureBaseline(removeBlock(blocks, currentId)), focusId: null, caret: 0 };
  }

  const prev = flat[idx - 1];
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

function createBlock(kind: BlockInsertType): Block {
  const id = createBlockId();
  switch (kind) {
    case 'heading':
      return { id, type: 'heading', level: 2, text: '' };
    case 'bullet':
      return { id, type: 'bullet', text: '' };
    case 'checklist':
      return { id, type: 'checklist', text: '', checked: false };
    case 'quote':
      return { id, type: 'quote', text: '' };
    case 'scripture':
      return { id, type: 'scripture', refId: id, label: DEFAULT_SCRIPTURE_LABEL };
    case 'noteLink':
      return { id, type: 'noteLink', targetId: '', label: '' };
  }
}

export const BlockEditor = forwardRef<BlockEditorHandle, Props>(function BlockEditor(
  { document, onChange, showToolbar = true, onEngage },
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
    requestAnimationFrame(() => {
      const input = inputRefs.current.get(id);
      if (!input) return;
      input.focus();
      input.setNativeProps?.({
        selection: { start: caret, end: caret },
      });
      selectionRef.current.set(id, { start: caret, end: caret });
    });
  }, [document.blocks, focusTick]);

  const onInsert = useCallback(
    (kind: BlockInsertType) => {
      const focusId = focusedBlockIdRef.current;
      const focused = focusId ? findBlock(documentRef.current.blocks, focusId) : null;

      if (focused && isTextCapable(focused)) {
        if (focused.type === kind) {
          // Already this type — keep focus; tapping again is a no-op.
          const sel = selectionRef.current.get(focusId!);
          const caret = sel?.start ?? getBlockText(focused).length;
          pendingFocusRef.current = { id: focusId!, caret };
          setFocusTick((t) => t + 1);
          return;
        }
        const sel = selectionRef.current.get(focusId!);
        const caret = sel?.start ?? getBlockText(focused).length;
        setBlocks(
          updateBlock(documentRef.current.blocks, focusId!, (b) => convertBlockToType(b, kind))
        );
        pendingFocusRef.current = { id: focusId!, caret };
        setFocusTick((t) => t + 1);
        return;
      }

      if (!canInsertBlockType(documentRef.current.blocks, kind)) return;
      const created = createBlock(kind);
      setBlocks([...documentRef.current.blocks, created]);
      pendingFocusRef.current = { id: created.id, caret: 0 };
      focusedBlockIdRef.current = created.id;
      setFocusTick((t) => t + 1);
    },
    [setBlocks]
  );

  useImperativeHandle(ref, () => ({ applyFormat: onInsert }), [onInsert]);

  const pruneIfUnused = useCallback(
    (blockId: string) => {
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
    },
    [setBlocks]
  );

  const handleBackspaceAtStart = useCallback(
    (blockId: string) => {
      const sel = selectionRef.current.get(blockId);
      if (sel && (sel.start !== 0 || sel.end !== 0)) return;

      const result = backspaceAtBlockStart(documentRef.current.blocks, blockId);
      if (!result) return;

      if (result.focusId) {
        pendingFocusRef.current = { id: result.focusId, caret: result.caret };
      }
      setBlocks(result.blocks);
      setFocusTick((t) => t + 1);
    },
    [setBlocks]
  );

  const bindInput = useCallback(
    (blockId: string) => ({
      ref: (node: TextInput | null) => {
        if (node) inputRefs.current.set(blockId, node);
        else inputRefs.current.delete(blockId);
      },
      onFocus: () => {
        focusedBlockIdRef.current = blockId;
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
        // Empty field often has no selection update yet — treat as start
        if (sel && (sel.start !== 0 || sel.end !== 0)) return;
        handleBackspaceAtStart(blockId);
      },
      onBlur: () => pruneIfUnused(blockId),
    }),
    [handleBackspaceAtStart, pruneIfUnused]
  );

  const convertToScripture = useCallback(
    (blockId: string, label: string) => {
    const next = documentRef.current.blocks.flatMap((b) => {
      if (b.id !== blockId) return [b];
      const scripture: Block = {
        id: createBlockId(),
        type: 'scripture',
        refId: createBlockId(),
        label,
      };
      const remainder =
        b.type === 'paragraph' || b.type === 'heading'
          ? b.text.replace(new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '').trim()
          : '';
      if (remainder && (b.type === 'paragraph' || b.type === 'heading')) {
        return [scripture, { ...b, text: remainder }];
      }
      return [scripture];
    });
    setBlocks(next);
    setSuggestion(null);
    },
    [setBlocks]
  );

  const renderBlock = (block: Block, depth = 0) => {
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
            ? block.children.map((child) => renderBlock(child, depth + 1))
            : null}
        </View>
      );
    }

    if (block.type === 'scripture') {
      return (
        <View key={block.id} style={{ marginLeft: padLeft }}>
          <RibbonVerse label={block.label || 'John 3:16'} />
          <TextInput
            {...inputBind}
            value={block.label ?? ''}
            onChangeText={(label) =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'scripture' ? { ...b, label } : b
                )
              )
            }
            placeholder="Edit reference…"
            placeholderTextColor={colors.inkFaint}
            style={[styles.scriptureEdit, { color: colors.inkFaint, fontFamily: fonts.ui }]}
          />
        </View>
      );
    }

    if (block.type === 'checklist') {
      return (
        <View key={block.id} style={[styles.row, { paddingLeft: padLeft + 9 }]}>
          <Pressable
            onPress={() =>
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
            onChangeText={(text) =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'checklist' ? { ...b, text } : b
                )
              )
            }
            placeholder="Checklist item"
            placeholderTextColor={colors.inkFaint}
            multiline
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
      return (
        <View key={block.id} style={[styles.row, { paddingLeft: padLeft + 9 }]}>
          <Text style={{ color: colors.inkMuted, marginTop: 2 }}>•</Text>
          <TextInput
            {...inputBind}
            value={block.text}
            onChangeText={(text) =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'bullet' ? { ...b, text } : b
                )
              )
            }
            placeholder="List item"
            placeholderTextColor={colors.inkFaint}
            multiline
            style={[styles.uiInput, { color: colors.ink, fontFamily: fonts.ui }]}
          />
        </View>
      );
    }

    if (block.type === 'quote') {
      return (
        <View
          key={block.id}
          style={[styles.quote, { borderLeftColor: colors.line, marginLeft: padLeft }]}>
          <TextInput
            {...inputBind}
            value={block.text}
            onChangeText={(text) =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'quote' ? { ...b, text } : b
                )
              )
            }
            placeholder="Quote"
            placeholderTextColor={colors.inkFaint}
            multiline
            style={[
              styles.readingInput,
              { color: colors.inkMuted, fontFamily: fonts.readingItalic },
            ]}
          />
        </View>
      );
    }

    if (block.type === 'noteLink') {
      return (
        <View key={block.id} style={{ paddingLeft: padLeft + 9, marginTop: space[2] }}>
          <TextInput
            {...inputBind}
            value={block.label}
            onChangeText={(label) =>
              setBlocks(
                updateBlock(document.blocks, block.id, (b) =>
                  b.type === 'noteLink' ? { ...b, label } : b
                )
              )
            }
            placeholder="[[Note title]]"
            placeholderTextColor={colors.inkFaint}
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
    return (
      <View key={block.id}>
        <TextInput
          {...inputBind}
          value={block.text}
          onChangeText={(text) => {
            setBlocks(
              updateBlock(document.blocks, block.id, (b) => {
                if (b.type === 'heading' || b.type === 'paragraph') return { ...b, text };
                return b;
              })
            );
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
          style={[
            isHeading ? styles.headingInput : styles.readingInput,
            {
              color: colors.ink,
              fontFamily: isHeading ? fonts.uiSemiBold : fonts.reading,
              marginTop: isHeading ? space[4] : space[2],
            },
          ]}
        />
        {suggestion?.blockId === block.id ? (
          <Pressable
            onPress={() => convertToScripture(block.id, suggestion.label)}
            style={[styles.suggest, { backgroundColor: colors.accentTint }]}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 13 }}>
              Insert {suggestion.label} as verse?
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.body}>
        {document.blocks.map((block) => renderBlock(block))}
        {/* Tap empty pad area → focus last paragraph */}
        <Pressable
          style={styles.padFill}
          onPress={focusLastEditable}
          accessibilityRole="button"
          accessibilityLabel="Tap to write"
        />
      </View>
      {showToolbar ? <BlockToolbar onInsert={onInsert} blocks={document.blocks} /> : null}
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
  },
  headingInput: {
    fontSize: 17,
    lineHeight: 22,
    padding: 0,
  },
  uiInput: {
    ...typeScale.uiBody,
    flex: 1,
    padding: 0,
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
