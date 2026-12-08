import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === "production";
const PORT = isProduction ? Number(process.env.PORT || 3000) : 3000;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const EDIT_RECIPE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    operation: {
      type: Type.STRING,
      description:
        "One of: remove, recolor, relight, blur, sharpen, desaturate, pixelate, tint_backdrop, unsupported_generation",
    },
    applyOutsideMask: {
      type: Type.BOOLEAN,
      description:
        "True when the user wants to edit the surroundings/background outside the painted mask (for example, 'blur the background' when the foreground subject is masked).",
    },
    targetColorHex: {
      type: Type.STRING,
      description:
        "6-digit hex color like #1F5E4B when recoloring or tinting. Empty string if not applicable.",
    },
    colorPreserveLuminance: {
      type: Type.BOOLEAN,
      description:
        "True for realistic surface/material recolor preserving underlying shadows and highlights.",
    },
    intensity: {
      type: Type.NUMBER,
      description: "Effect blend strength between 0.1 and 1.0.",
    },
    exposureDelta: {
      type: Type.NUMBER,
      description: "Brightness/exposure shift between -1.0 and 1.0 (0 for none).",
    },
    contrastDelta: {
      type: Type.NUMBER,
      description: "Contrast shift between -1.0 and 1.0 (0 for none).",
    },
    warmthDelta: {
      type: Type.NUMBER,
      description: "Color temperature shift between -1.0 (cool blue) and 1.0 (warm amber).",
    },
    saturationDelta: {
      type: Type.NUMBER,
      description: "Saturation shift between -1.0 (grayscale) and 1.0 (vivid).",
    },
    blurRadius: {
      type: Type.NUMBER,
      description: "Optical Gaussian/bokeh blur radius in pixels (0 to 45).",
    },
    sharpenAmount: {
      type: Type.NUMBER,
      description: "Detail clarity/sharpen factor (0 to 2.0).",
    },
    pixelSize: {
      type: Type.NUMBER,
      description: "Mosaic block size in pixels (4 to 48) when pixelating/redacting.",
    },
    healDetailPreservation: {
      type: Type.NUMBER,
      description: "Grain/texture blending factor (0.0 to 1.0) for content-aware removal.",
    },
    summary: {
      type: Type.STRING,
      description: "Concise 5-12 word description of the planned edit.",
    },
    supportedInFreeMode: {
      type: Type.BOOLEAN,
      description:
        "True for removal, erasing, healing, recoloring, tinting, relighting, exposure/contrast/warmth adjustments, blurring/bokeh, sharpening, desaturation, pixelation/redaction. False ONLY if user asks to invent/draw a complex brand-new object from scratch (e.g. 'add a giraffe' or 'put a spaceship in the sky').",
    },
    advisoryNote: {
      type: Type.STRING,
      description:
        "Helpful guidance if supportedInFreeMode is false, or brief edge-refinement tip otherwise.",
    },
  },
  required: [
    "operation",
    "applyOutsideMask",
    "targetColorHex",
    "colorPreserveLuminance",
    "intensity",
    "exposureDelta",
    "contrastDelta",
    "warmthDelta",
    "saturationDelta",
    "blurRadius",
    "sharpenAmount",
    "pixelSize",
    "healDetailPreservation",
    "summary",
    "supportedInFreeMode",
    "advisoryNote",
  ],
};

