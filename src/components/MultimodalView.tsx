import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Mic,
  Search,
  Square,
  Table2,
  Trash2,
  Upload,
  Volume2,
  CheckCircle2,
} from 'lucide-react';
import {
  SUPPORTED_FORMAT_REGISTRY,
  type ModalityType,
  type MultimodalAssetRecord,
} from '../core/multimodal/formats';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import { startLocalAudioRecording } from '../core/multimodal/audioPipeline';
import { filterAndSortRows } from '../core/multimodal/structuredDataPipeline';

const MODALITY_LABELS: Record<ModalityType, string> = {
  document: 'DOCUMENT',
  image: 'IMAGE',
  audio: 'AUDIO',
  video: 'VIDEO',
  data: 'DATA',
};

const MODALITY_COLORS: Record<ModalityType, string> = {
  document: '#38BDF8',
  image: '#A78BFA',
  audio: '#34D399',
  video: '#F472B6',
  data: '#FBBF24',
};

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function WaveformCanvas({ peaks }: { peaks: number[] }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#05070b';
    ctx.fillRect(0, 0, w, h);
    if (peaks.length === 0) return;

    const barW = Math.max(2, (w - peaks.length * 2) / peaks.length);
    ctx.fillStyle = '#34D399';
    peaks.forEach((p, idx) => {
      const barH = Math.max(2, p * (h - 12));
      const x = idx * (barW + 2) + 1;
      const y = (h - barH) / 2;
      ctx.fillRect(x, y, barW, barH);
    });
  }, [peaks]);

  return (
    <canvas
      ref={ref}
      width={640}
      height={96}
      className="h-24 w-full border border-white/10 bg-[#05070b]"
    />
  );
}

