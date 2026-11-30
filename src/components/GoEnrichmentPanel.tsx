import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scaleLinear } from "d3";
import { SelectFirstHint } from "./CollapsiblePanel";
import { usePanelStatus } from "./panelState";
import { count, panelStatus } from "./panelStatus";
import { useChosenGroups, useStore } from "../state/store";
import { webRuntime } from "../lib/runtime";
import { downloadPng, downloadSvg } from "../lib/exportImage";
import { estimateTextWidth, truncateToWidth } from "../lib/textMeasure";
import { GO_NAMESPACES, type GoNamespace } from "@achi/core/great";
import { CISTROMEGO_DEFAULTS, DECAY_CHOICES, type CistromeGoSettings } from "@achi/core/cistromeGo";
import {
  GREAT_RUN_DEFAULTS,
  fmtFold,
  fmtKb,
  fmtP,
  goFileStem,
  goNamespaceLabel,
  goTsv,
  runGoEnrichment,
  type GoBackground,
  type GoGroupResult,
  type GoMethod,
  type GoRun,
  type GreatRunSettings,
} from "@achi/core/goEnrichment";
import { selectionColor } from "../lib/selectionColor";
import { ComputeOverlay, type ComputeProgress } from "./ComputeStatus";
import { Icon } from "./Icon";
import { TopRowsInput } from "./TopRowsInput";
import { GoComparePlot } from "./GoComparePlot";
import { markExportStale, registerExport } from "../lib/exportRegistry";
import { goCompareMethods, goMethods } from "@achi/core/analysisExport";

type Method = GoMethod;
type GreatUi = GreatRunSettings;
const GREAT_UI_DEFAULTS: GreatUi = GREAT_RUN_DEFAULTS;

/** A group's result, with its colour in this run. */
interface SubsetResult extends GoGroupResult {
  color: string;
}

/** A run as shown: core's GoRun, the key it was run for, and each group with its colour. */
interface Result extends GoRun {
  key: string;
  assembly: string;
  subsets: SubsetResult[];
}

const INK = "#101826";
const INK_3 = "#8b97a9";
/** Axis lines and scale: the same ink as the motif heatmap's border. */
const AXIS_INK = "#3a4250";
const PAPER = "#ffffff";
const TABLE_ROWS = 100;
/** Terms in the bar chart unless the user picks another number. */
const DEFAULT_TOP_TERMS = 10;
const negLog10 = (q: number) => Math.min(300, q > 0 ? -Math.log10(q) : 300);
const nsLabel = goNamespaceLabel;
/** The term's page in AmiGO, the Gene Ontology Consortium's browser. Opened in a new tab without a referrer: only the GO id leaves the page. */
const amigoUrl = (id: string) => `https://amigo.geneontology.org/amigo/term/${id}`; // ids are GO:nnnnnnn (great.test.ts checks the data)

// Choices and results survive remounts within the session.
const saved = {
  method: "great" as Method,
  ns: "BP" as GoNamespace,
  great: { ...GREAT_UI_DEFAULTS },
  cgo: { ...CISTROMEGO_DEFAULTS },
  results: new Map<Method, Result>(),
  top: DEFAULT_TOP_TERMS,
  /** The comparison across groups as last shown, per method, for "Export analysis". */
  compareTsv: new Map<Method, { tsv: string; top: number; minKappa?: number }>(),
};

