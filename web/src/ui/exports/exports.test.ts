// Exports: the block structure per subject and mode, the adversarial text, and what must never be exported.
import { Engine } from '../../core/engine';
import type { SubjectModule } from '../../core/engine';
import { toHtml, toLatex, toMarkdown } from '../../core/doc';
import type { DocBlock, ExportDoc } from '../../core/doc';
import { mathsModule } from '../../demos/mathsModule';
import { physicsModule } from '../../demos/physicsModule';
import { musicModule } from '../../demos/musicModule';
import { codeModule } from '../../demos/codeModule';
import { writingModule } from '../../demos/writingModule';
import { MATHS_SCRIPT } from '../../demos/maths';
import { PHYSICS_SCRIPT } from '../../demos/physics';
import { MUSIC_SCRIPT } from '../../demos/music';
import { CODE_SCRIPT } from '../../demos/code';
import { WRITING_SCRIPT } from '../../demos/writing';
import { demoDoc, exportDemo } from './demoExport';
import { rasteriseDoc } from './figures';
import { crc32, latexFile, parseExportCommand, zip } from './formats';
import { forBackend } from './backend';

const summary = (blocks: DocBlock[]) => blocks.map((b) => (b.k === 'heading' ? `H:${(b.inlines[0] as { s: string }).s}` : b.k === 'image' ? 'IMG' : b.k));

const PHYS_FULL = ['H:Explanation', 'list', 'H:Equations', 'math', 'math', 'math', 'H:Free-body diagram', 'IMG', 'para', 'H:v-t graph', 'IMG', 'para', 'H:Variables and units', 'table'];
const PHYS_EXAM = ['H:Explanation', 'list', 'H:Equations', 'math', 'math', 'math', 'H:Free-body diagram', 'IMG', 'para', 'H:Variables and units', 'table'];

const CASES: [string, SubjectModule, string, string[]][] = [
  ['maths', mathsModule, MATHS_SCRIPT.correct, ['para', 'math', 'para', 'math', 'para', 'math', 'para', 'math']],
  ['physics', physicsModule, PHYSICS_SCRIPT.correct, PHYS_FULL],
  ['music', musicModule, MUSIC_SCRIPT.correct, ['H:Sarali varisai 1', 'para', 'table', 'H:Western staff (Sa = C, an assumption)', 'IMG', 'para']],
  ['code', codeModule, CODE_SCRIPT.natural, ['H:binary search', 'H:Pseudocode', 'code', 'H:Python', 'code', 'H:Flowchart', 'IMG', 'para']],
  ['writing', writingModule, WRITING_SCRIPT.dictation, ['H:The Green Revolution in India', 'para', 'H:Effects', 'para', 'list', 'para', 'H:Criticism', 'para']],
];

function engineWith(m: SubjectModule, mode: 'practice' | 'scribe' | 'assessment', text: string) {
  const e = new Engine();
  e.setSubject(m);
  e.setMode(mode);
  e.handle(text);
  return e;
}