export function MultimodalView() {
  const [assets, setAssets] = useState<MultimodalAssetRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ModalityType>('all');
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [approveMemoryIndex, setApproveMemoryIndex] = useState(false);
  const [videoSampleInterval, setVideoSampleInterval] = useState(2);
  const [dataQuery, setDataQuery] = useState('');
  const [sortCol, setSortCol] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [recording, setRecording] = useState<{ stop: () => Promise<Blob>; cancel: () => void } | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Ephemeral object URLs for live browser playback (never stored in IndexedDB)
  const [ephemeralUrls, setEphemeralUrls] = useState<Record<string, string>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void multimodalEngine.hydrate();
    const unsub = multimodalEngine.subscribe((next) => {
      setAssets(next);
      setSelectedId((prev) => (prev && next.some((a) => a.id === prev) ? prev : next[0]?.id ?? null));
    });
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(ephemeralUrls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [ephemeralUrls]);

  const capabilities = useMemo(() => multimodalEngine.getCapabilities(), []);
  const storageUsage = useMemo(() => multimodalEngine.getStorageUsage(), [assets]);

  const visibleAssets = useMemo(
    () => multimodalEngine.searchAssets(search, filter),
    [assets, search, filter]
  );

  const selected = useMemo(
    () => assets.find((a) => a.id === selectedId) ?? null,
    [assets, selectedId]
  );

  const similarImages = useMemo(
    () => (selected?.modality === 'image' ? multimodalEngine.findSimilarImages(selected.id) : []),
    [selected, assets]
  );

  const filteredDataRows = useMemo(() => {
    if (!selected?.data) return [];
    return filterAndSortRows(selected.data.rows, {
      query: dataQuery,
      sortColumn: sortCol || undefined,
      sortDir,
    });
  }, [selected, dataQuery, sortCol, sortDir]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);

    for (const file of files) {
      try {
        setProgress({ pct: 5, stage: `Inspecting ${file.name}…` });
        const record = await multimodalEngine.ingestFile(file, {
          sampleIntervalSec: videoSampleInterval,
          maxFrames: 10,
          indexIntoMemory: approveMemoryIndex,
          approvedByUser: approveMemoryIndex,
          onProgress: (pct, stage) => setProgress({ pct, stage }),
        });

        if (record.modality === 'audio' || record.modality === 'video') {
          const objUrl = URL.createObjectURL(file);
          setEphemeralUrls((prev) => ({ ...prev, [record.id]: objUrl }));
        }

        setSelectedId(record.id);
        setStatusMsg(
          `Processed "${file.name}" locally (${MODALITY_LABELS[record.modality]}, ${record.processingMs} ms).`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setProgress(null);
      }
    }
  };

  const handleToggleRecording = async () => {
    setErrorMsg(null);
    if (recording) {
      try {
        const blob = await recording.stop();
        setRecording(null);
        const fileName = `voice_capture_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
        const file = new File([blob], fileName, { type: blob.type || 'audio/webm' });
        await handleFiles([file]);
      } catch (err) {
        setRecording(null);
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    try {
      const session = await startLocalAudioRecording();
      setRecording(session);
      setStatusMsg('Recording local audio via microphone… click Stop when done.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleIndexSelected = async () => {
    if (!selected) return;
    setErrorMsg(null);
    try {
      await multimodalEngine.indexAssetIntoMemory(selected.id, true);
      setStatusMsg(`Indexed "${selected.fileName}" into local knowledge memory.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string) => {
    await multimodalEngine.deleteAsset(id);
    if (ephemeralUrls[id]) {
      URL.revokeObjectURL(ephemeralUrls[id]);
      setEphemeralUrls((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
    setStatusMsg('Deleted local multimodal asset.');
  };

  const usedPct = Math.min(100, Math.round((storageUsage.usedBytes / storageUsage.budgetBytes) * 100));
  const acceptAll = Object.values(SUPPORTED_FORMAT_REGISTRY)
    .map((r) => r.acceptAttr)
    .join(',');

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:px-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-slate-500">
            PHASE 18 · LOCAL MULTIMODAL INTELLIGENCE ENGINE
          </div>
          <h1 className="mt-0.5 font-display text-xl font-semibold tracking-wide text-slate-100">
            Multimodal Processing Workspace
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            100% local deterministic extraction for documents, images, audio, video, and structured datasets — zero uploads, zero external AI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleRecording()}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] transition-colors ${
              recording
                ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
            }`}
          >
            {recording ? <Square className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
            <span>{recording ? 'STOP RECORDING' : 'RECORD AUDIO'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              triggerDownload(
                multimodalEngine.exportAllJson(),
                `aetheris-multimodal-${Date.now()}.json`,
                'application/json'
              )
            }
            disabled={assets.length === 0}
            className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f] px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40"
          >
            <Download className="h-3 w-3" />
            <span>EXPORT ALL</span>
          </button>

          {confirmClearAll ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  void multimodalEngine.clearAllAssets();
                  setConfirmClearAll(false);
                }}
                className="border border-rose-500/70 bg-rose-500/20 px-2.5 py-1.5 font-mono-tabular text-[10px] text-rose-200"
              >
                CONFIRM CLEAR
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="border border-white/15 px-2 py-1.5 font-mono-tabular text-[10px] text-slate-400"
              >
                CANCEL
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={assets.length === 0}
              className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f] px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-rose-300 hover:border-rose-500/50 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              <span>CLEAR</span>
            </button>
          )}
        </div>
      </header>

      {/* Honest Storage & Browser Capability Strip */}
      <section className="grid grid-cols-1 gap-2 lg:grid-cols-3">
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center justify-between font-mono-tabular text-[10px] text-slate-400">
            <span>LOCAL STORAGE BUDGET</span>
            <span>
              {(storageUsage.usedBytes / (1024 * 1024)).toFixed(2)} / {(storageUsage.budgetBytes / (1024 * 1024)).toFixed(0)} MB ({storageUsage.assetCount} assets)
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full bg-white/10">
            <div
              className="h-full bg-cyan-400 transition-all"
              style={{ width: `${usedPct}%` }}
            />
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3 font-mono-tabular text-[10px] lg:col-span-2">
          <div className="text-slate-500">BROWSER ENGINE STATUS (HONEST DISCLOSURE)</div>
          <div className="mt-1.5 flex flex-wrap gap-2 text-slate-300">
            <span className={capabilities.canvas2d ? 'text-emerald-300' : 'text-rose-300'}>
              CANVAS: {capabilities.canvas2d ? 'READY' : 'N/A'}
            </span>
            <span className={capabilities.audioContext ? 'text-emerald-300' : 'text-amber-300'}>
              AUDIO: {capabilities.audioContext ? 'READY' : 'WAV ONLY'}
            </span>
            <span className={capabilities.videoElement ? 'text-emerald-300' : 'text-amber-300'}>
              VIDEO: {capabilities.videoElement ? 'READY' : 'HEADER ONLY'}
            </span>
            <span className={capabilities.decompressionStream ? 'text-emerald-300' : 'text-amber-300'}>
              ZIP/DOCX: {capabilities.decompressionStream ? 'DEFLATE READY' : 'UNCOMPRESSED ONLY'}
            </span>
            <span className="text-amber-300">OCR: NOT INSTALLED</span>
            <span className={capabilities.offlineSttAdapterAvailable ? 'text-emerald-300' : 'text-amber-300'}>
              OFFLINE STT: {capabilities.offlineSttEngineName ?? 'NOT INSTALLED'}
            </span>
          </div>
        </div>
      </section>

      {/* Drag-and-Drop Upload Zone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files);
        }}
        className={`border border-dashed p-5 transition-colors ${
          dragging
            ? 'border-cyan-400 bg-cyan-500/10'
            : 'border-white/15 bg-[#05070b]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Upload className="h-5 w-5 text-cyan-300" />
            <div>
              <div className="font-display text-sm font-semibold text-slate-100">
                Drop local files to process on-device
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                TXT, MD, PDF, DOCX · PNG, JPEG, WebP, GIF · WAV, MP3, OGG, M4A · MP4, WebM · JSON, CSV, TSV, XLSX
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-300">
              <input
                type="checkbox"
                checked={approveMemoryIndex}
                onChange={(e) => setApproveMemoryIndex(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>APPROVE AUTO-INDEX TO MEMORY</span>
            </label>

            <label className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-400">
              <span>VIDEO STEP(s):</span>
              <input
                type="number"
                min={0.5}
                max={30}
                step={0.5}
                value={videoSampleInterval}
                onChange={(e) => setVideoSampleInterval(Math.max(0.5, Number(e.target.value) || 2))}
                className="w-14 border border-white/15 bg-[#080a0f] px-1.5 py-0.5 text-slate-100"
              />
            </label>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={acceptAll}
              onChange={(e) => {
                if (e.target.files) void handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3.5 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-[var(--hud-accent)] hover:bg-cyan-500/20"
            >
              SELECT FILES
            </button>
          </div>
        </div>

        {progress && (
          <div className="mt-3">
            <div className="flex justify-between font-mono-tabular text-[10px] text-cyan-200">
              <span>{progress.stage}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="mt-1 h-1 w-full bg-white/10">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="flex items-center gap-2 border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="flex items-center gap-2 border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Main Split View: Library + Inspector */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left: Processing History & Search */}
        <aside className="flex flex-col border border-white/8 bg-[#080a0f] lg:col-span-4">
          <div className="border-b border-white/8 p-2.5 space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search filenames, extracted text, tags…"
                className="h-7 w-full border border-white/10 bg-[#05070b] pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[var(--hud-accent-border)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {(['all', 'document', 'image', 'audio', 'video', 'data'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilter(m)}
                  className={`px-2 py-0.5 font-mono-tabular text-[9px] tracking-[0.1em] ${
                    filter === m
                      ? 'bg-white/10 text-[var(--hud-accent)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[540px] divide-y divide-white/6 overflow-y-auto">
            {visibleAssets.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No local multimodal assets indexed yet. Drop a file above to inspect it.
              </div>
            ) : (
              visibleAssets.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(a.id);
                    setDataQuery('');
                    setSortCol('');
                  }}
                  className={`flex w-full items-start gap-2.5 p-3 text-left transition-colors ${
                    selectedId === a.id ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
                  }`}
                  style={{
                    borderLeft: `2px solid ${selectedId === a.id ? MODALITY_COLORS[a.modality] : 'transparent'}`,
                  }}
                >
                  <span className="mt-0.5 shrink-0" style={{ color: MODALITY_COLORS[a.modality] }}>
                    {a.modality === 'document' && <FileText className="h-4 w-4" />}
                    {a.modality === 'image' && <ImageIcon className="h-4 w-4" />}
                    {a.modality === 'audio' && <Volume2 className="h-4 w-4" />}
                    {a.modality === 'video' && <Film className="h-4 w-4" />}
                    {a.modality === 'data' && <Table2 className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-100">{a.fileName}</div>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                      {MODALITY_LABELS[a.modality]} · {(a.sizeBytes / 1024).toFixed(1)} KB · {a.processingMs} ms
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Right: Media Preview & Results Inspector */}
        <section className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-8">
          {!selected ? (
            <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-slate-500">
              <Database className="mb-2 h-6 w-6 opacity-40" />
              Select or upload a local file to inspect metadata, extracted content, and deterministic analysis.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Asset Header & Actions */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-3">
                <div className="min-w-0">
                  <div
                    className="font-mono-tabular text-[10px] tracking-[0.16em]"
                    style={{ color: MODALITY_COLORS[selected.modality] }}
                  >
                    {MODALITY_LABELS[selected.modality]} · {selected.mimeType}
                  </div>
                  <h2 className="truncate font-display text-lg font-semibold text-slate-100">
                    {selected.fileName}
                  </h2>
                  <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                    {(selected.sizeBytes / 1024).toFixed(1)} KB · Processed in {selected.processingMs} ms ·{' '}
                    {selected.indexedMemoryId ? 'INDEXED IN MEMORY' : 'NOT YET IN MEMORY'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!selected.indexedMemoryId && (
                    <button
                      type="button"
                      onClick={() => void handleIndexSelected()}
                      className="border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                    >
                      INDEX TO MEMORY
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        multimodalEngine.exportAssetJson(selected.id),
                        `${selected.fileName}.analysis.json`,
                        'application/json'
                      )
                    }
                    className="border border-white/15 bg-[#05070b] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-cyan-500/50"
                  >
                    EXPORT JSON
                  </button>
                  {selected.data && (
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          multimodalEngine.exportAssetCsv(selected.id),
                          `${selected.fileName}.processed.csv`,
                          'text/csv'
                        )
                      }
                      className="border border-white/15 bg-[#05070b] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-amber-500/50"
                    >
                      EXPORT CSV
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-rose-300 hover:bg-rose-500/20"
                  >
                    DELETE
                  </button>
                </div>
              </div>

              {/* DOCUMENT INSPECTOR */}
              {selected.document && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono-tabular text-[11px]">
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">FORMAT</div>
                      <div className="text-slate-100 uppercase">{selected.document.format}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">WORDS</div>
                      <div className="text-slate-100">{selected.document.wordCount.toLocaleString()}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">LINES</div>
                      <div className="text-slate-100">{selected.document.lineCount.toLocaleString()}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">SECTIONS / PAGES</div>
                      <div className="text-slate-100">
                        {selected.document.sections.length} sec
                        {selected.document.pageCount ? ` · ${selected.document.pageCount}p` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Clearly separated Deterministic Summary */}
                  <div className="border border-cyan-500/30 bg-cyan-500/5 p-3">
                    <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-300">
                      DETERMINISTIC EXTRACTIVE SUMMARY (RANKED VERBATIM SENTENCES)
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-200">
                      {selected.document.deterministicSummary}
                    </p>
                  </div>

                  {selected.document.sections.length > 0 && (
                    <div className="border border-white/8 bg-[#05070b] p-3">
                      <div className="font-mono-tabular text-[10px] text-slate-500">DETECTED HEADINGS</div>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-slate-300">
                        {selected.document.sections.slice(0, 20).map((s, idx) => (
                          <li key={idx} style={{ paddingLeft: `${(s.level - 1) * 12}px` }}>
                            <span className="text-slate-500">H{s.level}</span> {s.heading}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.document.tables.length > 0 && (
                    <div className="overflow-x-auto border border-white/8 bg-[#05070b] p-3">
                      <div className="mb-2 font-mono-tabular text-[10px] text-slate-500">
                        EXTRACTED TABLES ({selected.document.tables.length})
                      </div>
                      {selected.document.tables.slice(0, 2).map((tbl, i) => (
                        <table key={i} className="mb-3 w-full text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-white/10 text-slate-400">
                              {tbl.headers.map((h, hi) => (
                                <th key={hi} className="px-2 py-1">{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {tbl.rows.slice(0, 10).map((row, ri) => (
                              <tr key={ri} className="border-b border-white/5 text-slate-300">
                                {row.map((cell, ci) => (
                                  <td key={ci} className="px-2 py-1">{cell}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ))}
                    </div>
                  )}

                  <div className="border border-white/8 bg-[#05070b] p-3">
                    <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-slate-400">
                      RAW EXTRACTED TEXT ({selected.fileName})
                    </div>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                      {selected.document.extractedText || '(No extractable text found.)'}
                    </pre>
                  </div>
                </div>
              )}

              {/* IMAGE INSPECTOR */}
              {selected.image && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-center border border-white/8 bg-[#05070b] p-2">
                      {selected.image.thumbnailDataUrl ? (
                        <img
                          src={selected.image.thumbnailDataUrl}
                          alt={selected.fileName}
                          className="max-h-60 object-contain"
                        />
                      ) : (
                        <span className="text-slate-500">Preview unavailable</span>
                      )}
                    </div>
                    <div className="space-y-2 font-mono-tabular text-[11px]">
                      <div className="flex justify-between border-b border-white/6 pb-1">
                        <span className="text-slate-500">DIMENSIONS</span>
                        <span className="text-slate-100">{selected.image.width}×{selected.image.height}px ({selected.image.aspectRatio})</span>
                      </div>
                      <div className="flex justify-between border-b border-white/6 pb-1">
                        <span className="text-slate-500">CATEGORY</span>
                        <span className="text-slate-100">{selected.image.category}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/6 pb-1">
                        <span className="text-slate-500">LUMINANCE / σ</span>
                        <span className="text-slate-100">{selected.image.averageLuminance} / {selected.image.contrastSpread}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/6 pb-1">
                        <span className="text-slate-500">EDGE DENSITY</span>
                        <span className="text-slate-100">{selected.image.edgeDensity}%</span>
                      </div>
                      <div className="flex justify-between border-b border-white/6 pb-1">
                        <span className="text-slate-500">dHASH (64-BIT)</span>
                        <span className="text-cyan-300">{selected.image.dHash}</span>
                      </div>
                      <div>
                        <div className="mb-1 text-slate-500">DOMINANT PALETTE</div>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.image.dominantColors.map((c) => (
                            <span
                              key={c.hex}
                              className="inline-flex items-center gap-1 border border-white/10 bg-[#05070b] px-1.5 py-0.5 text-[10px]"
                            >
                              <span className="h-2.5 w-2.5" style={{ backgroundColor: c.hex }} />
                              {c.hex} {c.percentage}%
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {similarImages.length > 0 && (
                    <div className="border border-white/8 bg-[#05070b] p-3">
                      <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-500">
                        VISUAL SIMILARITY (dHASH HAMMING SCORE)
                      </div>
                      <div className="space-y-1">
                        {similarImages.slice(0, 5).map(({ asset, similarity }) => (
                          <div key={asset.id} className="flex justify-between text-[11px]">
                            <span className="truncate text-slate-300">{asset.fileName}</span>
                            <span className="font-mono-tabular text-cyan-300">{(similarity * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* AUDIO INSPECTOR */}
              {selected.audio && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono-tabular text-[11px]">
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">DURATION</div>
                      <div className="text-slate-100">{selected.audio.durationSec} s</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">SAMPLE RATE</div>
                      <div className="text-slate-100">{selected.audio.sampleRate ? `${selected.audio.sampleRate} Hz` : 'n/a'}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">CHANNELS</div>
                      <div className="text-slate-100">{selected.audio.channels ?? 'n/a'}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">SEGMENTS</div>
                      <div className="text-slate-100">{selected.audio.segments.length}</div>
                    </div>
                  </div>

                  {ephemeralUrls[selected.id] ? (
                    <audio controls src={ephemeralUrls[selected.id]} className="w-full" />
                  ) : (
                    <div className="border border-white/8 bg-[#05070b] px-3 py-2 text-[11px] text-slate-400">
                      Audio playback requires re-selecting the local file in the current session (raw binary audio is not duplicated inside IndexedDB).
                    </div>
                  )}

                  <div>
                    <div className="mb-1 font-mono-tabular text-[10px] text-slate-500">WAVEFORM ENVELOPE</div>
                    <WaveformCanvas peaks={selected.audio.waveformPeaks} />
                  </div>

                  {selected.audio.transcript && (
                    <div className="border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <div className="font-mono-tabular text-[10px] text-emerald-300">LOCAL OFFLINE TRANSCRIPT</div>
                      <p className="mt-1 text-slate-200">{selected.audio.transcript}</p>
                    </div>
                  )}

                  <div className="max-h-40 overflow-y-auto border border-white/8 bg-[#05070b] p-2 font-mono-tabular text-[10px]">
                    {selected.audio.segments.map((seg) => (
                      <div key={seg.index} className="flex justify-between border-b border-white/5 py-1">
                        <span className="text-slate-300">
                          #{seg.index} · {seg.startSec}s → {seg.endSec}s
                        </span>
                        <span className={seg.label === 'active' ? 'text-emerald-300' : 'text-slate-500'}>
                          {seg.label.toUpperCase()} (RMS {seg.rms})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* VIDEO INSPECTOR */}
              {selected.video && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono-tabular text-[11px]">
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">DURATION</div>
                      <div className="text-slate-100">{selected.video.durationSec} s</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">RESOLUTION</div>
                      <div className="text-slate-100">{selected.video.width}×{selected.video.height}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">FRAMES SAMPLED</div>
                      <div className="text-slate-100">{selected.video.frames.length}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">SCENE DIFFS</div>
                      <div className="text-pink-300">{selected.video.sceneChangeTimestamps.length}</div>
                    </div>
                  </div>

                  {ephemeralUrls[selected.id] && (
                    <video
                      ref={videoRef}
                      controls
                      src={ephemeralUrls[selected.id]}
                      className="max-h-64 w-full border border-white/10 bg-black"
                    />
                  )}

                  {selected.video.frames.length > 0 && (
                    <div>
                      <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-500">
                        SAMPLED FRAME GALLERY (CLICK TO SEEK)
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {selected.video.frames.map((frame) => (
                          <button
                            key={frame.index}
                            type="button"
                            onClick={() => {
                              if (videoRef.current) videoRef.current.currentTime = frame.timestampSec;
                            }}
                            className={`border p-1 text-left ${
                              frame.sceneChange
                                ? 'border-pink-400/70 bg-pink-500/10'
                                : 'border-white/10 bg-[#05070b]'
                            }`}
                          >
                            <img src={frame.dataUrl} alt={`Frame ${frame.timestampSec}s`} className="w-full" />
                            <div className="mt-1 flex justify-between font-mono-tabular text-[9px] text-slate-400">
                              <span>{frame.timestampSec}s</span>
                              <span>{frame.sceneChange ? 'CHANGE' : `Δ${frame.diffFromPrev}`}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STRUCTURED DATA INSPECTOR */}
              {selected.data && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 font-mono-tabular text-[11px]">
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">STATUS</div>
                      <div className={selected.data.valid ? 'text-emerald-300' : 'text-rose-300'}>
                        {selected.data.valid ? 'VALID' : 'ERRORS'}
                      </div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">ROWS</div>
                      <div className="text-slate-100">{selected.data.rowCount}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">COLUMNS</div>
                      <div className="text-slate-100">{selected.data.columnCount}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">MISSING CELLS</div>
                      <div className="text-amber-300">{selected.data.missingCellCount}</div>
                    </div>
                    <div className="border border-white/6 bg-[#05070b] p-2">
                      <div className="text-[9px] text-slate-500">DUPLICATES</div>
                      <div className="text-amber-300">{selected.data.duplicateRowCount}</div>
                    </div>
                  </div>

                  {selected.data.validationErrors.length > 0 && (
                    <div className="border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
                      {selected.data.validationErrors.slice(0, 5).map((e, i) => (
                        <div key={i}>{e}</div>
                      ))}
                    </div>
                  )}

                  {/* Schema & numeric stats */}
                  <div className="overflow-x-auto border border-white/8 bg-[#05070b]">
                    <table className="w-full text-left text-[10px] font-mono-tabular">
                      <thead>
                        <tr className="border-b border-white/10 text-slate-500">
                          <th className="px-2 py-1.5">COLUMN</th>
                          <th className="px-2 py-1.5">TYPE</th>
                          <th className="px-2 py-1.5">MISSING</th>
                          <th className="px-2 py-1.5">UNIQUE</th>
                          <th className="px-2 py-1.5">STATS (MEAN / MED / MIN..MAX / σ)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.data.schema.map((col) => (
                          <tr key={col.name} className="border-b border-white/5 text-slate-300">
                            <td className="px-2 py-1 text-slate-100">{col.name}</td>
                            <td className="px-2 py-1 text-amber-300">{col.inferredType}</td>
                            <td className="px-2 py-1">{col.missingCount}</td>
                            <td className="px-2 py-1">{col.uniqueCount}</td>
                            <td className="px-2 py-1 text-slate-400">
                              {col.numericStats
                                ? `${col.numericStats.mean} / ${col.numericStats.median} / [${col.numericStats.min}..${col.numericStats.max}] / σ=${col.numericStats.stdDev}`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Interactive Filter / Sort Table */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={dataQuery}
                        onChange={(e) => setDataQuery(e.target.value)}
                        placeholder="Filter rows…"
                        className="h-7 flex-1 min-w-[160px] border border-white/10 bg-[#05070b] px-2 text-xs text-slate-100 focus:outline-none"
                      />
                      <span className="font-mono-tabular text-[10px] text-slate-500">
                        {filteredDataRows.length} row(s)
                      </span>
                    </div>
                    <div className="max-h-56 overflow-auto border border-white/8 bg-[#05070b]">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-white/10 bg-[#040508] text-slate-400">
                            {selected.data.columns.map((c) => (
                              <th
                                key={c}
                                onClick={() => {
                                  if (sortCol === c) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                                  else {
                                    setSortCol(c);
                                    setSortDir('asc');
                                  }
                                }}
                                className="cursor-pointer px-2 py-1.5 hover:text-cyan-300"
                              >
                                {c} {sortCol === c ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredDataRows.slice(0, 50).map((row, idx) => (
                            <tr key={idx} className="border-b border-white/5 text-slate-300">
                              {selected.data!.columns.map((c) => (
                                <td key={c} className="px-2 py-1 whitespace-nowrap">
                                  {row[c] === null || row[c] === undefined ? (
                                    <span className="text-slate-600">null</span>
                                  ) : (
                                    String(row[c])
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Honest Limitations Disclosure */}
              {((selected.document?.limitations ??
                selected.image?.limitations ??
                selected.audio?.limitations ??
                selected.video?.limitations ??
                selected.data?.limitations ??
                []).length > 0) && (
                <div className="border border-amber-500/25 bg-amber-500/5 p-2.5 text-[10px] text-amber-200/90">
                  <div className="font-mono-tabular tracking-[0.12em] text-amber-300">
                    LOCAL PROCESSING LIMITATIONS
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {(
                      selected.document?.limitations ??
                      selected.image?.limitations ??
                      selected.audio?.limitations ??
                      selected.video?.limitations ??
                      selected.data?.limitations ??
                      []
                    ).map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