export function GoEnrichmentPanel() {
  const allSubsets = useStore((s) => s.subsets);
  const chosen = useChosenGroups();
  const assembly = useStore((s) => s.assembly);
  const sets = useStore((s) => s.sets);
  const mainStatus = useStore((s) => s.status);
  const [method, setMethodState] = useState<Method>(saved.method);
  const [ns, setNsState] = useState<GoNamespace>(saved.ns);
  const [great, setGreatState] = useState<GreatUi>(saved.great);
  const [cgo, setCgoState] = useState<CistromeGoSettings>(saved.cgo);
  const [result, setResult] = useState<Result | null>(saved.results.get(saved.method) ?? null);
  const [activeMask, setActiveMask] = useState<number | null>(null);
  const [progress, setProgress] = useState<ComputeProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => registerExport("go", goExport), []);

  const setMethod = (m: Method) => {
    saved.method = m;
    setMethodState(m);
    setResult(saved.results.get(m) ?? null);
  };
  const setNs = (n: GoNamespace) => setNsState((saved.ns = n));
  const setGreat = (s: GreatUi) => setGreatState((saved.great = s));
  const background = great.background;
  const setCgo = (s: CistromeGoSettings) => setCgoState((saved.cgo = s));

  const universeSig = allSubsets.map((s) => `${s.mask}:${s.nRegions}:${s.nBp}`).join(",");
  const settings = method === "great" ? great : cgo;
  const key = [method, ns, assembly, chosen.map((s) => s.mask).join("|"), universeSig, JSON.stringify(settings), sets.map((s) => s.contentKey).join(",")].join("#");
  const stale = result !== null && result.key !== key;
  useEffect(() => markExportStale("go", stale), [stale]);
  const busy = progress !== null;
  const nSignificant = result ? new Set(result.groups.flatMap((g) => g.rows.filter((r) => r.significant).map((r) => r.id))).size : 0;
  usePanelStatus(panelStatus({ progress, error, hasResult: result !== null, stale, done: `${count(nSignificant, "term")} q < ${result?.qThreshold}` }));
  const active = result?.subsets.find((s) => s.mask === activeMask) ?? result?.subsets[0] ?? null;

  const run = async () => {
    if (!chosen.length) return;
    setError(null);
    const total = chosen.length + 1;
    const label = method === "great" ? `Loading GO annotation for ${assembly}` : `Loading GO annotation and the Cistrome-GO gene model for ${assembly}`;
    setProgress({ done: 0, total, label, unit: "steps" });
    try {
      // Cistrome-GO scores peaks by column 5 of the group's first set (narrowPeak).
      const scoreSource = async (s: (typeof chosen)[number]) => (method === "cistromego" ? await sets.find((x) => x.id === s.memberIds[0])?.file.text() : undefined);
      const groups = await Promise.all(chosen.map(async (s) => ({ mask: s.mask, label: s.label, regions: s.regions, whole: s.whole, scoreSource: await scoreSource(s) })));
      const run = await runGoEnrichment(webRuntime, { method, ns, assembly, groups, allSubsets, great, cgo }, { onProgress: setProgress });
      const r: Result = { ...run, key, assembly, subsets: run.groups.map((g, i) => ({ ...g, color: selectionColor(i) })) };
      const out = r.subsets;
      saved.results.set(method, r);
      setResult(r);
      if (!out.some((s) => s.mask === activeMask)) setActiveMask(out[0]?.mask ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress(null);
    }
  };


  return (
    <div className={`annowrap${busy ? " busy" : ""}`} aria-busy={busy}>
      {busy && <ComputeOverlay label={progress.label} progress={progress} />}
      <div className="rowsplit" style={{ marginBottom: 10, gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div className="tabs" role="tablist" aria-label="GO enrichment method">
            <button className="tab" role="tab" aria-selected={method === "great"} onClick={() => setMethod("great")}>
              GREAT-like
            </button>
            <button className="tab" role="tab" aria-selected={method === "cistromego"} onClick={() => setMethod("cistromego")}>
              Cistrome-GO-like
            </button>
          </div>
          <div className="tabs" role="tablist" aria-label="GO namespace">
            {GO_NAMESPACES.map((n) => (
              <button key={n.id} className="tab" role="tab" aria-selected={ns === n.id} onClick={() => setNs(n.id)}>
                {n.label}
              </button>
            ))}
          </div>
        </div>
        <button className="ghost" disabled={busy || mainStatus === "running" || !chosen.length} onClick={() => void run()}>
          {result ? "Run again" : "Run GO enrichment"}
        </button>
      </div>
      {!chosen.length && (
        <div style={{ margin: "0 0 10px" }}>
          <SelectFirstHint />
        </div>
      )}
      <div className="hint" style={{ margin: "0 0 10px" }}>
        {method === "great" ? (
          <>
            GREAT-like: follows GREAT's approach, reimplemented here. Regions are linked to genes with its basal-plus-extension rule ({fmtKb(great.upstream)} up, {fmtKb(great.downstream)} down, extended up to {fmtKb(great.maxExtension)}).{" "}
            {background === "inputs"
              ? "Each subset is compared with all other regions of this analysis (Fisher's exact test)."
              : "Each subset is compared with the whole genome: GREAT's binomial test over regions and hypergeometric test over genes."}
          </>
        ) : (
          <>
            Cistrome-GO-like: follows the Cistrome-GO approach, reimplemented here (differences are listed in Help). Every gene gets a regulatory potential from the subset's regions near its TSS (exponential decay with distance), adjusted for its typical
            score across Cistrome DB ChIP-seq data; genes are ranked by it and each GO term is tested with the XL-mHG test. Peak scores come from column 5 of the
            first set's file.
          </>
        )}{" "}
        Reference data is downloaded once (GO about 2 MB{method === "cistromego" ? ", gene model 0.6 MB" : ""}). Nothing is uploaded.
      </div>
      {method === "great" ? <GreatSettingsForm value={great} onChange={setGreat} /> : <CistromeGoSettingsForm value={cgo} onChange={setCgo} />}
      {error && <div className="hint error">{error}</div>}
      {stale && !busy && chosen.length > 0 && (
        <div className="setinfo" style={{ marginBottom: 8 }}>
          Settings or selection changed since this result. Press Run again to update it.
        </div>
      )}
      {result && active && chosen.length > 0 && <ResultView result={result} active={active} stale={stale} onSelect={setActiveMask} />}
    </div>
  );
}


/** Every GO run kept this session (one per method) goes into "Export analysis". */
function goExport() {
  const runs = [...saved.results.values()];
  if (!runs.length) return null;
  const compares = runs.flatMap((r) => (r.subsets.length > 1 && saved.compareTsv.has(r.method) ? [saved.compareTsv.get(r.method)!] : []));
  return {
    files: runs.flatMap((r) => {
      const compare = r.subsets.length > 1 ? saved.compareTsv.get(r.method) : undefined;
      return [{ path: `tables/${fileStem(r)}.tsv`, content: goTsv(r) }, ...(compare ? [{ path: `tables/${fileStem(r)}-compare.tsv`, content: compare.tsv }] : [])];
    }),
    methods: {
      methods: runs
        .map(
          (r) =>
            goMethods({
              method: r.method,
              background: r.background,
              namespace: nsLabel(r.ns),
              ...(r.method === "great" ? { great: r.settings as GreatUi } : { cgo: r.settings as CistromeGoSettings }),
            }).methods,
        )
        .concat(compares.map((c) => goCompareMethods(c).methods))
        .join("\n\n"),
      references: [
        ...runs.flatMap((r) => goMethods({ method: r.method, background: r.background, namespace: "", great: r.settings as GreatUi, cgo: r.settings as CistromeGoSettings }).references),
        ...new Set(compares.flatMap((c) => goCompareMethods(c).references)),
      ],
    },
  };
}

const fileStem = goFileStem;
const exportTsv = (r: Result, only?: SubsetResult) => {
  const blob = new Blob([goTsv(r, only?.mask)], { type: "text/tab-separated-values" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileStem(r)}${only ? `-${only.label.replace(/[^\w.-]+/g, "_")}` : ""}.tsv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

const methodLabel = (r: Result) => (r.method === "cistromego" ? "Cistrome-GO-like (XL-mHG)" : r.background === "genome" ? "GREAT-like, vs. genome" : "GREAT-like, vs. input sets");

/** The finished result: one tab per subset, each with its own chart, table and downloads. Memoised so progress updates during a run don't re-render it. */
const ResultView = memo(function ResultView({ result, active, stale, onSelect }: { result: Result; active: SubsetResult; stale: boolean; onSelect: (mask: number) => void }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [top, setTopState] = useState(saved.top);
  const setTop = (n: number) => setTopState((saved.top = n));
  const nEnriched = active.rows.filter((r) => r.fold > 1).length;
  const metric = result.method === "cistromego" ? "XL-mHG" : result.background === "genome" ? "binomial" : "Fisher";
  const foldLabel = result.method === "great" && result.background === "inputs" ? "odds ratio" : "fold";
  const compareInput = useMemo(
    () => ({ assembly: result.assembly, ns: result.ns, qThreshold: result.qThreshold, metric, foldLabel, stem: fileStem(result), groups: result.subsets }),
    [result, metric, foldLabel],
  );
  const onCompareTsv = useCallback(
    (tsv: { tsv: string; top: number; minKappa?: number } | null) => {
      if (tsv) saved.compareTsv.set(result.method, tsv);
      else saved.compareTsv.delete(result.method);
    },
    [result.method],
  );
  return (
    <div className={`${stale ? "stale " : ""}${result.subsets.length > 1 ? "gocols" : ""}`}>
      {result.subsets.length > 1 && (
        <section aria-label="GO terms across subsets">
          <div className="eyebrow" style={{ margin: "2px 0 8px" }}>
            Across Subsets
          </div>
          <GoComparePlot input={compareInput} onTsv={onCompareTsv} />
        </section>
      )}
      <section aria-label="GO terms of each subset">
        {result.subsets.length > 1 && (
          <div className="eyebrow" style={{ margin: "2px 0 8px" }}>
            Each Subset
          </div>
        )}
      <div className="tabs wrap" role="tablist" aria-label="Subset" style={{ marginBottom: 8 }}>
        {result.subsets.map((s) => {
          const nSig = s.rows.filter((r) => r.significant).length;
          return (
            <button key={s.mask} className="tab" role="tab" aria-selected={s.mask === active.mask} onClick={() => onSelect(s.mask)} title={`${nSig} significant term${nSig === 1 ? "" : "s"}`}>
              <span className="swatch" style={{ background: s.color, marginRight: 6 }} />
              {s.label}
              <span className="tabcount">{nSig}</span>
            </button>
          );
        })}
      </div>
      <div className="setinfo" style={{ margin: "0 0 8px" }}>
        {active.summary}
      </div>
      <GoBarChart
        subset={active}
        title={`${active.label} — ${nsLabel(result.ns)}, ${methodLabel(result)}`}
        metric={metric}
        foldLabel={foldLabel}
        qThreshold={result.qThreshold}
        top={top}
        svgRef={svgRef}
      />
      <div className="plotactions">
        <TopRowsInput value={top} max={nEnriched} noun="terms" chart="bar chart" def={DEFAULT_TOP_TERMS} onChange={setTop} />
        <span style={{ marginRight: "auto" }} />
        <button className="iconbtn" title={`Download all terms for ${active.label} as TSV`} aria-label={`Download GO results for ${active.label} as TSV`} onClick={() => exportTsv(result, active)}>
          <Icon name="download" />
        </button>
        <button className="iconbtn" title="Download all terms for every subset as one TSV" onClick={() => exportTsv(result)}>
          TSV (all)
        </button>
        <button className="iconbtn" title="Export SVG" onClick={() => svgRef.current && downloadSvg(svgRef.current, `${fileStem(result)}.svg`)}>
          SVG
        </button>
        <button className="iconbtn" title="Export PNG" onClick={() => svgRef.current && void downloadPng(svgRef.current, `${fileStem(result)}.png`)}>
          PNG
        </button>
      </div>
      <div className="regions-scroll" style={{ maxHeight: 320, marginTop: 8 }}>
        <table className="subtable" aria-label={`GO terms for ${active.label}`}>
          <thead>
            <tr>
              <th>Term</th>
              <th>{result.method === "great" && result.background === "inputs" ? "Odds ratio" : "Fold"}</th>
              <th>q</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {active.rows.slice(0, TABLE_ROWS).map((r) => (
              <tr key={r.id}>
                <td>
                  {r.name}{" "}
                  <a className="golink" href={amigoUrl(r.id)} target="_blank" rel="noopener noreferrer" title={`Open ${r.id} in AmiGO (new tab)`}>
                    {r.id}
                  </a>
                </td>
                <td className="mono">{fmtFold(r.fold)}</td>
                <td className="mono" style={{ whiteSpace: "nowrap" }}>
                  {fmtP(r.q)}
                  {r.significant ? " *" : ""}
                </td>
                <td className="setinfo">
                  {r.detail}
                  {r.genes && r.genes.length > 0 && (
                    <>
                      <br />
                      <span className="mono" title={r.genes.join(", ")}>
                        {r.genes.slice(0, 12).join(", ")}
                        {r.genes.length > 12 ? ` … +${r.genes.length - 12}` : ""}
                      </span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="setinfo">
        {active.rows.length > TABLE_ROWS ? `First ${TABLE_ROWS} of ${active.rows.length.toLocaleString()} terms; the TSV has all of them.` : `${active.rows.length.toLocaleString()} terms.`} * q &lt;{" "}
        {result.qThreshold}
        {result.method === "great" && result.background === "genome" ? " for both tests and fold above the minimum" : ""}.
      </div>
      </section>
    </div>
  );
});

/* ---------- settings ---------- */

export function NumField(props: { label: string; value: number; def: number; scale?: number; unit?: string; min: number; max: number; step?: number; help?: string; onChange: (v: number) => void }) {
  const { label, value, def, scale = 1, unit, min, max, step = 1, help, onChange } = props;
  const shown = String(+(value / scale).toPrecision(6));
  const [text, setText] = useState(shown);
  const [prevShown, setPrevShown] = useState(shown);
  if (shown !== prevShown) {
    // value changed from outside (e.g. reset): show it
    setPrevShown(shown);
    setText(shown);
  }
  const commit = () => {
    const v = Number(text) * scale;
    if (text.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v);
    else setText(shown);
  };
  const changed = value !== def;
  return (
    <label className="param" title={help}>
      <span className="k">
        {label}
        {changed && <span className="changed"> · default {String(+(def / scale).toPrecision(6))}</span>}
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
        <input
          className="param-text"
          type="number"
          inputMode="decimal"
          min={min / scale}
          max={max / scale}
          step={step}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          style={{ width: 84 }}
          aria-label={label}
        />
        <span className="setinfo" style={{ margin: 0, minWidth: 34 }}>
          {unit ?? ""}
        </span>
      </span>
    </label>
  );
}

export function SettingsShell({ nChanged, onReset, children }: { nChanged: number; onReset: () => void; children: React.ReactNode }) {
  return (
    <details className="gosettings">
      <summary>
        Settings <span className="setinfo">{nChanged ? `· ${nChanged} changed from the defaults` : "· defaults"}</span>
      </summary>
      <div className="gosettings-grid">{children}</div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
        <button className="ghost" disabled={!nChanged} onClick={onReset}>
          Reset to defaults
        </button>
      </div>
    </details>
  );
}

const countChanged = <T extends object>(v: T, d: T) => (Object.keys(d) as (keyof T)[]).filter((k) => v[k] !== d[k]).length;

function GreatSettingsForm({ value, onChange }: { value: GreatUi; onChange: (s: GreatUi) => void }) {
  const d = GREAT_UI_DEFAULTS;
  const set = (patch: Partial<GreatUi>) => onChange({ ...value, ...patch });
  return (
    <SettingsShell nChanged={countChanged(value, d)} onReset={() => onChange({ ...d })}>
      <label className="param" title="Genome: GREAT's binomial test over regions and hypergeometric test over genes, against the whole genome. Input sets: Fisher's exact test of the subset's regions against all other regions of this analysis.">
        <span className="k">
          Background{value.background !== d.background && <span className="changed"> · default genome</span>}
        </span>
        <select value={value.background} onChange={(e) => set({ background: e.target.value as GoBackground })} aria-label="Background">
          <option value="genome">Genome</option>
          <option value="inputs">Input sets</option>
        </select>
      </label>
      <NumField label="Basal domain upstream" unit="kb" scale={1000} step={0.5} value={value.upstream} def={d.upstream} min={0} max={100_000} onChange={(v) => set({ upstream: Math.round(v) })} help="Basal regulatory domain: this far upstream of each TSS, regardless of other genes." />
      <NumField label="Basal domain downstream" unit="kb" scale={1000} step={0.5} value={value.downstream} def={d.downstream} min={0} max={100_000} onChange={(v) => set({ downstream: Math.round(v) })} help="Basal regulatory domain: this far downstream of each TSS." />
      <NumField label="Maximum extension" unit="kb" scale={1000} step={50} value={value.maxExtension} def={d.maxExtension} min={0} max={5_000_000} onChange={(v) => set({ maxExtension: Math.round(v) })} help="Each domain extends to the nearest other gene's basal domain, but no further than this from its TSS in each direction." />
      <NumField label="Smallest term" unit="genes" value={value.minGenes} def={d.minGenes} min={1} max={value.maxGenes} onChange={(v) => set({ minGenes: Math.round(v) })} help="Terms with fewer annotated genes are not tested (and not counted in the FDR correction)." />
      <NumField label="Largest term" unit="genes" value={value.maxGenes} def={d.maxGenes} min={value.minGenes} max={2000} onChange={(v) => set({ maxGenes: Math.round(v) })} help="Terms with more annotated genes are not tested. The bundled GO data holds terms of up to 2,000 genes." />
      <NumField label="q-value threshold" step={0.01} value={value.qThreshold} def={d.qThreshold} min={0.0001} max={1} onChange={(v) => set({ qThreshold: v })} help="Benjamini–Hochberg q below which a term is called significant." />
      {value.background === "genome" && (
        <NumField label="Minimum region fold" step={0.5} value={value.minFold} def={d.minFold} min={0} max={100} onChange={(v) => set({ minFold: v })} help="GREAT's second filter: binomial fold enrichment at least this." />
      )}
    </SettingsShell>
  );
}

function CistromeGoSettingsForm({ value, onChange }: { value: CistromeGoSettings; onChange: (s: CistromeGoSettings) => void }) {
  const d = CISTROMEGO_DEFAULTS;
  const set = (patch: Partial<CistromeGoSettings>) => onChange({ ...value, ...patch });
  const TOPS: (number | "all")[] = [1000, 2000, 5000, 10_000, 15_000, 20_000, "all"];
  return (
    <SettingsShell nChanged={countChanged(value, d)} onReset={() => onChange({ ...d })}>
      <label className="param" title="Distance at which a region's contribution to a gene's regulatory potential halves. Auto: 1 kb when at least 20% of the top peaks lie within 1 kb of a TSS (promoter-type), else 10 kb.">
        <span className="k">
          Half-decay distance{value.decay !== d.decay && <span className="changed"> · default auto</span>}
        </span>
        <select value={String(value.decay)} onChange={(e) => set({ decay: e.target.value === "auto" ? "auto" : Number(e.target.value) })}>
          {DECAY_CHOICES.map((c) => (
            <option key={String(c)} value={String(c)}>
              {c === "auto" ? "Auto (1 or 10 kb)" : fmtKb(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="param" title="Regions used for the regulatory potential: the top N by score (column 5), when every region has one; otherwise all regions.">
        <span className="k">
          Peaks used{value.topPeaks !== d.topPeaks && <span className="changed"> · default top 10,000</span>}
        </span>
        <select value={String(value.topPeaks)} onChange={(e) => set({ topPeaks: e.target.value === "all" ? "all" : Number(e.target.value) })}>
          {TOPS.map((t) => (
            <option key={String(t)} value={String(t)}>
              {t === "all" ? "All" : `Top ${t.toLocaleString()}`}
            </option>
          ))}
        </select>
      </label>
      <NumField label="Smallest term" unit="genes" value={value.minGenes} def={d.minGenes} min={1} max={value.maxGenes} onChange={(v) => set({ minGenes: Math.round(v) })} help="Cistrome-GO tests terms with more than 10 and fewer than 2,000 genes." />
      <NumField label="Largest term" unit="genes" value={value.maxGenes} def={d.maxGenes} min={value.minGenes} max={2000} onChange={(v) => set({ maxGenes: Math.round(v) })} help="The bundled GO data holds terms of up to 2,000 genes." />
      <NumField label="XL-mHG L (at most)" unit="genes" step={100} value={value.maxL} def={d.maxL} min={1} max={30_000} onChange={(v) => set({ maxL: Math.round(v) })} help="Only cutoffs within the top L ranked genes are considered; L is also capped at the number of genes with a positive adjusted RP." />
      <NumField label="q-value threshold" step={0.05} value={value.qThreshold} def={d.qThreshold} min={0.0001} max={1} onChange={(v) => set({ qThreshold: v })} help="go.cistrome.org reports terms with FDR < 0.2." />
      <label className="param" title="Of two terms whose gene sets have Jaccard index > 0.85, keep only the larger, as Cistrome-GO does.">
        <span className="k">
          Remove redundant terms (Jaccard &gt; 0.85){value.dedup !== d.dedup && <span className="changed"> · default on</span>}
        </span>
        <input type="checkbox" checked={value.dedup} onChange={(e) => set({ dedup: e.target.checked })} style={{ accentColor: "var(--accent)" }} />
      </label>
    </SettingsShell>
  );
}

/* ---------- chart ---------- */

/** Top enriched terms of one subset: bars of −log10 q in the subset's colour on a scaled top axis, term names direct-labelled. */
function GoBarChart(props: { subset: SubsetResult; title: string; metric: string; foldLabel: string; qThreshold: number; top: number; svgRef: React.RefObject<SVGSVGElement | null> }) {
  const { subset, title, metric, foldLabel, qThreshold, top: nTop, svgRef } = props;
  const LABEL_W = 280;
  const BAR_MAX = 240;
  const ROW = 18;
  const PAD = 10;
  const HEAD = 22;
  const AXIS = 20; // tick labels and ticks above the bars
  const top = subset.rows.filter((r) => r.fold > 1).slice(0, nTop);
  const x0 = PAD + LABEL_W + 8;
  const x = scaleLinear()
    .domain([0, Math.max(1, negLog10(qThreshold) * 1.15, ...top.map((r) => negLog10(r.q)))])
    .range([x0, x0 + BAR_MAX])
    .nice(5);
  const ticks = x.ticks(5);
  const axisTitle = "−log₁₀ q";
  const footer = `Bar: −log₁₀ q (${metric}); dashed line q = ${qThreshold}; label: ${foldLabel}. Faded: not significant.`;
  const barsTop = PAD + HEAD + AXIS;
  const barsBottom = barsTop + Math.max(1, top.length) * ROW;
  const height = barsBottom + 30;
  const width = Math.max(x0 + BAR_MAX + 18 + estimateTextWidth(axisTitle, 10) + PAD, x0 + BAR_MAX + 60, PAD + estimateTextWidth(footer, 10) + PAD, PAD + 14 + estimateTextWidth(title, 11.5) + PAD);
  const thresholdX = x(negLog10(qThreshold));
  return (
    <div className="heatwrap">
      <svg ref={svgRef} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Top GO terms for ${subset.label}`}>
        <rect x={0} y={0} width={width} height={height} fill={PAPER} />
        <rect x={PAD} y={PAD + 2} width={9} height={9} rx={2} fill={subset.color} />
        <text x={PAD + 14} y={PAD + 11} fontSize={11.5} fill={INK} fontWeight={500}>
          {title}
        </text>
        {/* top axis: −log10 q scale */}
        <g fontSize={10} fill={AXIS_INK}>
          <line x1={x0} x2={x0 + BAR_MAX} y1={barsTop} y2={barsTop} stroke={AXIS_INK} strokeWidth={1} shapeRendering="crispEdges" />
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={barsTop - 4} y2={barsTop} stroke={AXIS_INK} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={x(t)} y={barsTop - 7} textAnchor="middle" fontFamily="monospace">
                {t}
              </text>
            </g>
          ))}
          <text x={x0 + BAR_MAX + 18} y={barsTop - 7}>
            {axisTitle}
          </text>
        </g>
        <line x1={thresholdX} x2={thresholdX} y1={barsTop} y2={barsBottom + 4} stroke={INK_3} strokeDasharray="3 3" strokeWidth={1} />
        {!top.length && (
          <text x={PAD} y={barsTop + 12} fontSize={11} fill={INK_3}>
            No enriched terms
          </text>
        )}
        {top.map((r, i) => {
          const ry = barsTop + i * ROW;
          const w = Math.max(2, x(negLog10(r.q)) - x0);
          return (
            <g key={r.id}>
              <title>{`${r.name} (${r.id})\n${r.detail}${r.genes?.length ? `\n${r.genes.slice(0, 20).join(", ")}` : ""}`}</title>
              <text x={PAD + LABEL_W} y={ry + 12} textAnchor="end" fontSize={11} fill={INK}>
                {truncateToWidth(r.name, LABEL_W - 4, 11)}
              </text>
              <rect x={x0} y={ry + 3} width={w} height={ROW - 6} rx={2} fill={subset.color} opacity={r.significant ? 0.9 : 0.4} />
              <text x={x0 + 4 + w} y={ry + 12} fontSize={10} fontFamily="monospace" fill={INK_3}>
                {fmtFold(r.fold)}×
              </text>
            </g>
          );
        })}
        {/* left axis: the bars' baseline */}
        <line x1={x0} x2={x0} y1={barsTop} y2={barsBottom} stroke={AXIS_INK} strokeWidth={1} shapeRendering="crispEdges" />
        <text x={PAD} y={height - 8} fontSize={10} fill={INK_3}>
          {footer}
        </text>
      </svg>
    </div>
  );
}
