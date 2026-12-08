import React from 'react';
import { History, Wand2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { HistoryEntry, ToolMode } from '../types/editor';

interface RightInspectorProps {
  tool: ToolMode;
  brushSize: number;
  feather: number;
  maskOpacity: number;
  hasMask: boolean;
  onBrushSizeChange: (val: number) => void;
  onFeatherChange: (val: number) => void;
  onMaskOpacityChange: (val: number) => void;
  prompt: string;
  onPromptChange: (val: string) => void;
  onApplyEdit: () => void;
  isProcessing: boolean;
  statusMessage: { type: 'info' | 'warning' | 'error'; text: string } | null;
  suggestedPrompts: string[];
  history: HistoryEntry[];
  historyIndex: number;
  onSelectHistory: (index: number) => void;
}

const QUICK_PRESETS = [
  { label: 'Remove object', prompt: 'Remove the masked object seamlessly' },
  { label: 'Recolor', prompt: 'Recolor this region to deep emerald green' },
  { label: 'Blur background', prompt: 'Blur the background smoothly outside the mask' },
  { label: 'Warm light', prompt: 'Add warm golden light and lift exposure gently' },
  { label: 'B&W surround', prompt: 'Make everything outside the mask black and white' },
  { label: 'Pixelate', prompt: 'Pixelate this area cleanly for privacy' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  tool,
  brushSize,
  feather,
  maskOpacity,
  hasMask,
  onBrushSizeChange,
  onFeatherChange,
  onMaskOpacityChange,
  prompt,
  onPromptChange,
  onApplyEdit,
  isProcessing,
  statusMessage,
  suggestedPrompts,
  history,
  historyIndex,
  onSelectHistory,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isProcessing && prompt.trim()) {
        onApplyEdit();
      }
    }
  };

  return (
    <aside className="w-[340px] shrink-0 h-full bg-[#121215] border-l border-zinc-800/80 flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-zinc-800/80">
        {/* Mask Brush Settings */}
        <section className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-zinc-300">
              Mask Brush
            </h2>
            <span className="text-xs text-zinc-500">
              {tool === 'eraser' ? 'Eraser' : tool === 'pan' ? 'Pan' : 'Paint'}
              <span aria-hidden="true"> · </span>
              {hasMask ? 'Mask active' : 'No mask'}
            </span>
          </div>

          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="brush-size" className="text-zinc-400">
                  Brush Size
                </label>
                <span className="font-mono text-zinc-200">{brushSize}px</span>
              </div>
              <input
                id="brush-size"
                type="range"
                min={6}
                max={240}
                value={brushSize}
                onChange={(e) => onBrushSizeChange(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="brush-feather" className="text-zinc-400">
                  Edge Feather
                </label>
                <span className="font-mono text-zinc-200">{feather}%</span>
              </div>
              <input
                id="brush-feather"
                type="range"
                min={0}
                max={100}
                value={feather}
                onChange={(e) => onFeatherChange(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="mask-opacity" className="text-zinc-400">
                  Mask Tint Opacity
                </label>
                <span className="font-mono text-zinc-200">{maskOpacity}%</span>
              </div>
              <input
                id="mask-opacity"
                type="range"
                min={15}
                max={85}
                value={maskOpacity}
                onChange={(e) => onMaskOpacityChange(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>
          </div>
        </section>

        {/* AI Prompt & Inpaint Controls */}
        <section className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-zinc-300">
              AI Edit Instruction
            </h2>
            <span className="text-xs text-zinc-500">Free Gemini Planner</span>
          </div>

          <div className="space-y-2.5">
            <textarea
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={3}
              placeholder={
                hasMask
                  ? 'Describe how to edit the masked region (e.g., "remove this object", "turn fabric navy blue", "blur surroundings")...'
                  : 'Brush over an area first, or describe a whole-image lighting/tone edit...'
              }
              className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500 resize-none"
            />

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onPromptChange(preset.prompt)}
                  className="px-2.5 py-1 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-md transition-colors whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {suggestedPrompts.length > 0 && (
              <div className="pt-1 space-y-1">
                <p className="text-xs text-zinc-500">Try on this photo:</p>
                <div className="flex flex-col gap-1">
                  {suggestedPrompts.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => onPromptChange(item)}
                      className="text-left text-xs text-zinc-400 hover:text-zinc-100 transition-colors truncate"
                    >
                      → {item}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onApplyEdit}
              disabled={isProcessing || !prompt.trim()}
              className="w-full py-2.5 px-4 rounded-lg bg-zinc-100 text-zinc-950 font-semibold text-sm hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Wand2 className="w-4 h-4" />
              <span>{isProcessing ? 'Rendering Edit...' : 'Apply AI Edit'}</span>
            </button>
          </div>

          {statusMessage && (
            <div
              className={`p-3 rounded-lg border text-xs leading-relaxed flex items-start gap-2.5 ${
                statusMessage.type === 'error'
                  ? 'bg-red-950/30 border-red-900/60 text-red-200'
                  : statusMessage.type === 'warning'
                    ? 'bg-amber-950/30 border-amber-900/60 text-amber-200'
                    : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              {statusMessage.type === 'info' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}
        </section>

        {/* Non-Destructive Edit History Stack */}
        <section className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-zinc-300 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-zinc-400" />
              <span>Edit History</span>
            </h2>
            <span className="font-mono text-xs text-zinc-500">
              {historyIndex + 1}/{history.length}
            </span>
          </div>

          <div className="space-y-1.5">
            {history.map((entry, idx) => {
              const isActive = idx === historyIndex;
              const isFuture = idx > historyIndex;
              const timeStr = new Date(entry.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectHistory(idx)}
                  className={`w-full text-left p-2 rounded-lg border transition-colors flex items-center gap-3 cursor-pointer ${
                    isActive
                      ? 'bg-zinc-800/80 border-zinc-600 text-zinc-100'
                      : isFuture
                        ? 'bg-transparent border-zinc-900 text-zinc-500 opacity-60 hover:opacity-90 hover:border-zinc-800'
                        : 'bg-transparent border-zinc-800/60 text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <img
                    src={entry.thumbnailUrl}
                    alt={entry.summary}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded object-cover bg-zinc-950 shrink-0 border border-zinc-800"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">
                      {entry.operation === 'original' ? 'Original Image' : entry.prompt}
                    </p>
                    <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                      {entry.summary}
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{timeStr}</span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
};
