import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crop,
  Eraser,
  Image as ImageIcon,
  Loader2,
  Monitor,
  ScanText,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  AppWindow,
} from 'lucide-react';
import type { CaptureSource } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { SCREEN_SYSTEM } from '../../shared/prompts';
import { runOcr } from '../lib/ocr';
import { AiResult } from '../components/AiResult';
import { Badge, Button, EmptyState, Input, Select, Textarea } from '../components/ui';
import { cx, relativeTime } from '../lib/format';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function ScreenWorkspace() {
  const toast = useApp((s) => s.toast);
  const settings = useApp((s) => s.settings);
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [kind, setKind] = useState<'screen' | 'window'>('screen');
  const [loadingSources, setLoadingSources] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [ocrText, setOcrText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<string | null>(null);
  const [question, setQuestion] = useState('Describe what is on this screen and highlight anything that looks like an error.');
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [gallery, setGallery] = useState<Array<{ id: string; name: string; file: string; width: number; height: number; createdAt: number }>>([]);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bitmapRef = useRef<HTMLImageElement | null>(null);

  const loadSources = useCallback(async () => {
    setLoadingSources(true);
    try {
      setSources(await api.capture.sources([kind]));
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not list capture sources.');
    } finally {
      setLoadingSources(false);
    }
  }, [kind, toast]);

  const loadGallery = useCallback(async () => {
    try {
      setGallery(await api.capture.list());
    } catch {
      /* gallery is best-effort */
    }
  }, []);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  // Redraw the canvas whenever the image or the selection changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      bitmapRef.current = img;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      if (rect && rect.w > 2 && rect.h > 2) {
        ctx.save();
        ctx.strokeStyle = 'rgb(56 189 248)';
        ctx.lineWidth = Math.max(2, canvas.width / 900);
        ctx.setLineDash([10, 6]);
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
        ctx.fillStyle = 'rgba(56,189,248,0.12)';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
      }
    };
    img.src = image;
  }, [image, rect]);

  useEffect(() => {
    const onCapture = () => {
      void loadSources();
    };
    window.addEventListener('lumen:capture', onCapture);
    return () => window.removeEventListener('lumen:capture', onCapture);
  }, [loadSources]);

  const capture = async (source: CaptureSource) => {
    setCapturing(true);
    try {
      await api.capture.selectSource(source.id);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1 } as MediaTrackConstraints,
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not prepare the capture canvas.');
      ctx.drawImage(video, 0, 0);
      stream.getTracks().forEach((track) => track.stop());
      const dataUrl = canvas.toDataURL('image/png');
      setImage(dataUrl);
      setHistory([]);
      setRect(null);
      setOcrText('');
      setResult('');
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Capture failed.';
      toast(
        'error',
        /denied|Permission/i.test(message)
          ? 'Capture was denied. Choose a source and allow the capture when the picker appears.'
          : message,
      );
    } finally {
      setCapturing(false);
    }
  };

  const toImageCoords = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const bounds = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * canvas.width,
      y: ((event.clientY - bounds.top) / bounds.height) * canvas.height,
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = toImageCoords(event);
    setDragStart(point);
    setRect({ x: point.x, y: point.y, w: 0, h: 0 });
    (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStart) return;
    const point = toImageCoords(event);
    setRect({
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      w: Math.abs(point.x - dragStart.x),
      h: Math.abs(point.y - dragStart.y),
    });
  };

  const onPointerUp = () => setDragStart(null);

  const mutate = (mode: 'crop' | 'redact') => {
    const canvas = canvasRef.current;
    const bitmap = bitmapRef.current;
    if (!canvas || !bitmap || !rect || rect.w < 4 || rect.h < 4) {
      toast('info', 'Drag a rectangle on the capture first.');
      return;
    }
    const output = document.createElement('canvas');
    const ctx = output.getContext('2d');
    if (!ctx) return;
    if (mode === 'crop') {
      output.width = Math.round(rect.w);
      output.height = Math.round(rect.h);
      ctx.drawImage(bitmap, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    } else {
      output.width = bitmap.naturalWidth;
      output.height = bitmap.naturalHeight;
      ctx.drawImage(bitmap, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    const next = output.toDataURL('image/png');
    setHistory((prev) => [...prev, image!]);
    setImage(next);
    setRect(null);
  };

  const undo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const last = next.pop()!;
      setImage(last);
      setRect(null);
      return next;
    });
  };

  const ocr = async () => {
    if (!image) return;
    setOcrBusy(true);
    setOcrProgress('starting');
    try {
      const result = await runOcr(image, {
        language: settings.language,
        onProgress: (progress, status) => setOcrProgress(`${status} ${progress}%`),
      });
      setOcrText(result.text);
      toast('success', `OCR finished (${result.confidence}% confidence, ${result.words} words).`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'OCR failed.');
    } finally {
      setOcrBusy(false);
      setOcrProgress(null);
    }
  };

  const analyse = async () => {
    if (!image) return;
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    setAnalysing(true);
    setError(null);
    setResult('');
    try {
      const base64 = image.split(',', 2)[1] ?? '';
      const text = await complete({
        system: SCREEN_SYSTEM,
        prompt: `${question}${ocrText ? `\n\nOCR text extracted on-device:\n${ocrText.slice(0, 8000)}` : ''}`,
        images: [{ mime: 'image/png', base64 }],
        maxTokens: 2500,
      });
      setResult(text);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}\n\nIf this model does not accept images, choose a vision-capable model or paste the OCR text into chat instead.`
          : 'The request failed.',
      );
    } finally {
      setAnalysing(false);
    }
  };

  const save = async () => {
    if (!image) return;
    setSaving(true);
    try {
      const bitmap = bitmapRef.current;
      await api.capture.save({
        dataUrl: image,
        name: `Capture ${new Date().toLocaleString()}`,
        width: bitmap?.naturalWidth ?? 0,
        height: bitmap?.naturalHeight ?? 0,
      });
      await loadGallery();
      toast('success', 'Capture saved locally. You can delete it any time.');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not save the capture.');
    } finally {
      setSaving(false);
    }
  };

  const sendToChat = () => {
    if (!image) return;
    useApp.getState().setWorkspace('chat');
    window.dispatchEvent(
      new CustomEvent('lumen:attach-image', {
        detail: { name: 'screenshot.png', dataUrl: image, size: Math.round((image.length * 3) / 4) },
      }),
    );
    toast('success', 'Screenshot attached in Chat. Nothing is sent until you press Send.');
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[268px] shrink-0 flex-col border-r bg-surface/30">
        <div className="space-y-2 border-b p-2.5">
          <div className="flex items-center gap-1.5 rounded-lg border bg-base/40 p-0.5">
            {(['screen', 'window'] as const).map((option) => (
              <button
                key={option}
                onClick={() => setKind(option)}
                className={cx(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-medium transition',
                  kind === option ? 'bg-elevated text-ink' : 'text-muted hover:text-ink',
                )}
              >
                {option === 'screen' ? <Monitor size={12} /> : <AppWindow size={12} />}
                {option === 'screen' ? 'Screens' : 'Windows'}
              </button>
            ))}
          </div>
          <Button variant="secondary" className="w-full justify-center" onClick={() => void loadSources()} loading={loadingSources}>
            Refresh sources
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {sources.length === 0 && !loadingSources ? (
            <p className="px-2 py-4 text-center text-[11px] leading-5 text-muted">
              No {kind === 'screen' ? 'displays' : 'windows'} found. On macOS, grant Screen Recording permission to Lumen in
              System Settings → Privacy & Security.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {sources.map((source) => (
                <button
                  key={source.id}
                  onClick={() => void capture(source)}
                  className="group overflow-hidden rounded-lg border text-left transition hover:border-brand/50"
                  disabled={capturing}
                >
                  {source.thumbnail ? (
                    <img src={source.thumbnail} alt="" className="h-[68px] w-full object-cover opacity-80 group-hover:opacity-100" />
                  ) : (
                    <div className="flex h-[68px] items-center justify-center bg-elevated">
                      <Monitor size={16} className="text-muted" />
                    </div>
                  )}
                  <span className="block truncate px-1.5 py-1 text-[10.5px] text-muted group-hover:text-ink">{source.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="mt-4">
            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Saved captures</p>
            {gallery.length === 0 ? (
              <p className="px-1 py-2 text-[10.5px] text-muted">Nothing saved yet.</p>
            ) : (
              gallery.map((item) => (
                <div key={item.id} className="group flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-elevated/60">
                  <button
                    onClick={async () => {
                      try {
                        const data = await api.capture.read(item.id);
                        setImage(data.dataUrl);
                        setHistory([]);
                        setRect(null);
                      } catch {
                        toast('error', 'Could not reopen that capture.');
                      }
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[11px] text-ink">{item.name}</span>
                    <span className="block text-[9.5px] text-muted">
                      {item.width}×{item.height} · {relativeTime(item.createdAt)}
                    </span>
                  </button>
                  <button
                    onClick={async () => {
                      await api.capture.remove(item.id);
                      await loadGallery();
                    }}
                    className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                    aria-label="Delete capture"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5">
          <Badge tone="brand">
            <ShieldAlert size={10} /> Explicit capture
          </Badge>
          <span className="text-[10.5px] text-muted">Nothing is captured until you pick a source.</span>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => void ocr()} disabled={!image} loading={ocrBusy}>
              <ScanText size={12} /> OCR
            </Button>
            <Button size="sm" variant="ghost" onClick={() => mutate('crop')} disabled={!image || !rect}>
              <Crop size={12} /> Crop
            </Button>
            <Button size="sm" variant="ghost" onClick={() => mutate('redact')} disabled={!image || !rect}>
              <Eraser size={12} /> Redact
            </Button>
            <Button size="sm" variant="ghost" onClick={undo} disabled={history.length === 0}>
              <Undo2 size={12} />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void save()} disabled={!image} loading={saving}>
              Save
            </Button>
            <Button size="sm" variant="primary" onClick={sendToChat} disabled={!image}>
              <Send size={12} /> Send to chat
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#07080c] p-3">
              {!image ? (
                <EmptyState
                  icon={<ImageIcon size={20} />}
                  title="Pick a screen or window"
                  description="Captures happen only when you choose a source. Use the rectangle to crop, or redact anything private before sharing."
                />
              ) : (
                <canvas
                  ref={canvasRef}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  className="max-h-full max-w-full cursor-crosshair rounded-lg border object-contain shadow-panel"
                />
              )}
              {capturing ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                  <span className="flex items-center gap-2 text-xs text-white">
                    <Loader2 size={14} className="animate-spin" /> Waiting for the capture…
                  </span>
                </div>
              ) : null}
            </div>

            <div className="border-t px-3 py-2">
              <div className="flex items-center gap-2">
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about this screenshot"
                  className="h-8 text-xs"
                />
                <Select
                  value={settings.language}
                  onChange={(e) => void useApp.getState().updateSettings({ language: e.target.value })}
                  className="h-8 w-[120px] text-[11px]"
                  title="OCR language"
                >
                  {[
                    ['en', 'English'],
                    ['hi', 'Hindi'],
                    ['es', 'Spanish'],
                    ['fr', 'French'],
                    ['de', 'German'],
                    ['pt', 'Portuguese'],
                    ['ru', 'Russian'],
                    ['ar', 'Arabic'],
                    ['zh', 'Chinese'],
                    ['ja', 'Japanese'],
                  ].map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Button size="sm" variant="primary" onClick={() => void analyse()} loading={analysing} disabled={!image}>
                  <Sparkles size={12} /> Analyse with vision
                </Button>
              </div>
              {ocrProgress ? <p className="mt-1 text-[10px] text-muted">OCR: {ocrProgress}</p> : null}
              {ocrText ? (
                <Textarea
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  rows={4}
                  className="mt-2 font-mono text-[11px]"
                  placeholder="OCR text (editable)"
                />
              ) : null}
            </div>
          </div>

          <aside className="flex w-[360px] shrink-0 flex-col border-l bg-surface/30">
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <span className="text-[11px] font-semibold text-ink">Vision analysis</span>
              {ocrText ? <Badge tone="neutral">OCR included</Badge> : null}
            </div>
            <div className="min-h-0 flex-1">
              <AiResult
                text={result}
                loading={analysing}
                error={error}
                onRetry={() => void analyse()}
                emptyHint="Captures are only sent when you press “Analyse with vision”. The image and any OCR text you keep are included."
              />
            </div>
            <p className="border-t px-3 py-2 text-[10px] leading-4 text-muted">
              Redaction paints solid black over the selected area before anything leaves the device. Crop removes the rest of the
              frame entirely.
            </p>
          </aside>
        </div>
      </section>
    </div>
  );
}
