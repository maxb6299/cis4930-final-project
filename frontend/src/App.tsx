import { useState, useEffect, useMemo } from "react";
import BubbleScatterPlot from "./components/BubbleScatterPlot";
import SecondaryBarChart from "./components/SecondaryBarChart";
import { TreatmentRecord, ModalitySummary } from "./types";
import "./App.css";

const API_URL =
  process.env.REACT_APP_API_URL || "http://127.0.0.1:5001/api/data";

export const TREATMENT_COLORS = [
  "#4e79a7",
  "#f28e2b",
  "#e15759",
  "#76b7b2",
  "#59a14f",
  "#edc948",
  "#b07aa1",
  "#ff9da7",
  "#9c755f",
  "#bab0ac",
];

export default function App() {
  const [rawData, setRawData] = useState<TreatmentRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filter & display controls
  const [selectedIllness, setSelectedIllness] = useState<string>("ALL");
  const [selectedComparator, setSelectedComparator] = useState<string>("ALL");
  const [showSpreadWhiskers, setShowSpreadWhiskers] = useState<boolean>(true);
  const [view1Aggregation, setView1Aggregation] = useState<
    "grouped" | "individual"
  >("grouped");
  const [view2Mode, setView2Mode] = useState<"hours" | "forest">("hours");

  // Linked Macro-to-Micro state
  const [hoveredTreatment, setHoveredTreatment] = useState<string | null>(null);
  const [selectedTreatment, setSelectedTreatment] = useState<string | null>(
    null,
  );
  const [hoveredRecordId, setHoveredRecordId] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

  useEffect(() => {
    fetch(API_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((payload: { data?: Record<string, any>[] }) => {
        const rows: TreatmentRecord[] = (payload.data || []).map((d, idx) => {
          const effectVal =
            d.value != null ? Number(d.value) : Number(d.hedges_g);
          const illnessLabel = String(d.illness_key || d.illness || "");
          return {
            source_citation: String(d.source_citation || ""),
            treatment: String(d.treatment || "Unknown").trim(),
            illness: illnessLabel,
            comparator: String(d.comparator || ""),
            comparator_key: String(d.comparator_key || ""),
            unit: String(d.unit || "Hedges' g"),
            _id: `${d.treatment}-${illnessLabel}-${d.comparator_key}-${idx}`,
            hedges_g: effectVal,
            ci_lower: d.ci_lower != null ? Number(d.ci_lower) : null,
            ci_upper: d.ci_upper != null ? Number(d.ci_upper) : null,
            sample_size_n:
              d.sample_size_n != null ? Number(d.sample_size_n) : 100,
            num_trials: d.num_trials != null ? Number(d.num_trials) : null,
            clinician_hours: Number(d.clinician_hours || 0),
            patient_hours: Number(d.patient_hours || 0),
            friction_score: Number(d.friction_score || 0),
            hours_notes: d.hours_notes ? String(d.hours_notes) : null,
            notes: d.notes ? String(d.notes) : null,
          };
        });
        setRawData(rows);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(`Could not load data from Flask (${API_URL}): ${err.message}`);
        setLoading(false);
      });
  }, []);

  const illnesses = useMemo(
    () => [
      "ALL",
      ...Array.from(new Set(rawData.map((d) => d.illness).filter(Boolean))),
    ],
    [rawData],
  );

  const comparators = useMemo(
    () => [
      "ALL",
      ...Array.from(
        new Set(
          rawData.map((d) => d.comparator_key || d.comparator).filter(Boolean),
        ),
      ),
    ],
    [rawData],
  );

  const colorMap = useMemo(() => {
    const uniqueTreatments = Array.from(
      new Set(rawData.map((d) => d.treatment)),
    );
    const map: Record<string, string> = {};
    uniqueTreatments.forEach((t, i) => {
      map[t] = TREATMENT_COLORS[i % TREATMENT_COLORS.length];
    });
    return map;
  }, [rawData]);

  // Micro-level filtered records
  const filteredData = useMemo(() => {
    return rawData.filter((d) => {
      const matchIllness =
        selectedIllness === "ALL" || d.illness === selectedIllness;
      const compVal = d.comparator_key || d.comparator;
      const matchComp =
        selectedComparator === "ALL" || compVal === selectedComparator;
      return matchIllness && matchComp && !Number.isNaN(d.hedges_g);
    });
  }, [rawData, selectedIllness, selectedComparator]);

  // Macro-level N-weighted summaries grouped by treatment modality
  const modalitySummaries: ModalitySummary[] = useMemo(() => {
    const groups = new Map<string, TreatmentRecord[]>();
    filteredData.forEach((row) => {
      const list = groups.get(row.treatment) || [];
      list.push(row);
      groups.set(row.treatment, list);
    });

    const summaries: ModalitySummary[] = [];
    groups.forEach((studies, treatment) => {
      const totalN = studies.reduce(
        (sum, s) => sum + (s.sample_size_n || 1),
        0,
      );
      const totalTrials = studies.reduce(
        (sum, s) => sum + (s.num_trials || 1),
        0,
      );

      const weightedG =
        studies.reduce(
          (sum, s) => sum + s.hedges_g * (s.sample_size_n || 1),
          0,
        ) / totalN;
      const weightedFriction =
        studies.reduce(
          (sum, s) => sum + s.friction_score * (s.sample_size_n || 1),
          0,
        ) / totalN;
      const weightedClinicianHours =
        studies.reduce(
          (sum, s) => sum + s.clinician_hours * (s.sample_size_n || 1),
          0,
        ) / totalN;
      const weightedPatientHours =
        studies.reduce(
          (sum, s) => sum + s.patient_hours * (s.sample_size_n || 1),
          0,
        ) / totalN;

      const minG = Math.min(...studies.map((s) => s.ci_lower ?? s.hedges_g));
      const maxG = Math.max(...studies.map((s) => s.ci_upper ?? s.hedges_g));

      summaries.push({
        treatment,
        studyCount: studies.length,
        totalN,
        totalTrials,
        weightedG,
        minG,
        maxG,
        weightedFriction,
        weightedClinicianHours,
        weightedPatientHours,
        studies,
      });
    });

    return summaries;
  }, [filteredData]);

  const activeRecordId = hoveredRecordId || selectedRecordId;
  const activeRecord = useMemo(
    () => filteredData.find((d) => d._id === activeRecordId) || null,
    [filteredData, activeRecordId],
  );

  const activeTreatment =
    hoveredTreatment || activeRecord?.treatment || selectedTreatment;

  const activeSummary = useMemo(
    () =>
      modalitySummaries.find((s) => s.treatment === activeTreatment) || null,
    [modalitySummaries, activeTreatment],
  );

  const clearSelection = () => {
    setSelectedTreatment(null);
    setSelectedRecordId(null);
  };

  if (loading)
    return (
      <div className="status-screen">Loading dataset from Flask backend...</div>
    );
  if (error) return <div className="status-screen error">{error}</div>;

  return (
    <div className="dashboard-container">
      <header className="dashboard-header">
        <div>
          <h1>Quick Fixes, Slow Cures: Efficacy vs. Implementation Friction</h1>
          <p className="subtitle">
            Exploring the Treatment-Prevalence Paradox in Mental Health Care
            &bull; CIS 4930
          </p>
        </div>

        <div className="controls-bar">
          <label className="control-group">
            <span>Condition / Illness</span>
            <select
              value={selectedIllness}
              onChange={(e) => {
                setSelectedIllness(e.target.value);
                clearSelection();
              }}
            >
              {illnesses.map((ill) => (
                <option key={ill} value={ill}>
                  {ill === "ALL" ? "All Conditions" : ill}
                </option>
              ))}
            </select>
          </label>

          <label className="control-group">
            <span>Control / Baseline</span>
            <select
              value={selectedComparator}
              onChange={(e) => {
                setSelectedComparator(e.target.value);
                clearSelection();
              }}
            >
              {comparators.map((comp) => (
                <option key={comp} value={comp}>
                  {comp === "ALL" ? "All Comparators" : comp}
                </option>
              ))}
            </select>
          </label>

          <label className="checkbox-control">
            <input
              type="checkbox"
              checked={showSpreadWhiskers}
              onChange={(e) => setShowSpreadWhiskers(e.target.checked)}
            />
            <span>Show Study Range / CI</span>
          </label>
        </div>
      </header>

      <main className="viz-grid">
        <section className="viz-card">
          <div className="viz-card-header">
            <div>
              <h2>
                View 1: Efficacy vs. Friction (
                {view1Aggregation === "grouped"
                  ? "N-Weighted Modality"
                  : "All Individual Studies"}
                )
              </h2>
              <p className="viz-caption">
                {view1Aggregation === "grouped"
                  ? "Each bubble is an N-weighted cluster per treatment. Click a bubble to filter/highlight its individual studies in View 2."
                  : "Showing every individual study row colored by treatment modality."}
              </p>
            </div>

            <div className="mode-toggle">
              <button
                className={view1Aggregation === "grouped" ? "active" : ""}
                onClick={() => setView1Aggregation("grouped")}
              >
                Clustered
              </button>
              <button
                className={view1Aggregation === "individual" ? "active" : ""}
                onClick={() => setView1Aggregation("individual")}
              >
                All Rows
              </button>
            </div>
          </div>

          <BubbleScatterPlot
            summaries={modalitySummaries}
            records={filteredData}
            aggregation={view1Aggregation}
            colorMap={colorMap}
            showSpreadWhiskers={showSpreadWhiskers}
            activeTreatment={activeTreatment}
            activeRecordId={activeRecordId}
            selectedTreatment={selectedTreatment}
            onHoverTreatment={(t) => {
              setHoveredTreatment(t);
              if (t) setHoveredRecordId(null);
            }}
            onSelectTreatment={(t) => {
              setSelectedRecordId(null);
              setSelectedTreatment((prev) => (prev === t ? null : t));
            }}
            onHoverRecord={setHoveredRecordId}
            onSelectRecord={(id) => {
              setSelectedTreatment(null);
              setSelectedRecordId((prev) => (prev === id ? null : id));
            }}
          />
        </section>

        <section className="viz-card">
          <div className="viz-card-header">
            <div>
              <h2>
                {view2Mode === "hours"
                  ? "View 2: Individual Study Labor Breakdown (Hours)"
                  : "View 2: Individual Study Effect Sizes & 95% CIs"}
              </h2>
              <p className="viz-caption">
                {activeTreatment
                  ? `Highlighting ${activeSummary?.studyCount || 0} study rows for ${activeTreatment} (click bubble again to show all).`
                  : "All individual meta-analyses & trials sorted by burden/efficacy."}
              </p>
            </div>

            <div className="mode-toggle">
              <button
                className={view2Mode === "hours" ? "active" : ""}
                onClick={() => setView2Mode("hours")}
              >
                Labor Hours
              </button>
              <button
                className={view2Mode === "forest" ? "active" : ""}
                onClick={() => setView2Mode("forest")}
              >
                95% CI Forest
              </button>
            </div>
          </div>

          <SecondaryBarChart
            data={filteredData}
            colorMap={colorMap}
            mode={view2Mode}
            activeTreatment={activeTreatment}
            activeRecordId={activeRecordId}
            selectedRecordId={selectedRecordId}
            onHoverRecord={setHoveredRecordId}
            onSelectRecord={(id) => {
              setSelectedTreatment(null);
              setSelectedRecordId((prev) => (prev === id ? null : id));
            }}
          />
        </section>
      </main>

      <footer className="detail-panel">
        {activeRecord ? (
          <div className="detail-content">
            <div className="detail-title">
              <span
                className="color-dot"
                style={{ backgroundColor: colorMap[activeRecord.treatment] }}
              />
              <strong>{activeRecord.treatment}</strong>
              <span className="badge">{activeRecord.illness}</span>
              <span className="badge secondary">
                vs. {activeRecord.comparator}
              </span>
              {(selectedTreatment || selectedRecordId) && (
                <button className="clear-btn" onClick={clearSelection}>
                  Clear Selection ×
                </button>
              )}
            </div>
            <div className="detail-metrics">
              <span>
                <strong>Efficacy ({activeRecord.unit || "Hedges' g"}):</strong>{" "}
                {activeRecord.hedges_g.toFixed(2)}
                {activeRecord.ci_lower != null && activeRecord.ci_upper != null
                  ? ` [${activeRecord.ci_lower.toFixed(2)}, ${activeRecord.ci_upper.toFixed(2)}]`
                  : ""}
              </span>
              <span>
                <strong>Friction Score:</strong>{" "}
                {activeRecord.friction_score.toFixed(1)} (
                {activeRecord.clinician_hours}h clinician +{" "}
                {activeRecord.patient_hours}h patient)
              </span>
              <span>
                <strong>Sample:</strong> N ={" "}
                {activeRecord.sample_size_n?.toLocaleString()}
                {activeRecord.num_trials
                  ? ` across ${activeRecord.num_trials} trials`
                  : ""}
              </span>
              <span>
                <strong>Source:</strong> {activeRecord.source_citation}
              </span>
            </div>
            {(activeRecord.notes || activeRecord.hours_notes) && (
              <p className="detail-notes">
                {activeRecord.notes}{" "}
                {activeRecord.hours_notes
                  ? `(${activeRecord.hours_notes})`
                  : ""}
              </p>
            )}
          </div>
        ) : activeSummary ? (
          <div className="detail-content">
            <div className="detail-title">
              <span
                className="color-dot"
                style={{ backgroundColor: colorMap[activeSummary.treatment] }}
              />
              <strong>{activeSummary.treatment} (Modality Cluster)</strong>
              <span className="badge">
                {activeSummary.studyCount}{" "}
                {activeSummary.studyCount === 1 ? "Study Row" : "Study Rows"}
              </span>
              <span className="badge secondary">
                Combined N = {activeSummary.totalN.toLocaleString()}
              </span>
              {(selectedTreatment || selectedRecordId) && (
                <button className="clear-btn" onClick={clearSelection}>
                  Clear Selection ×
                </button>
              )}
            </div>
            <div className="detail-metrics">
              <span>
                <strong>N-Weighted Effect Size:</strong>{" "}
                {activeSummary.weightedG.toFixed(2)} (Range:{" "}
                {activeSummary.minG.toFixed(2)} to{" "}
                {activeSummary.maxG.toFixed(2)})
              </span>
              <span>
                <strong>N-Weighted Friction:</strong>{" "}
                {activeSummary.weightedFriction.toFixed(1)} (
                {activeSummary.weightedClinicianHours.toFixed(1)}h clinician +{" "}
                {activeSummary.weightedPatientHours.toFixed(1)}h patient)
              </span>
              <span>
                <strong>Included Studies:</strong>{" "}
                {Array.from(
                  new Set(activeSummary.studies.map((s) => s.source_citation)),
                ).join("; ")}
              </span>
            </div>
          </div>
        ) : (
          <p className="detail-placeholder">
            Hover or click any treatment cluster in View 1 to highlight all its
            individual studies in View 2, or hover any bar in View 2 to inspect
            a single study.
          </p>
        )}
      </footer>
    </div>
  );
}
