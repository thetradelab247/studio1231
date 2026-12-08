import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Columns2,
  Upload,
  Download,
  ImagePlus,
} from 'lucide-react';
import { SAMPLE_IMAGES } from './data/sampleImages';
import {
  EditRecipe,
  ExportFormat,
  HistoryEntry,
  SampleImage,
  ToolMode,
} from './types/editor';
import {
  applyEditRecipeToCanvas,
  createThumbnailDataUrl,
  exportCanvasImage,
  hasPaintedMask,
  invertMaskCanvas,
  loadImageElement,
  preparePlannerPayload,
} from './engine/pixelEngine';
import { ToolRail } from './components/ToolRail';
import { CanvasStage } from './components/CanvasStage';
import { RightInspector } from './components/RightInspector';
import { ExportModal } from './components/ExportModal';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);

  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [docMeta, setDocMeta] = useState<{
    name: string;
    width: number;
    height: number;
    samplePrompts: string[];
  } | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);

  const [canvasVersion, setCanvasVersion] = useState(0);
  const [maskVersion, setMaskVersion] = useState(0);
  const [hasMask, setHasMask] = useState(false);

  const [tool, setTool] = useState<ToolMode>('brush');
  const [brushSize, setBrushSize] = useState(56);
  const [feather, setFeather] = useState(35);
  const [maskOpacity, setMaskOpacity] = useState(50);
  const [showMask, setShowMask] = useState(true);

  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });

  const [compareMode, setCompareMode] = useState(false);
  const [compareTarget, setCompareTarget] = useState<'original' | 'previous'>('previous');
  const [comparePosition, setComparePosition] = useState(50);

  const [prompt, setPrompt] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [failedSamples, setFailedSamples] = useState<Record<string, boolean>>({});

  const computeFitZoom = useCallback((imgW: number, imgH: number) => {
    const el = stageWrapperRef.current;
    const availW = el ? el.clientWidth - 72 : window.innerWidth - 470;
    const availH = el ? el.clientHeight - 72 : window.innerHeight - 130;
    const fit = Math.min(availW / imgW, availH / imgH, 1);
    return Math.max(0.15, Number(fit.toFixed(3)));
  }, []);

  const loadSourceImage = useCallback(
    async (srcUrl: string, name: string, samplePrompts: string[] = []) => {
      try {
        setIsProcessing(true);
        setStatusMessage(null);
        const img = await loadImageElement(srcUrl);

        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.drawImage(img, 0, 0);

        const mask = document.createElement('canvas');
        mask.width = img.naturalWidth;
        mask.height = img.naturalHeight;

        activeCanvasRef.current = canvas;
        maskCanvasRef.current = mask;

        const fullDataUrl = canvas.toDataURL('image/png');
        const thumbUrl = createThumbnailDataUrl(canvas);

        const initialEntry: HistoryEntry = {
          id: `step-${Date.now()}`,
          imageUrl: fullDataUrl,
          thumbnailUrl: thumbUrl,
          prompt: 'Original',
          summary: `${img.naturalWidth} × ${img.naturalHeight} px`,
          operation: 'original',
          createdAt: Date.now(),
        };

        setDocMeta({
          name,
          width: img.naturalWidth,
          height: img.naturalHeight,
          samplePrompts,
        });
        setHistory([initialEntry]);
        setHistoryIndex(0);
        setHasMask(false);
        setShowMask(true);
        setCompareMode(false);
        setPrompt('');
        setPanOffset({ x: 0, y: 0 });
        setCanvasVersion((v) => v + 1);
        setMaskVersion((v) => v + 1);

        // Wait a frame for stageWrapperRef dimensions if transitioning from zero-state
        requestAnimationFrame(() => {
          setZoom(computeFitZoom(img.naturalWidth, img.naturalHeight));
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to load image.',
        });
      } finally {
        setIsProcessing(false);
      }
    },
    [computeFitZoom]
  );

  const handleFileSelected = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setStatusMessage({
          type: 'error',
          text: 'Please choose a valid PNG, JPEG, or WebP image file.',
        });
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          loadSourceImage(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    },
    [loadSourceImage]
  );

  const handleSelectHistory = useCallback(
    async (index: number) => {
      const target = history[index];
      if (!target || !activeCanvasRef.current) return;
      try {
        const img = await loadImageElement(target.imageUrl);
        const ctx = activeCanvasRef.current.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, activeCanvasRef.current.width, activeCanvasRef.current.height);
          ctx.drawImage(img, 0, 0);
        }
        setHistoryIndex(index);
        setCanvasVersion((v) => v + 1);
      } catch {
        setStatusMessage({ type: 'error', text: 'Could not restore history snapshot.' });
      }
    },
    [history]
  );

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      handleSelectHistory(historyIndex - 1);
    }
  }, [historyIndex, handleSelectHistory]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      handleSelectHistory(historyIndex + 1);
    }
  }, [historyIndex, history.length, handleSelectHistory]);

  const handleClearMask = useCallback(() => {
    const mask = maskCanvasRef.current;
    if (!mask) return;
    const ctx = mask.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, mask.width, mask.height);
    }
    setHasMask(false);
    setMaskVersion((v) => v + 1);
  }, []);

  const handleInvertMask = useCallback(() => {
    const mask = maskCanvasRef.current;
    if (!mask) return;
    invertMaskCanvas(mask);
    setHasMask(hasPaintedMask(mask));
    setMaskVersion((v) => v + 1);
  }, []);

  const handleMaskStrokeEnd = useCallback(() => {
    if (maskCanvasRef.current) {
      setHasMask(hasPaintedMask(maskCanvasRef.current));
      setMaskVersion((v) => v + 1);
    }
  }, []);

  const handleFitScreen = useCallback(() => {
    if (!docMeta) return;
    setPanOffset({ x: 0, y: 0 });
    setZoom(computeFitZoom(docMeta.width, docMeta.height));
  }, [docMeta, computeFitZoom]);

  const handleApplyEdit = useCallback(async () => {
    const source = activeCanvasRef.current;
    const mask = maskCanvasRef.current;
    if (!source || !mask || !docMeta || !prompt.trim()) return;

    setIsProcessing(true);
    setStatusMessage(null);

    try {
      const maskActive = hasPaintedMask(mask);
      const { previewImageBase64, maskOverlayBase64 } = preparePlannerPayload(
        source,
        mask,
        maskActive
      );

      const response = await fetch('/api/plan-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previewImageBase64,
          maskOverlayBase64,
          hasMask: maskActive,
          prompt: prompt.trim(),
          imageWidth: docMeta.width,
          imageHeight: docMeta.height,
        }),
      });

      const data = (await response.json()) as {
        recipe?: EditRecipe;
        error?: string;
      };

      if (!response.ok || !data.recipe) {
        throw new Error(data.error || 'AI edit planner returned an unexpected response.');
      }

      const recipe = data.recipe;

      if (!recipe.supportedInFreeMode || recipe.operation === 'unsupported_generation') {
        setStatusMessage({
          type: 'warning',
          text:
            recipe.advisoryNote ||
            'Free-tier studio mode specializes in removal, recoloring, relighting, blur, sharpening, and pixelation rather than generating brand-new objects.',
        });
        return;
      }

      // Render full-resolution pixel & content-aware heal pass
      const updatedCanvas = applyEditRecipeToCanvas(source, mask, maskActive, recipe);
      const sCtx = source.getContext('2d');
      if (sCtx) {
        sCtx.clearRect(0, 0, source.width, source.height);
        sCtx.drawImage(updatedCanvas, 0, 0);
      }

      const nextUrl = source.toDataURL('image/png');
      const nextThumb = createThumbnailDataUrl(source);
      const nextEntry: HistoryEntry = {
        id: `step-${Date.now()}`,
        imageUrl: nextUrl,
        thumbnailUrl: nextThumb,
        prompt: prompt.trim(),
        summary: recipe.summary,
        operation: recipe.operation,
        createdAt: Date.now(),
      };

      const truncatedHistory = history.slice(0, historyIndex + 1);
      const nextHistory = [...truncatedHistory, nextEntry];

      setHistory(nextHistory);
      setHistoryIndex(nextHistory.length - 1);
      setCanvasVersion((v) => v + 1);
      setStatusMessage({
        type: 'info',
        text: `${recipe.summary}${recipe.advisoryNote ? ` — ${recipe.advisoryNote}` : ''}`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to apply AI edit.',
      });
    } finally {
      setIsProcessing(false);
    }
  }, [docMeta, prompt, history, historyIndex]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (!docMeta) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'b':
          setTool('brush');
          break;
        case 'e':
          setTool('eraser');
          break;
        case 'h':
          setTool('pan');
          break;
        case 'm':
          setShowMask((s) => !s);
          break;
        case 'i':
          handleInvertMask();
          break;
        case 'c':
          handleClearMask();
          break;
        case '0':
          handleFitScreen();
          break;
        case '\\':
          if (history.length > 1) {
            setCompareMode((c) => !c);
          }
          break;
        case '[':
          setBrushSize((s) => Math.max(6, s - 8));
          break;
        case ']':
          setBrushSize((s) => Math.min(240, s + 8));
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    docMeta,
    handleUndo,
    handleRedo,
    handleInvertMask,
    handleClearMask,
    handleFitScreen,
    history.length,
  ]);

  const compareUrl =
    history.length > 1
      ? compareTarget === 'original'
        ? history[0]?.imageUrl ?? null
        : history[Math.max(0, historyIndex - 1)]?.imageUrl ?? null
      : null;

  const compareLabel =
    compareTarget === 'original' ? 'Original' : `Step ${Math.max(1, historyIndex)}`;

  const handleExport = (format: ExportFormat, quality: number) => {
    if (!activeCanvasRef.current || !docMeta) return;
    exportCanvasImage(activeCanvasRef.current, docMeta.name, format, quality);
  };

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        handleFileSelected(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Single-Row Studio Top Bar */}
      <header className="h-14 shrink-0 px-5 border-b border-zinc-800/80 bg-[#121215] flex items-center justify-between gap-8">
        <span className="text-base font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
          Kroma Studio
        </span>

        {docMeta ? (
          <div className="flex items-center gap-4 min-w-0">
            <div className="hidden lg:flex items-center gap-2 text-xs text-zinc-400 truncate max-w-md">
              <span className="text-zinc-200 font-medium truncate">{docMeta.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono whitespace-nowrap">
                {docMeta.width} × {docMeta.height}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono whitespace-nowrap">{Math.round(zoom * 100)}%</span>
            </div>

            <div className="flex items-center gap-1 border-l border-zinc-800 pl-4">
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyIndex <= 0}
                title="Undo (Cmd/Ctrl+Z)"
                aria-label="Undo"
                className="p-2 rounded-md text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={historyIndex >= history.length - 1}
                title="Redo (Cmd/Ctrl+Shift+Z)"
                aria-label="Redo"
                className="p-2 rounded-md text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>

            {history.length > 1 && (
              <div className="flex items-center gap-1.5 border-l border-zinc-800 pl-4">
                <button
                  type="button"
                  onClick={() => setCompareMode((c) => !c)}
                  title="Split Before/After View (\)"
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    compareMode
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-800'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>Compare</span>
                </button>

                {compareMode && (
                  <div className="flex items-center p-0.5 bg-[#09090B] border border-zinc-800 rounded-md">
                    <button
                      type="button"
                      onClick={() => setCompareTarget('previous')}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                        compareTarget === 'previous'
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareTarget('original')}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                        compareTarget === 'original'
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Original
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-zinc-500 hidden sm:block whitespace-nowrap">
            Free-Tier AI Mask &amp; Pixel Precision Studio
          </div>
        )}

        <div className="flex items-center gap-2.5 shrink-0">
          {docMeta ? (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Open Image</span>
              </button>
              <button
                type="button"
                onClick={() => setIsExportOpen(true)}
                className="px-4 py-1.5 text-xs font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Photo</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      {!docMeta ? (
        <main className="flex-1 overflow-y-auto studio-scroll darkroom-stage-bg flex items-center justify-center p-8">
          <div className="w-full max-w-4xl space-y-10">
            {/* Hero Upload Dropzone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`rounded-2xl border border-dashed transition-colors p-10 text-center cursor-pointer bg-[#121215]/90 ${
                isDraggingFile
                  ? 'border-blue-500 bg-blue-950/15'
                  : 'border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-zinc-900 border border-zinc-800 mx-auto flex items-center justify-center mb-4">
                <Upload className="w-5 h-5 text-zinc-300" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
                Precision mask editing without clutter
              </h1>
              <p className="text-sm text-zinc-400 mt-2 max-w-lg mx-auto leading-relaxed">
                Drop a PNG, JPEG, or WebP photograph here to paint a feathered mask, describe
                your edit in plain language, and export at full native resolution.
              </p>
              <div className="mt-6">
                <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold">
                  Select Photo from Device
                </span>
              </div>
            </div>

            {/* Starter Studio Photographs */}
            <section className="space-y-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-medium text-zinc-300">
                  Or start with a studio sample
                </h2>
                <span className="text-xs text-zinc-500">
                  Click any photograph to open in the darkroom
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {SAMPLE_IMAGES.map((sample: SampleImage) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() =>
                      loadSourceImage(sample.url, `${sample.id}.jpg`, sample.suggestedPrompts)
                    }
                    className="group text-left rounded-xl bg-[#121215] border border-zinc-800/80 hover:border-zinc-600 overflow-hidden transition-colors cursor-pointer"
                  >
                    <div className="aspect-4/3 bg-zinc-900 overflow-hidden relative">
                      {!failedSamples[sample.id] ? (
                        <img
                          src={sample.url}
                          alt={sample.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedSamples((prev) => ({ ...prev, [sample.id]: true }))
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-zinc-800 via-zinc-900 to-zinc-950 flex items-center justify-center p-4">
                          <span className="text-xs text-zinc-400 font-medium">{sample.title}</span>
                        </div>
                      )}
                    </div>
                    <div className="p-3.5">
                      <p className="text-sm font-medium text-zinc-100">{sample.title}</p>
                      <p className="text-xs text-zinc-500 mt-0.5">{sample.subtitle}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </main>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <ToolRail
            tool={tool}
            onToolChange={setTool}
            showMask={showMask}
            onToggleMask={() => setShowMask((s) => !s)}
            onInvertMask={handleInvertMask}
            onClearMask={handleClearMask}
            onZoomIn={() => setZoom((z) => Math.min(4, Number((z * 1.2).toFixed(3))))}
            onZoomOut={() => setZoom((z) => Math.max(0.15, Number((z / 1.2).toFixed(3))))}
            onFitScreen={handleFitScreen}
            hasMask={hasMask}
          />

          <div ref={stageWrapperRef} className="flex-1 flex min-w-0 h-full relative">
            <CanvasStage
              activeCanvas={activeCanvasRef.current}
              maskCanvas={maskCanvasRef.current}
              compareImageUrl={compareUrl}
              compareLabel={compareLabel}
              compareMode={compareMode}
              comparePosition={comparePosition}
              onComparePositionChange={setComparePosition}
              tool={tool}
              brushSize={brushSize}
              feather={feather}
              maskOpacity={maskOpacity}
              showMask={showMask}
              zoom={zoom}
              panOffset={panOffset}
              onZoomChange={setZoom}
              onPanChange={setPanOffset}
              onMaskStrokeEnd={handleMaskStrokeEnd}
              canvasVersion={canvasVersion}
              maskVersion={maskVersion}
              isProcessing={isProcessing}
            />
          </div>

          <RightInspector
            tool={tool}
            brushSize={brushSize}
            feather={feather}
            maskOpacity={maskOpacity}
            hasMask={hasMask}
            onBrushSizeChange={setBrushSize}
            onFeatherChange={setFeather}
            onMaskOpacityChange={setMaskOpacity}
            prompt={prompt}
            onPromptChange={setPrompt}
            onApplyEdit={handleApplyEdit}
            isProcessing={isProcessing}
            statusMessage={statusMessage}
            suggestedPrompts={docMeta.samplePrompts}
            history={history}
            historyIndex={historyIndex}
            onSelectHistory={handleSelectHistory}
          />
        </div>
      )}

      {/* Drag-over overlay when editing an active photo */}
      {isDraggingFile && docMeta && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-xs border-2 border-dashed border-blue-500 m-4 rounded-2xl flex items-center justify-center pointer-events-none">
          <p className="text-base font-medium text-zinc-100">
            Drop photo to open in Kroma Studio
          </p>
        </div>
      )}

      {docMeta && (
        <ExportModal
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
          width={docMeta.width}
          height={docMeta.height}
          filename={docMeta.name}
          onExport={handleExport}
        />
      )}
    </div>
  );
}
