import assert from 'node:assert/strict';
import {
  detectModality,
  validateMultimodalFile,
  withProcessingTimeout,
  TOTAL_MEMORY_BUDGET_BYTES,
} from '../core/multimodal/formats';
import { processDocumentBytes } from '../core/multimodal/documentPipeline';
import {
  computeImageSimilarity,
  parseImageHeaderDimensions,
} from '../core/multimodal/imagePipeline';
import {
  parseWavBytes,
  processAudioBytes,
  registerOfflineSttAdapter,
} from '../core/multimodal/audioPipeline';
import {
  computeFrameDifference,
  detectVideoContainer,
  processVideoBytes,
} from '../core/multimodal/videoPipeline';
import {
  exportDatasetToCsv,
  filterAndSortRows,
  processStructuredDataBytes,
} from '../core/multimodal/structuredDataPipeline';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import { memoryManager } from '../core/memory';
import { createDefaultAgents } from '../agents/registry';
import { executeAgentCapability } from '../agents/customRunner';
import { parseCommand } from '../core/parser';
import { messageBus } from '../core/eventBus';

const enc = (s: string) => new TextEncoder().encode(s);

/** Build a minimal uncompressed (method 0) ZIP archive with one file entry. */
function makeStoredZip(entryName: string, content: string): Uint8Array {
  const nameBytes = enc(entryName);
  const dataBytes = enc(content);
  const buf = new Uint8Array(30 + nameBytes.length + dataBytes.length);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x04034b50, true); // Local file header signature
  view.setUint16(4, 20, true); // Version needed
  view.setUint16(8, 0, true); // Method 0 = STORE
  view.setUint32(18, dataBytes.length, true); // Compressed size
  view.setUint32(22, dataBytes.length, true); // Uncompressed size
  view.setUint16(26, nameBytes.length, true); // Name length
  view.setUint16(28, 0, true); // Extra length
  buf.set(nameBytes, 30);
  buf.set(dataBytes, 30 + nameBytes.length);
  return buf;
}

/** Build a minimal valid 16-bit mono PCM WAV buffer with quiet + loud halves. */
function makeTestWav(sampleRate = 8000, durationSec = 1): Uint8Array {
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buf = new Uint8Array(44 + dataSize);
  const view = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // 1 channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < numSamples; i++) {
    const val = i < numSamples / 2 ? 0 : Math.round(Math.sin((i / sampleRate) * Math.PI * 2 * 440) * 16000);
    view.setInt16(44 + i * 2, val, true);
  }
  return buf;
}

