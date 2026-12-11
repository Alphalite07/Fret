import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

const HISTORY_LIMIT = 100;

function isEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

export function useUndoableState<T>(
  initialValue: T | (() => T),
  shortcutsEnabled = true
): [T, Dispatch<SetStateAction<T>>, () => void, () => void] {
  const [value, setValue] = useState(initialValue);
  const valueRef = useRef(value);
  const pastRef = useRef<T[]>([]);
  const futureRef = useRef<T[]>([]);

  const updateValue = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    const next = typeof action === 'function'
      ? (action as (previous: T) => T)(valueRef.current)
      : action;
    if (Object.is(next, valueRef.current)) return;
    pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), valueRef.current];
    futureRef.current = [];
    valueRef.current = next;
    setValue(next);
  }, []);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (previous === undefined) return;
    futureRef.current = [...futureRef.current, valueRef.current].slice(-HISTORY_LIMIT);
    valueRef.current = previous;
    setValue(previous);
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (next === undefined) return;
    pastRef.current = [...pastRef.current, valueRef.current].slice(-HISTORY_LIMIT);
    valueRef.current = next;
    setValue(next);
  }, []);

  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || isEditingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsEnabled, undo, redo]);

  return [value, updateValue, undo, redo];
}