describe('exports: block structure per subject, in practice and in both exam modes', () => {
  for (const mode of ['practice', 'scribe', 'assessment'] as const) {
    for (const [name, m, text, want] of CASES) {
      it(`${name} in ${mode}`, () => {
        const e = engineWith(m, mode, text);
        const { doc } = demoDoc(e.store, name);
        // exam modes never derive a graph, so physics has no graph there
        const expected = name === 'physics' && mode !== 'practice' ? PHYS_EXAM : want;
        expect(summary(doc.blocks)).toEqual(expected);
        // every format renders without throwing, and no verdict or check wording leaks in
        const all = `${toLatex(doc)}\n${toHtml(doc)}\n${toMarkdown(doc)}`;
        expect(all).not.toMatch(/Verified|Consistent|Conflict|Not checked|Invalid/);
        // figures carry a text description as well as the picture
        doc.blocks.forEach((b, i) => {
          if (b.k === 'image') {
            expect(b.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
            expect(b.svg).not.toMatch(/<script|onload|href=/i);
            expect(doc.blocks[i + 1].k).toBe('para');
          }
        });
      });
    }
  }
});

describe('exports: what is in the file', () => {
  it('physics: equations, a table with units, and a description of the diagram that names the forces', () => {
    const { doc } = demoDoc(engineWith(physicsModule, 'practice', PHYSICS_SCRIPT.correct).store, 'p');
    const table = doc.blocks.find((b) => b.k === 'table');
    expect(table && table.k === 'table' && table.header.length).toBe(6);
    const text = toMarkdown(doc);
    expect(text).toMatch(/Description of the figure/);
    expect(text).toMatch(/Free-body diagram: block/);
    expect(text).toMatch(/\$\$/);
  });

  it('music: the grid has one column per akshara and the held and sounded cells', () => {
    const { doc } = demoDoc(engineWith(musicModule, 'practice', MUSIC_SCRIPT.correct).store, 'm');
    const t = doc.blocks.find((b) => b.k === 'table');
    if (!t || t.k !== 'table') throw new Error('no grid');
    expect(t.header).toHaveLength(9);
    expect(t.rows).toHaveLength(2);
    expect(t.caption).toMatch(/Adi tala: 8 aksharas per avartana, divided 4 plus 2 plus 2/);
  });

  it('code: the pseudocode and the Python are exactly the rendered text, answer only', () => {
    const e = engineWith(codeModule, 'practice', CODE_SCRIPT.natural);
    const { doc } = demoDoc(e.store, 'c');
    const code = doc.blocks.filter((b) => b.k === 'code');
    expect(code).toHaveLength(2);
    expect(code[1].k === 'code' && code[1].lang).toBe('python');
    expect(code[1].k === 'code' && code[1].text).toMatch(/^def binary_search\(/);
    expect(toMarkdown(doc)).not.toMatch(/AI test|student test|suspicious/i);
  });

  it('writing: held T3 proposals, diffs and the cut plan are never exported', () => {
    const e = engineWith(writingModule, 'practice', WRITING_SCRIPT.dictation);
    e.handle('polish my answer', { asCommand: true });
    e.handle('Make it a 150-word exam answer', { asCommand: true });
    const types = e.store.all().map((n) => n.type);
    expect(types).toContain('writing.proposal');
    expect(types).toContain('writing.cutplan');
    const { doc } = demoDoc(e.store, 'w');
    const all = `${toLatex(doc)}\n${toHtml(doc)}\n${toMarkdown(doc)}\n${JSON.stringify(doc)}`;
    expect(all).not.toMatch(/most farmers/); // the held T3 rewrite of "many farmers"
    expect(all).not.toMatch(/Simulated polish|Cut \d|cut plan|Held change|writing\.|claim diff/);
    expect(JSON.stringify(doc)).toMatch(/Many farmers/);
  });
});

describe('exports: maths the PDF service accepts', () => {
  // Found in the real run: the service refuses \qquad and \; when it typesets a PDF (422 unsafe_content),
  // while DOCX accepted them. The exporters still use \quad\quad instead.
  it('no export uses \\qquad or \\;', () => {
    const e = engineWith(mathsModule, 'practice', MATHS_SCRIPT.correct);
    const tex = demoDoc(e.store, 'm').doc.blocks.filter((b) => b.k === 'math').map((b) => (b as { tex: string }).tex);
    expect(tex.some((t) => t.includes('dv = '))).toBe(true);
    expect(tex.join('\n')).not.toMatch(/\\qquad|\\;/);
    const p = engineWith(physicsModule, 'practice', PHYSICS_SCRIPT.correct);
    expect(demoDoc(p.store, 'p').doc.blocks.filter((b) => b.k === 'math').map((b) => (b as { tex: string }).tex).join('\n')).not.toMatch(/\\qquad|\\;/);
  });
});

describe('exports: adversarial text and amber raw text', () => {
  const NASTY = '<script>alert(1)</script> \\input{/etc/passwd} $$ ^^41 [x](javascript:alert(1)) # heading | pipe \\write18{x} %comment';
  it('maths: unread words are kept verbatim, and every format makes them data', () => {
    const e = engineWith(mathsModule, 'practice', NASTY);
    const { doc } = demoDoc(e.store, 'adv');
    const raws = doc.blocks.filter((b) => b.k === 'para' && b.inlines.some((i) => i.t === 'text' && i.s.includes('alert(1)')));
    expect(raws.length).toBeGreaterThan(0);
    const html = toHtml(doc);
    expect(html).not.toMatch(/<script>alert/);
    expect(html).toMatch(/&lt;script&gt;/);
    const tex = toLatex(doc);
    expect(tex).not.toMatch(/\\input\{/);
    expect(tex).not.toMatch(/\\write18/);
    expect(toMarkdown(doc)).not.toMatch(/\[x\]\(javascript/);
  });

  it('writing: markup in a sentence stays a sentence', () => {
    const e = engineWith(writingModule, 'practice', 'Heading: Test. # not a heading <b>bold</b> and [link](http://x) here.');
    const { doc } = demoDoc(e.store, 'w');
    expect(toMarkdown(doc)).not.toMatch(/^# not a heading/m);
    expect(toHtml(doc)).toMatch(/&lt;b&gt;bold&lt;\/b&gt;/);
  });

  it('the raw text of an unread physics sentence is in the export as typed', () => {
    const e = engineWith(physicsModule, 'practice', `${PHYSICS_SCRIPT.correct} Purple monkeys dishwasher.`);
    const { doc } = demoDoc(e.store, 'p');
    expect(JSON.stringify(doc)).toMatch(/Purple monkeys dishwasher/);
    expect(JSON.stringify(doc)).toMatch(/Kept as typed/);
  });
});

describe('exports: withheld objects are left out and counted', () => {
  it('a document switched into scribe mode reports what it left out', async () => {
    const e = engineWith(writingModule, 'practice', WRITING_SCRIPT.dictation);
    e.handle('polish my answer', { asCommand: true });
    e.setMode('scribe');
    const r = await exportDemo(e.store, 'w', 'markdown', { save: () => true });
    expect(r.ok).toBe(true);
    expect(r.withheld).toBe(e.store.all().filter((n) => e.store.withheld(n.id) && n.parent === null).length);
  });
});

describe('exports: figures that cannot be drawn', () => {
  const doc = (): ExportDoc => demoDoc(engineWith(physicsModule, 'practice', PHYSICS_SCRIPT.correct).store, 'p').doc;
  it('a failing canvas keeps the text description and says how many figures it could not draw', async () => {
    const { doc: d, report } = await rasteriseDoc(doc(), async () => undefined);
    expect(report).toEqual({ figures: 2, drawn: 0, textOnly: 2 });
    const sent = forBackend(d);
    expect(sent.figuresLeftOut).toBe(2);
    expect(sent.doc.blocks.some((b) => b.k === 'image')).toBe(false);
    expect(JSON.stringify(sent.doc)).toMatch(/Description of the figure/);
    expect(toHtml(d)).toMatch(/<img src="data:image\/svg\+xml;base64,/); // the browser formats still show the drawing
  });
  it('a working rasteriser gives PNGs, which the backend payload keeps and LaTeX collects', async () => {
    const { doc: d, report } = await rasteriseDoc(doc(), async () => 'iVBORw0KGgo=');
    expect(report.drawn).toBe(2);
    expect(forBackend(d).doc.blocks.filter((b) => b.k === 'image')).toHaveLength(2);
    const f = latexFile(d);
    expect(f.name).toMatch(/-latex\.zip$/);
    expect(ArrayBuffer.isView(f.data)).toBe(true);
  });
  it('control characters become U+FFFD before anything is sent', () => {
    const d: ExportDoc = { title: 'T\u0000', lang: 'en', blocks: [{ k: 'para', inlines: [{ t: 'text', s: 'a\u0001b' }] }] };
    const s = forBackend(d).doc;
    expect(s.title).toBe('T\ufffd');
    expect(JSON.stringify(s.blocks)).toContain('a\ufffdb');
  });
});

describe('formats: commands and the zip writer', () => {
  it('voice commands', () => {
    const t = (s: string) => parseExportCommand(s);
    expect(t('export as Word')).toBe('docx');
    expect(t('Scribe, export as a PDF.')).toBe('pdf');
    expect(t('export as LaTeX')).toBe('latex');
    expect(t('export as HTML')).toBe('html');
    expect(t('export as Markdown')).toBe('markdown');
    expect(t('export as JSON')).toBe('json');
    expect(t('export the answer as word document')).toBe('docx');
    expect(t('export as MusicXML')).toBeUndefined();
    expect(t('read the answer')).toBeUndefined();
  });
  it('crc32 and a stored zip', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const z = zip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]);
    expect([...z.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect([...z.slice(-22, -18)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });
});
