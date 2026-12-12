import React, { useCallback, useEffect } from 'react';
import { X } from 'lucide-react';

interface ShortcutsCheatSheetProps {
  open: boolean;
  onClose: () => void;
}

const KBD_CLASS = 'rounded border border-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500';

export const ShortcutsCheatSheet: React.FC<ShortcutsCheatSheetProps> = ({ open, onClose }) => {
  const isMac = /Mac|iPod|iPhone|iPad/.test(typeof navigator === 'object' ? (navigator.platform ?? '') : '');
  const mod = isMac ? 'Cmd' : 'Ctrl';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleBackdrop = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose]
  );

  if (!open) return null;

  const chips = (keys: string[]) => (
    <span className="flex items-center gap-1">
      {keys.map((key, idx) => (
        <React.Fragment key={key}>
          {idx > 0 && <span className="text-zinc-600 text-[10px]">+</span>}
          <kbd className={KBD_CLASS}>{key}</kbd>
        </React.Fragment>
      ))}
    </span>
  );

  const numberKeys = () => (
    <span className="flex flex-wrap items-center gap-1">
      {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
        <kbd key={n} className={KBD_CLASS}>
          {n}
        </kbd>
      ))}
      <kbd className={KBD_CLASS}>0</kbd>
    </span>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onMouseDown={handleBackdrop}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#111115] shadow-2xl flex flex-col"
      >
        <div className="border-b border-white/[0.07] flex items-center justify-between px-4 py-3">
          <h2 className="font-semibold text-white">Keyboard Shortcuts</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full border border-white/[0.12] bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white transition flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto max-h-[70vh] p-4 space-y-2">
          <table className="w-full text-left text-[12px]">
            <tbody className="divide-y divide-white/[0.06]">
              <tr>
                <td className="w-40 text-zinc-500 font-mono">{chips([mod, 'K'])}</td>
                <td className="pl-2 text-zinc-200">Command palette</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono"><kbd className={KBD_CLASS}>Space</kbd></td>
                <td className="pl-2 text-zinc-200">Play / Pause</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono"><kbd className={KBD_CLASS}>M</kbd></td>
                <td className="pl-2 text-zinc-200">Metronome toggle</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono"><kbd className={KBD_CLASS}>T</kbd></td>
                <td className="pl-2 text-zinc-200">Tap Tempo</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono">
                  <span className="flex items-center gap-1">
                    <kbd className={KBD_CLASS}>[</kbd>
                    <span className="text-zinc-600 text-[10px]"> / </span>
                    <kbd className={KBD_CLASS}>]</kbd>
                  </span>
                </td>
                <td className="pl-2 text-zinc-200">BPM −5 / +5</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono">{numberKeys()}</td>
                <td className="pl-2 text-zinc-200">Switch rooms</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono"><kbd className={KBD_CLASS}>?</kbd></td>
                <td className="pl-2 text-zinc-200">Shortcuts Cheat Sheet</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono">
                  <span className="flex items-center gap-1">
                    <kbd className={KBD_CLASS}>←</kbd>
                    <span className="text-zinc-600 text-[10px]"> / </span>
                    <kbd className={KBD_CLASS}>→</kbd>
                  </span>
                </td>
                <td className="pl-2 text-zinc-200">Previous / Next progression bar</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono">{chips([mod, 'Z'])}</td>
                <td className="pl-2 text-zinc-200">Undo (where applicable)</td>
              </tr>
              <tr>
                <td className="w-40 text-zinc-500 font-mono">
                  <span className="flex items-center gap-2">
                    {chips([mod, 'Shift', 'Z'])}
                    <span className="text-zinc-600 text-[10px]">or</span>
                    {chips([mod, 'Y'])}
                  </span>
                </td>
                <td className="pl-2 text-zinc-200">Redo</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="border-t border-white/[0.07] px-4 py-3">
          <p className="text-[11px] text-zinc-500">
            Text inputs are ignored for transport shortcuts. Press <kbd className={KBD_CLASS}>Escape</kbd> or click × to close.
          </p>
        </div>
      </div>
    </div>
  );
};
