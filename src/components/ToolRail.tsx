import React from 'react';
import {
  Paintbrush,
  Eraser,
  Hand,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  Contrast,
  Trash2,
} from 'lucide-react';
import { ToolMode } from '../types/editor';

interface ToolRailProps {
  tool: ToolMode;
  onToolChange: (tool: ToolMode) => void;
  showMask: boolean;
  onToggleMask: () => void;
  onInvertMask: () => void;
  onClearMask: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitScreen: () => void;
  hasMask: boolean;
}

export const ToolRail: React.FC<ToolRailProps> = ({
  tool,
  onToolChange,
  showMask,
  onToggleMask,
  onInvertMask,
  onClearMask,
  onZoomIn,
  onZoomOut,
  onFitScreen,
  hasMask,
}) => {
  const toolButtonClass = (active: boolean) =>
    `w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
      active
        ? 'bg-zinc-100 text-zinc-950'
        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80'
    }`;

  const actionButtonClass =
    'w-10 h-10 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer';

  return (
    <nav
      aria-label="Editing tools"
      className="w-14 shrink-0 h-full bg-[#121215] border-r border-zinc-800/80 py-3 flex flex-col items-center justify-between"
    >
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => onToolChange('brush')}
          title="Mask Brush (B)"
          aria-label="Mask Brush"
          className={toolButtonClass(tool === 'brush')}
        >
          <Paintbrush className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onToolChange('eraser')}
          title="Mask Eraser (E)"
          aria-label="Mask Eraser"
          className={toolButtonClass(tool === 'eraser')}
        >
          <Eraser className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onToolChange('pan')}
          title="Pan Canvas (H or Hold Space)"
          aria-label="Pan Canvas"
          className={toolButtonClass(tool === 'pan')}
        >
          <Hand className="w-4 h-4" />
        </button>

        <div className="w-6 h-px bg-zinc-800 my-2" />

        <button
          type="button"
          onClick={onZoomIn}
          title="Zoom In"
          aria-label="Zoom In"
          className={actionButtonClass}
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          title="Zoom Out"
          aria-label="Zoom Out"
          className={actionButtonClass}
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onFitScreen}
          title="Fit to Screen (0)"
          aria-label="Fit to Screen"
          className={actionButtonClass}
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <div className="w-6 h-px bg-zinc-800 mb-1" />
        <button
          type="button"
          onClick={onToggleMask}
          title={showMask ? 'Hide Mask Overlay (M)' : 'Show Mask Overlay (M)'}
          aria-label="Toggle Mask Overlay"
          className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
            showMask
              ? 'text-rose-400 bg-rose-500/10 hover:bg-rose-500/20'
              : 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/80'
          }`}
        >
          {showMask ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onInvertMask}
          title="Invert Mask (I)"
          aria-label="Invert Mask"
          className={actionButtonClass}
        >
          <Contrast className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClearMask}
          disabled={!hasMask}
          title="Clear Mask (C)"
          aria-label="Clear Mask"
          className={actionButtonClass}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
};
