import { useCallback, useEffect, useRef, useState } from 'react';

import type { EditorDocument } from '@/src/types/blocks';

const MAX_STACK = 60;
/** Coalesce rapid typing into one undo step. */
const IDLE_MS = 400;

function cloneDoc(doc: EditorDocument): EditorDocument {
  return JSON.parse(JSON.stringify(doc)) as EditorDocument;
}

function sameDoc(a: EditorDocument, b: EditorDocument): boolean {
  return JSON.stringify(a.blocks) === JSON.stringify(b.blocks);
}

/**
 * Undo/redo for note body documents. Call `record(prev)` with the document
 * *before* applying a user edit. Toolbar actions should `flush()` first so
 * the open typing chunk is committed.
 */
export function useEditorHistory(noteId: string | undefined) {
  const pastRef = useRef<EditorDocument[]>([]);
  const futureRef = useRef<EditorDocument[]>([]);
  const pendingRef = useRef<EditorDocument | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const syncFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0 || pendingRef.current != null);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  const clearIdle = useCallback(() => {
    if (idleTimer.current) {
      clearTimeout(idleTimer.current);
      idleTimer.current = null;
    }
  }, []);

  const commitPending = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    const top = pastRef.current[pastRef.current.length - 1];
    if (top && sameDoc(top, pending)) return;
    pastRef.current.push(pending);
    if (pastRef.current.length > MAX_STACK) pastRef.current.shift();
  }, []);

  const flush = useCallback(() => {
    clearIdle();
    commitPending();
    syncFlags();
  }, [clearIdle, commitPending, syncFlags]);

  /** Remember `prev` (state before the edit). Debounced for typing. */
  const record = useCallback(
    (prev: EditorDocument) => {
      clearIdle();
      if (!pendingRef.current) {
        pendingRef.current = cloneDoc(prev);
      }
      futureRef.current = [];
      idleTimer.current = setTimeout(() => {
        idleTimer.current = null;
        commitPending();
        syncFlags();
      }, IDLE_MS);
      syncFlags();
    },
    [clearIdle, commitPending, syncFlags]
  );

  /** Immediate checkpoint (format toolbar, insert verse, template, etc.). */
  const recordNow = useCallback(
    (prev: EditorDocument) => {
      clearIdle();
      commitPending();
      const snap = cloneDoc(prev);
      const top = pastRef.current[pastRef.current.length - 1];
      if (!top || !sameDoc(top, snap)) {
        pastRef.current.push(snap);
        if (pastRef.current.length > MAX_STACK) pastRef.current.shift();
      }
      futureRef.current = [];
      syncFlags();
    },
    [clearIdle, commitPending, syncFlags]
  );

  const undo = useCallback(
    (current: EditorDocument): EditorDocument | null => {
      flush();
      const prev = pastRef.current.pop();
      if (!prev) {
        syncFlags();
        return null;
      }
      futureRef.current.push(cloneDoc(current));
      syncFlags();
      return prev;
    },
    [flush, syncFlags]
  );

  const redo = useCallback(
    (current: EditorDocument): EditorDocument | null => {
      flush();
      const next = futureRef.current.pop();
      if (!next) {
        syncFlags();
        return null;
      }
      pastRef.current.push(cloneDoc(current));
      syncFlags();
      return next;
    },
    [flush, syncFlags]
  );

  // Reset when switching notes.
  useEffect(() => {
    clearIdle();
    pastRef.current = [];
    futureRef.current = [];
    pendingRef.current = null;
    setCanUndo(false);
    setCanRedo(false);
  }, [noteId, clearIdle]);

  useEffect(() => () => clearIdle(), [clearIdle]);

  return { canUndo, canRedo, record, recordNow, flush, undo, redo };
}