function sanitizeRecipe(raw: Record<string, unknown>) {
  const allowedOps = new Set([
    "remove",
    "recolor",
    "relight",
    "blur",
    "sharpen",
    "desaturate",
    "pixelate",
    "tint_backdrop",
    "unsupported_generation",
  ]);
  const clamp = (val: unknown, min: number, max: number, fallback: number) => {
    const n = typeof val === "number" && Number.isFinite(val) ? val : fallback;
    return Math.min(max, Math.max(min, n));
  };
  const op =
    typeof raw.operation === "string" && allowedOps.has(raw.operation)
      ? raw.operation
      : "relight";
  const hexRaw = typeof raw.targetColorHex === "string" ? raw.targetColorHex.trim() : "";
  const validHex = /^#[0-9a-fA-F]{6}$/.test(hexRaw) ? hexRaw : "";

  return {
    operation: op,
    applyOutsideMask: Boolean(raw.applyOutsideMask),
    targetColorHex: validHex,
    colorPreserveLuminance:
      typeof raw.colorPreserveLuminance === "boolean" ? raw.colorPreserveLuminance : true,
    intensity: clamp(raw.intensity, 0.05, 1.0, 0.85),
    exposureDelta: clamp(raw.exposureDelta, -1.0, 1.0, 0),
    contrastDelta: clamp(raw.contrastDelta, -1.0, 1.0, 0),
    warmthDelta: clamp(raw.warmthDelta, -1.0, 1.0, 0),
    saturationDelta: clamp(raw.saturationDelta, -1.0, 1.0, 0),
    blurRadius: clamp(raw.blurRadius, 0, 45, 0),
    sharpenAmount: clamp(raw.sharpenAmount, 0, 2.0, 0),
    pixelSize: clamp(raw.pixelSize, 4, 48, 16),
    healDetailPreservation: clamp(raw.healDetailPreservation, 0, 1.0, 0.65),
    summary:
      typeof raw.summary === "string" && raw.summary.trim()
        ? raw.summary.trim().slice(0, 120)
        : "Precision masked adjustment",
    supportedInFreeMode:
      typeof raw.supportedInFreeMode === "boolean" ? raw.supportedInFreeMode : true,
    advisoryNote: typeof raw.advisoryNote === "string" ? raw.advisoryNote.trim() : "",
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/plan-edit", async (req, res) => {
    try {
      const {
        previewImageBase64,
        maskOverlayBase64,
        hasMask,
        prompt,
        imageWidth,
        imageHeight,
      } = req.body ?? {};

      if (typeof prompt !== "string" || prompt.trim().length < 2) {
        res.status(400).json({ error: "Please describe the edit you want to apply." });
        return;
      }

      if (typeof previewImageBase64 !== "string" || !previewImageBase64) {
        res.status(400).json({ error: "Source image preview is required." });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini API key is not configured. Check your Settings > Secrets panel.",
        });
        return;
      }

      const cleanImageBase64 = previewImageBase64.replace(/^data:image\/\w+;base64,/, "");
      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [
        {
          inlineData: {
            mimeType: "image/jpeg",
            data: cleanImageBase64,
          },
        },
      ];

      if (typeof maskOverlayBase64 === "string" && maskOverlayBase64.length > 0 && hasMask) {
        const cleanMaskBase64 = maskOverlayBase64.replace(/^data:image\/\w+;base64,/, "");
        parts.push({
          inlineData: {
            mimeType: "image/png",
            data: cleanMaskBase64,
          },
        });
      }

      const systemInstruction = `You are the precision image editing planner for Kroma Studio.
You inspect the user's photograph (Image 1), an optional binary mask (Image 2, where white pixels = painted mask region and black pixels = unmasked region), and the user's natural-language edit request.

Your job is to translate the request into exact calibrated pixel & content-aware processing parameters executed locally at full resolution (${imageWidth ?? "native"}x${imageHeight ?? "native"}).

Supported precision operations:
1. "remove": Content-aware patch healing & texture/grain reconstruction to erase unwanted objects, blemishes, wires, text, dust, or people inside the mask.
2. "recolor": Luminance-preserving color replacement inside the mask (set targetColorHex accurately from the prompt, e.g. emerald green -> #155E47, matte black -> #1A1A1D, crimson -> #9E1B32, gold -> #C89B3C; set colorPreserveLuminance=true).
3. "relight": Exposure, contrast, warmth, and saturation sculpting (e.g., brighten shadows, warm golden hour glow, cool studio light, dramatic contrast).
4. "blur": Optical bokeh/soft background or privacy blur (set blurRadius between 8 and 36; if the user masked the subject and wrote "blur the background" or "blur surroundings", set applyOutsideMask=true!).
5. "sharpen": Crisp micro-contrast and detail enhancement (set sharpenAmount 0.6 to 1.6).
6. "desaturate": Selective monochrome / black-and-white conversion (saturationDelta = -1.0; if user masked a subject and asked to "make background B&W", set applyOutsideMask=true).
7. "pixelate": Clean mosaic redaction for faces, text, or license plates (pixelSize 12 to 32).
8. "tint_backdrop": Smooth gradient or atmospheric color wash inside or outside the mask.
9. "unsupported_generation": ONLY use this when the user explicitly asks to synthesize/draw a brand-new complex photorealistic object from nothing (e.g., "add a golden retriever sitting here", "put a hot air balloon in the sky"). In that case set supportedInFreeMode=false and explain politely in advisoryNote that free-tier studio mode specializes in removal, recoloring, relighting, bokeh blur, sharpening, and redaction.

Important rules:
- If hasMask is false, set applyOutsideMask=false and apply subtle whole-image adjustments unless the prompt requires removal (in which case ask them to brush over the object first via advisoryNote and set supportedInFreeMode=false).
- Be surgical and tasteful with parameter deltas so edits look natural and photographic, never oversaturated or clipped.`;

      parts.push({
        text: `Mask painted by user: ${hasMask ? "YES (see Image 2 white area)" : "NO (full frame)"}.
User edit prompt: "${prompt.trim()}"`,
      });

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: EDIT_RECIPE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const recipe = sanitizeRecipe(parsed);

      res.json({ recipe });
    } catch (err: unknown) {
      console.error("[/api/plan-edit] error:", err);
      const message =
        err instanceof Error ? err.message : "Failed to plan image edit.";
      const status =
        message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
          ? 429
          : message.includes("403") || message.includes("PERMISSION_DENIED")
            ? 403
            : 500;
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === "true";

    if (disableHmr) {
      app.get("/@vite/client", (_req, res) => {
        res.type("application/javascript").send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return { accept: noop, dispose: noop, prune: noop, invalidate: noop, on: noop, off: noop, send: noop, data: {} };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Kroma Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