/** Minimal valid PNG header carrying exact width/height bytes. */
function makePngHeader(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await multimodalEngine.clearAllAssets();
    registerOfflineSttAdapter(null);
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Supported-format detection
  await test('Supported format detection routes all 5 modalities accurately', () => {
    assert.equal(detectModality('notes.md', 'text/markdown'), 'document');
    assert.equal(detectModality('report.pdf', 'application/pdf'), 'document');
    assert.equal(detectModality('spec.docx', ''), 'document');
    assert.equal(detectModality('metrics.csv', 'text/csv'), 'data');
    assert.equal(detectModality('records.json', 'application/json'), 'data');
    assert.equal(detectModality('sheet.xlsx', ''), 'data');
    assert.equal(detectModality('photo.png', 'image/png'), 'image');
    assert.equal(detectModality('clip.wav', 'audio/wav'), 'audio');
    assert.equal(detectModality('demo.mp4', 'video/mp4'), 'video');
    assert.equal(detectModality('malware.exe', 'application/octet-stream'), null);
  });

  // 2. Document extraction: Markdown headings/tables/frontmatter, summary vs extracted text
  await test('Document pipeline extracts Markdown frontmatter, headings, tables, and distinct summary', async () => {
    const md = [
      '---',
      'author: LocalUser',
      'project: Aetheris',
      '---',
      '# System Architecture',
      'Aetheris operates strictly offline with deterministic local agents. No external AI APIs are invoked during execution.',
      '## Agent Matrix',
      '| Agent | Role |',
      '| --- | --- |',
      '| ORACLE | Document indexing |',
      '| VISION | Local image inspection |',
    ].join('\n');
    const doc = await processDocumentBytes('arch.md', enc(md));
    assert.equal(doc.format, 'markdown');
    assert.equal(doc.metadata.author, 'LocalUser');
    assert.equal(doc.sections.length, 2);
    assert.equal(doc.tables.length, 1);
    assert.equal(doc.tables[0].rows.length, 2);
    assert.ok(doc.extractedText.includes('# System Architecture'));
    assert.ok(doc.deterministicSummary.length > 10);
    assert.notEqual(doc.deterministicSummary, doc.extractedText);
  });

  // 3. PDF literal text stream extraction + malformed PDF rejection
  await test('Document pipeline extracts uncompressed PDF text and rejects malformed PDFs', async () => {
    const pdfRaw =
      '%PDF-1.4\n/Type /Page\n/Title (Local Report)\nBT\n(Aetheris local PDF test verified.) Tj\nET\n%%EOF';
    const doc = await processDocumentBytes('local_report.pdf', enc(pdfRaw));
    assert.equal(doc.format, 'pdf');
    assert.equal(doc.metadata.title, 'Local Report');
    assert.equal(doc.pageCount, 1);
    assert.ok(doc.extractedText.includes('Aetheris local PDF test verified.'));
    assert.ok(doc.limitations.some((l) => l.toLowerCase().includes('ocr')));

    await assert.rejects(
      () => processDocumentBytes('broken.pdf', enc('NOT A PDF FILE')),
      /Malformed PDF/
    );
  });

  // 4. DOCX ZIP XML extraction
  await test('Document pipeline extracts DOCX headings, text, and tables via safe ZIP reader', async () => {
    const docxXml =
      '<w:document><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Phase 18 Spec</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Local multimodal processing works without cloud APIs.</w:t></w:r></w:p>' +
      '<w:tbl>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Key</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Value</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Mode</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Local</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl></w:body></w:document>';
    const zipBytes = makeStoredZip('word/document.xml', docxXml);
    const doc = await processDocumentBytes('spec.docx', zipBytes);
    assert.equal(doc.format, 'docx');
    assert.equal(doc.sections.length, 1);
    assert.equal(doc.sections[0].heading, 'Phase 18 Spec');
    assert.equal(doc.tables.length, 1);
    assert.equal(doc.tables[0].rows[0][1], 'Local');
  });

  // 5. Image header dimensions & dHash similarity
  await test('Image pipeline parses binary dimensions and computes deterministic dHash similarity', () => {
    const png = parseImageHeaderDimensions(makePngHeader(1920, 1080), 'image/png');
    assert.ok(png);
    assert.equal(png.width, 1920);
    assert.equal(png.height, 1080);

    const exact = computeImageSimilarity('ff00ff00ff00ff00', 'ff00ff00ff00ff00');
    assert.equal(exact, 1);
    const opposite = computeImageSimilarity('ffffffffffffffff', '0000000000000000');
    assert.equal(opposite, 0);
  });

  // 6. Audio WAV metadata, waveform peaks, segmentation & optional offline STT honesty
  await test('Audio pipeline parses WAV PCM metadata/segments and honestly discloses STT availability', async () => {
    const wavBytes = makeTestWav(8000, 1);
    const parsed = parseWavBytes(wavBytes);
    assert.ok(parsed);
    assert.equal(parsed.sampleRate, 8000);
    assert.equal(parsed.channels, 1);
    assert.equal(parsed.durationSec, 1);
    assert.ok(parsed.peakAmplitude > 0.3);
    assert.ok(parsed.segments.some((s) => s.label === 'quiet'));
    assert.ok(parsed.segments.some((s) => s.label === 'active'));

    const resNoStt = await processAudioBytes('tone.wav', wavBytes, 'audio/wav');
    assert.equal(resNoStt.transcriptionStatus, 'offline_adapter_missing');
    assert.ok(resNoStt.limitations.some((l) => l.toLowerCase().includes('not treated as guaranteed offline')));

    registerOfflineSttAdapter({
      name: 'MockOfflineTestEngine',
      transcribe: async () => 'local offline transcript test',
    });
    const resWithStt = await processAudioBytes('tone.wav', wavBytes, 'audio/wav');
    assert.equal(resWithStt.transcriptionStatus, 'transcribed_local');
    assert.equal(resWithStt.transcript, 'local offline transcript test');
  });

  // 7. Video container metadata & pixel-diff scene-change detection
  await test('Video pipeline validates container signatures, rejects malformed videos, and computes frame diff', async () => {
    const mp4Stub = new Uint8Array(16);
    mp4Stub.set(enc('ftyp'), 4);
    assert.equal(detectVideoContainer(mp4Stub), 'mp4/mov');

    const vRes = await processVideoBytes('clip.mp4', mp4Stub, 'video/mp4');
    assert.equal(vRes.fileName, 'clip.mp4');
    assert.ok(vRes.limitations.some((l) => l.toLowerCase().includes('semantic')));

    await assert.rejects(
      () => processVideoBytes('corrupt.mp4', enc('garbage bytes'), 'video/mp4'),
      /Malformed or unsupported video/
    );

    const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    assert.equal(computeFrameDifference(black, black), 0);
    assert.equal(computeFrameDifference(black, white), 1);
  });

  // 8. Structured data: JSON/CSV validation, missing values, duplicates, stats, sort/filter, CSV export
  await test('Structured data pipeline validates JSON/CSV, detects missing/duplicate rows, sorts/filters, and exports CSV', async () => {
    const badJson = await processStructuredDataBytes('bad.json', enc('{oops'));
    assert.equal(badJson.valid, false);
    assert.ok(badJson.validationErrors.length > 0);

    const csv = 'item,score,note\nalpha,10,ok\nbeta,20,\nalpha,10,ok\ngamma,30,great';
    const data = await processStructuredDataBytes('scores.csv', enc(csv));
    assert.equal(data.valid, true);
    assert.equal(data.rowCount, 4);
    assert.equal(data.duplicateRowCount, 1);
    assert.equal(data.missingCellCount, 1);

    const scoreCol = data.schema.find((c) => c.name === 'score')!;
    assert.equal(scoreCol.inferredType, 'number');
    assert.equal(scoreCol.numericStats?.mean, 17.5);
    assert.equal(scoreCol.numericStats?.median, 15);
    assert.equal(scoreCol.numericStats?.max, 30);

    const sorted = filterAndSortRows(data.rows, { query: 'a', sortColumn: 'score', sortDir: 'desc' });
    assert.equal(sorted[0].item, 'gamma');

    const exported = exportDatasetToCsv(data.columns, data.rows);
    assert.ok(exported.startsWith('item,score,note'));
  });

  // 9. Security, large-file, macro, SVG, memory budget & timeout rejection
  await test('SecurityGuard and format validator block executables, macros, SVGs, oversized files, budget overflow, and timeouts', async () => {
    assert.equal(validateMultimodalFile('script.exe', 100, 'application/octet-stream').ok, false);
    assert.equal(validateMultimodalFile('macro.xlsm', 100, 'application/vnd.ms-excel').ok, false);
    assert.equal(validateMultimodalFile('vector.svg', 100, 'image/svg+xml').ok, false);
    assert.equal(validateMultimodalFile('huge.pdf', 25 * 1024 * 1024, 'application/pdf').ok, false);
    assert.equal(
      validateMultimodalFile('ok.txt', 1024, 'text/plain', TOTAL_MEMORY_BUDGET_BYTES).ok,
      false
    );

    await assert.rejects(
      () => withProcessingTimeout(new Promise((r) => setTimeout(r, 100)), 10, 'slow_task'),
      /Processing timeout/
    );
  });

  // 10. Engine persistence, explicit user approval, search, agent integration, export & deletion
  await test('Multimodal engine enforces approval gate, persists, integrates with ORACLE & JEROME, exports, and deletes', async () => {
    const record = await multimodalEngine.ingestBytes({
      fileName: 'phase18_notes.md',
      bytes: enc('# Phase 18 Notes\nLocal multimodal intelligence indexed safely for ORACLE lookup.'),
      mimeType: 'text/markdown',
    });
    assert.equal(record.modality, 'document');
    assert.equal(multimodalEngine.searchAssets('oracle', 'document').length, 1);

    // Must reject indexing without explicit user approval
    await assert.rejects(
      () => multimodalEngine.indexAssetIntoMemory(record.id, false),
      /Explicit user approval/
    );

    const beforeMem = memoryManager.getAll().length;
    const memId = await multimodalEngine.indexAssetIntoMemory(record.id, true);
    assert.ok(memId);
    assert.equal(memoryManager.getAll().length, beforeMem + 1);

    // ORACLE & JEROME read live multimodal library
    const agents = createDefaultAgents();
    const oracle = agents.find((a) => a.id === 'oracle')!;
    const jerome = agents.find((a) => a.id === 'jerome')!;
    const makeCtx = (agent: typeof oracle, cap: 'knowledge_search' | 'media_management', text: string) => {
      const parsed = parseCommand(text);
      return {
        mission: {
          id: 'm_p18_int',
          title: 'Integration',
          rawInput: text,
          category: parsed.category,
          parsed,
          status: 'running' as const,
          dryRun: true,
          createdAt: Date.now(),
          steps: [],
          messages: [],
          timeline: [],
        },
        step: {
          id: 's1',
          order: 1,
          title: cap,
          description: '',
          agentId: agent.id,
          capability: cap,
          dependsOn: [],
          status: 'running' as const,
        },
        agent,
        previousOutputs: {},
        signal: new AbortController().signal,
        emitProgress: () => undefined,
        sendMessage: (toAgentId: string, type: any, summary: string) =>
          messageBus.emit({ missionId: 'm_p18_int', fromAgentId: agent.id, toAgentId, type, summary }),
      };
    };

    const oracleRes = await executeAgentCapability(makeCtx(oracle, 'knowledge_search', 'phase18 multimodal'));
    assert.ok(oracleRes.items?.some((i) => i.includes('phase18_notes.md')));

    const jeromeRes = await executeAgentCapability(makeCtx(jerome, 'media_management', 'catalog assets'));
    assert.ok(jeromeRes.summary.includes('1 asset(s) in Multimodal library'));

    // Export & delete
    const exportedJson = multimodalEngine.exportAssetJson(record.id);
    assert.ok(exportedJson.includes('phase18_notes.md'));
    const deleted = await multimodalEngine.deleteAsset(record.id);
    assert.equal(deleted, true);
    assert.equal(multimodalEngine.getAllAssets().length, 0);
  });

  console.log(`\nALL ${passed} PHASE 18 MULTIMODAL TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('PHASE 18 TEST FAILURE:', err);
  process.exit(1);
});
