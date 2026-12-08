export type ToolMode = 'brush' | 'eraser' | 'pan';

export type EditOperation =
  | 'remove'
  | 'recolor'
  | 'relight'
  | 'blur'
  | 'sharpen'
  | 'desaturate'
  | 'pixelate'
  | 'tint_backdrop'
  | 'unsupported_generation';

export interface EditRecipe {
  operation: EditOperation;
  applyOutsideMask: boolean;
  targetColorHex: string;
  colorPreserveLuminance: boolean;
  intensity: number;
  exposureDelta: number;
  contrastDelta: number;
  warmthDelta: number;
  saturationDelta: number;
  blurRadius: number;
  sharpenAmount: number;
  pixelSize: number;
  healDetailPreservation: number;
  summary: string;
  supportedInFreeMode: boolean;
  advisoryNote: string;
}

export interface HistoryEntry {
  id: string;
  imageUrl: string;
  thumbnailUrl: string;
  prompt: string;
  summary: string;
  operation: EditOperation | 'original';
  createdAt: number;
}

export interface SampleImage {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  suggestedPrompts: string[];
}

export type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';
