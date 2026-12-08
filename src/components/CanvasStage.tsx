import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { ToolMode } from '../types/editor';

interface CanvasStageProps {
  activeCanvas: HTMLCanvasElement | null;
  maskCanvas: HTMLCanvasElement | null;
  compareImageUrl: string | null;
  compareLabel: string;
  compareMode: boolean;
  comparePosition: number;
  onComparePositionChange: (pos: number) => void;
  tool: ToolMode;
  brushSize: number;
  feather: number;
  maskOpacity: number;
  showMask: boolean;
  zoom: number;
  panOffset: { x: number; y: number };
  onZoomChange: (newZoom: number) => void;
  onPanChange: (offset: { x: number; y: number }) => void;
  onMaskStrokeEnd: () => void;
  canvasVersion: number;
  maskVersion: number;
  isProcessing: boolean;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  activeCanvas,
  maskCanvas,
  compareImageUrl,
  compareLabel,
  compareMode,
  comparePosition,
  onComparePositionChange,
  tool,
  brushSize,
  feather,
  maskOpacity,
  showMask,
  zoom,
  panOffset,
  onZoomChange,
  onPanChange,
  onMaskStrokeEnd,
  canvasVersion,
  maskVersion,
  isProcessing,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const displayMaskRef = useRef<HTMLCanvasElement>(null);

  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);

  const lastImagePtRef = useRef<{ x: number; y: number } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  const effectiveTool: ToolMode = spacePressed ? 'pan' : tool;

  // Sync display canvases whenever activeCanvas or maskCanvas mutates
  useEffect(() => {
    const disp = displayCanvasRef.current;
    if (!disp || !activeCanvas) return;
    if (disp.width !== activeCanvas.width || disp.height !== activeCanvas.height) {
      disp.width = activeCanvas.width;
      disp.height = activeCanvas.height;
    }
    const ctx = disp.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, disp.width, disp.height);
      ctx.drawImage(activeCanvas, 0, 0);
    }
  }, [activeCanvas, canvasVersion]);

  useEffect(() => {
    const dispMask = displayMaskRef.current;
    if (!dispMask || !maskCanvas) return;
    if (dispMask.width !== maskCanvas.width || dispMask.height !== maskCanvas.height) {
      dispMask.width = maskCanvas.width;
      dispMask.height = maskCanvas.height;
    }
    const ctx = dispMask.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, dispMask.width, dispMask.height);
      ctx.drawImage(maskCanvas, 0, 0);
    }
  }, [maskCanvas, maskVersion]);

  // Spacebar temporary pan shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  const clientToImageCoords = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const disp = displayCanvasRef.current;
      if (!disp) return null;
      const rect = disp.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const x = ((clientX - rect.left) / rect.width) * disp.width;
      const y = ((clientY - rect.top) / rect.height) * disp.height;
      return { x, y };
    },
    []
  );

  const stampDab = useCallback(
    (ctx: CanvasRenderingContext2D, x: number, y: number, mode: 'brush' | 'eraser') => {
      const radius = Math.max(1, brushSize / 2);
      const innerRatio = Math.max(0, 1 - feather / 100) * 0.92;

      ctx.save();
      ctx.globalCompositeOperation = mode === 'eraser' ? 'destination-out' : 'source-over';

      const grad = ctx.createRadialGradient(x, y, radius * innerRatio, x, y, radius);
      if (mode === 'eraser') {
        grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        grad.addColorStop(0, 'rgba(244, 63, 94, 1)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
    [brushSize, feather]
  );

  const paintStrokeSegment = useCallback(
    (from: { x: number; y: number }, to: { x: number; y: number }, mode: 'brush' | 'eraser') => {
      if (!maskCanvas) return;
      const ctx = maskCanvas.getContext('2d');
      if (!ctx) return;

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.max(1.5, brushSize * 0.14);
      const steps = Math.max(1, Math.ceil(dist / step));

      for (let i = 0; i <= steps; i++) {
        const t = steps === 0 ? 0 : i / steps;
        stampDab(ctx, from.x + dx * t, from.y + dy * t, mode);
      }

      // Mirror immediately to displayMaskRef for zero-lag painting
      const dispMask = displayMaskRef.current;
      if (dispMask) {
        const dCtx = dispMask.getContext('2d');
        if (dCtx) {
          dCtx.clearRect(0, 0, dispMask.width, dispMask.height);
          dCtx.drawImage(maskCanvas, 0, 0);
        }
      }
    },
    [maskCanvas, brushSize, stampDab]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeCanvas || isProcessing) return;

    // Middle mouse button or pan tool
    if (e.button === 1 || effectiveTool === 'pan') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        origX: panOffset.x,
        origY: panOffset.y,
      };
      return;
    }

    if (e.button !== 0 || compareMode) return;

    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    lastImagePtRef.current = pt;
    paintStrokeSegment(pt, pt, effectiveTool === 'eraser' ? 'eraser' : 'brush');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (vp) {
      const vpRect = vp.getBoundingClientRect();
      setCursorPos({ x: e.clientX - vpRect.left, y: e.clientY - vpRect.top });
    }

    if (isDraggingSplit && displayCanvasRef.current) {
      const rect = displayCanvasRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      onComparePositionChange(Math.min(100, Math.max(0, pct)));
      return;
    }

    if (isPanning && panStartRef.current) {
      onPanChange({
        x: panStartRef.current.origX + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.origY + (e.clientY - panStartRef.current.y),
      });
      return;
    }

    if (isDrawing && lastImagePtRef.current) {
      const pt = clientToImageCoords(e.clientX, e.clientY);
      if (!pt) return;
      paintStrokeSegment(
        lastImagePtRef.current,
        pt,
        effectiveTool === 'eraser' ? 'eraser' : 'brush'
      );
      lastImagePtRef.current = pt;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplit) {
      setIsDraggingSplit(false);
    }
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
    }
    if (isDrawing) {
      setIsDrawing(false);
      lastImagePtRef.current = null;
      onMaskStrokeEnd();
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!activeCanvas) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(4, Math.max(0.15, Number((zoom * factor).toFixed(3))));
    onZoomChange(nextZoom);
  };

  const cursorDiameter = Math.max(6, brushSize * zoom);
  const showBrushRing =
    Boolean(activeCanvas) &&
    !compareMode &&
    !isProcessing &&
    effectiveTool !== 'pan' &&
    cursorPos !== null;

  return (
    <div
      ref={viewportRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        setCursorPos(null);
      }}
      onWheel={handleWheel}
      className={`relative flex-1 h-full overflow-hidden darkroom-stage-bg select-none flex items-center justify-center ${
        effectiveTool === 'pan'
          ? isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : compareMode
            ? 'cursor-default'
            : 'cursor-none'
      }`}
    >
      {activeCanvas && (
        <div
          className="relative shadow-[0_24px_80px_rgba(0,0,0,0.75)] ring-1 ring-white/10"
          style={{
            width: activeCanvas.width,
            height: activeCanvas.height,
            transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            willChange: 'transform',
          }}
        >
          {/* Active edited canvas */}
          <canvas
            ref={displayCanvasRef}
            className="block w-full h-full pointer-events-none"
          />

          {/* Before / After Split Comparison Layer */}
          {compareMode && compareImageUrl && (
            <>
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{
                  clipPath: `inset(0 ${100 - comparePosition}% 0 0)`,
                }}
              >
                <img
                  src={compareImageUrl}
                  alt={compareLabel}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover select-none"
                  draggable={false}
                />
              </div>

              {/* Vertical Split Divider & Grab Handle */}
              <div
                className="absolute top-0 bottom-0 z-20"
                style={{ left: `${comparePosition}%` }}
              >
                <div className="absolute inset-y-0 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_12px_rgba(0,0,0,0.85)] pointer-events-none" />
                <button
                  type="button"
                  aria-label="Drag comparison slider"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsDraggingSplit(true);
                  }}
                  style={{ transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
                  className="absolute top-1/2 left-0 w-9 h-9 rounded-full bg-zinc-950/90 border border-white/80 text-white flex items-center justify-center shadow-lg hover:bg-zinc-900 cursor-ew-resize"
                >
                  <MoveHorizontal className="w-4 h-4" />
                </button>
              </div>
            </>
          )}

          {/* Painted Mask Overlay */}
          <canvas
            ref={displayMaskRef}
            className="absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-150"
            style={{
              opacity: showMask && !compareMode ? maskOpacity / 100 : 0,
            }}
          />
        </div>
      )}

      {/* Split Comparison Labels (screen-space so they remain crisp regardless of zoom) */}
      {compareMode && compareImageUrl && (
        <div className="pointer-events-none absolute top-4 inset-x-4 flex items-center justify-between text-xs font-medium text-zinc-200 z-20">
          <span className="px-2.5 py-1 bg-zinc-950/85 border border-zinc-800 rounded">
            Before ({compareLabel})
          </span>
          <span className="px-2.5 py-1 bg-zinc-950/85 border border-zinc-800 rounded">
            After (Active)
          </span>
        </div>
      )}

      {/* Custom Precision Brush Ring Cursor */}
      {showBrushRing && cursorPos && (
        <div
          className="pointer-events-none absolute z-30 rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
          style={{
            width: cursorDiameter,
            height: cursorDiameter,
            left: cursorPos.x,
            top: cursorPos.y,
            transform: 'translate(-50%, -50%)',
          }}
        >
          {feather > 10 && (
            <div
              className="absolute inset-0 m-auto rounded-full border border-dashed border-rose-400/75"
              style={{
                width: `${Math.max(10, 100 - feather)}%`,
                height: `${Math.max(10, 100 - feather)}%`,
              }}
            />
          )}
        </div>
      )}

      {/* Processing Backdrop */}
      {isProcessing && (
        <div className="absolute inset-0 z-40 bg-zinc-950/60 backdrop-blur-[2px] flex items-center justify-center">
          <div className="px-5 py-3.5 bg-[#121215] border border-zinc-800 rounded-lg flex items-center gap-3 shadow-2xl">
            <div className="w-4 h-4 rounded-full border-2 border-zinc-600 border-t-zinc-100 animate-spin" />
            <span className="text-sm font-medium text-zinc-100">
              Analyzing mask and rendering at full resolution...
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
