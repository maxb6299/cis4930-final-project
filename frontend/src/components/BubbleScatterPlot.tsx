import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import { TreatmentRecord, ModalitySummary } from "../types";

interface BubbleScatterPlotProps {
  summaries: ModalitySummary[];
  records: TreatmentRecord[];
  aggregation: "grouped" | "individual";
  colorMap: Record<string, string>;
  showSpreadWhiskers: boolean;
  activeTreatment: string | null;
  activeRecordId: string | null;
  selectedTreatment: string | null;
  onHoverTreatment: (treatment: string | null) => void;
  onSelectTreatment: (treatment: string) => void;
  onHoverRecord: (id: string | null) => void;
  onSelectRecord: (id: string) => void;
}

interface TooltipState {
  x: number;
  y: number;
  summary?: ModalitySummary;
  record?: TreatmentRecord;
}

export default function BubbleScatterPlot({
  summaries,
  records,
  aggregation,
  colorMap,
  showSpreadWhiskers,
  activeTreatment,
  activeRecordId,
  selectedTreatment,
  onHoverTreatment,
  onSelectTreatment,
  onHoverRecord,
  onSelectRecord,
}: BubbleScatterPlotProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const legendItems = [...summaries].sort((a, b) =>
    a.treatment.localeCompare(b.treatment),
  );

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const width = 620;
    const height = 470;
    const margin = { top: 24, right: 36, bottom: 54, left: 60 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const g = svg
      .attr("viewBox", `0 0 ${width} ${height}`)
      .append("g")
      .attr("transform", `translate(${margin.left},${margin.top})`);

    if (!records.length) {
      g.append("text")
        .attr("x", innerW / 2)
        .attr("y", innerH / 2)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b")
        .text("No records match the current filter selection.");
      return;
    }

    const maxFriction = d3.max(records, (d) => d.friction_score) || 40;
    const xScale = d3
      .scaleLinear()
      .domain([0, maxFriction * 1.15])
      .nice()
      .range([0, innerW]);

    const minY = Math.min(
      0,
      d3.min(records, (d) => d.ci_lower ?? d.hedges_g) || 0,
    );
    const maxY = d3.max(records, (d) => d.ci_upper ?? d.hedges_g) || 1.2;
    const yScale = d3
      .scaleLinear()
      .domain([minY, maxY * 1.15])
      .nice()
      .range([innerH, 0]);

    // Gridlines
    g.append("g")
      .attr("class", "grid")
      .call(
        d3
          .axisLeft(yScale)
          .ticks(6)
          .tickSize(-innerW)
          .tickFormat(() => ""),
      )
      .selectAll("line")
      .attr("stroke", "#f1f5f9");

    g.append("g")
      .attr("class", "grid")
      .attr("transform", `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(xScale)
          .ticks(6)
          .tickSize(-innerH)
          .tickFormat(() => ""),
      )
      .selectAll("line")
      .attr("stroke", "#f1f5f9");

    g.selectAll(".grid .domain").remove();

    // Quadrant dividers
    const midFriction =
      d3.median(summaries, (d) => d.weightedFriction) || maxFriction * 0.35;
    const benchmarkG = 0.5;

    g.append("line")
      .attr("x1", xScale(midFriction))
      .attr("x2", xScale(midFriction))
      .attr("y1", 0)
      .attr("y2", innerH)
      .attr("stroke", "#cbd5e1")
      .attr("stroke-dasharray", "4 4");

    if (benchmarkG >= yScale.domain()[0] && benchmarkG <= yScale.domain()[1]) {
      g.append("line")
        .attr("x1", 0)
        .attr("x2", innerW)
        .attr("y1", yScale(benchmarkG))
        .attr("y2", yScale(benchmarkG))
        .attr("stroke", "#cbd5e1")
        .attr("stroke-dasharray", "4 4");
    }

    // Axes
    g.append("g")
      .attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(xScale).ticks(6))
      .selectAll("text")
      .attr("fill", "#334155");

    g.append("g")
      .call(d3.axisLeft(yScale).ticks(6))
      .selectAll("text")
      .attr("fill", "#334155");

    // Axis Labels
    g.append("text")
      .attr("x", innerW / 2)
      .attr("y", innerH + 42)
      .attr("text-anchor", "middle")
      .attr("fill", "#1e293b")
      .attr("font-size", "12.5px")
      .attr("font-weight", "600")
      .text("Implementation Friction Score");

    g.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -innerH / 2)
      .attr("y", -44)
      .attr("text-anchor", "middle")
      .attr("fill", "#1e293b")
      .attr("font-size", "12.5px")
      .attr("font-weight", "600")
      .text("Standardized Efficacy (Hedges' g)");

    if (aggregation === "grouped") {
      // MACRO VIEW: 1 N-weighted bubble per treatment modality
      const rScale = d3
        .scaleSqrt()
        .domain([0, d3.max(summaries, (d) => d.totalN) || 10000])
        .range([9, 30]);

      if (showSpreadWhiskers) {
        g.selectAll<SVGLineElement, ModalitySummary>(".spread-line")
          .data(summaries, (d) => d.treatment)
          .join("line")
          .attr("class", "spread-line")
          .attr("x1", (d) => xScale(d.weightedFriction))
          .attr("x2", (d) => xScale(d.weightedFriction))
          .attr("y1", (d) => yScale(d.minG))
          .attr("y2", (d) => yScale(d.maxG))
          .attr("stroke", (d) => colorMap[d.treatment] || "#4e79a7")
          .attr("stroke-width", 2)
          .attr("stroke-dasharray", "2 2")
          .attr("opacity", (d) =>
            !activeTreatment || activeTreatment === d.treatment ? 0.65 : 0.15,
          );
      }

      const sortedSummaries = [...summaries].sort(
        (a, b) => b.totalN - a.totalN,
      );

      g.selectAll<SVGCircleElement, ModalitySummary>(".modality-bubble")
        .data(sortedSummaries, (d) => d.treatment)
        .join("circle")
        .attr("class", "modality-bubble")
        .attr("cx", (d) => xScale(d.weightedFriction))
        .attr("cy", (d) => yScale(d.weightedG))
        .attr("r", (d) => rScale(d.totalN))
        .attr("fill", (d) => colorMap[d.treatment] || "#4e79a7")
        .attr("fill-opacity", (d) =>
          !activeTreatment || activeTreatment === d.treatment ? 0.88 : 0.25,
        )
        .attr("stroke", (d) =>
          selectedTreatment === d.treatment || activeTreatment === d.treatment
            ? "#0f172a"
            : "#ffffff",
        )
        .attr("stroke-width", (d) =>
          selectedTreatment === d.treatment || activeTreatment === d.treatment
            ? 2.5
            : 1.5,
        )
        .style("cursor", "pointer")
        .on("mouseenter", (event: MouseEvent, d: ModalitySummary) => {
          onHoverTreatment(d.treatment);
          setTooltip({ x: event.clientX, y: event.clientY, summary: d });
        })
        .on("mousemove", (event: MouseEvent, d: ModalitySummary) => {
          setTooltip({ x: event.clientX, y: event.clientY, summary: d });
        })
        .on("mouseleave", () => {
          onHoverTreatment(null);
          setTooltip(null);
        })
        .on("click", (_: MouseEvent, d: ModalitySummary) => {
          onSelectTreatment(d.treatment);
        });

      // Clean non-overlapping modality labels
      g.selectAll<SVGTextElement, ModalitySummary>(".modality-label")
        .data(sortedSummaries, (d) => d.treatment)
        .join("text")
        .attr("class", "modality-label")
        .attr("x", (d) => xScale(d.weightedFriction))
        .attr("y", (d) => yScale(d.weightedG) - rScale(d.totalN) - 6)
        .attr("text-anchor", "middle")
        .attr("font-size", "11.5px")
        .attr("font-weight", "700")
        .attr("fill", "#0f172a")
        .attr("opacity", (d) =>
          !activeTreatment || activeTreatment === d.treatment ? 1 : 0.25,
        )
        .style("pointer-events", "none")
        .text((d) =>
          d.studyCount > 1 ? `${d.treatment} (k=${d.studyCount})` : d.treatment,
        );
    } else {
      // MICRO VIEW: Every individual CSV row colored by treatment modality
      const rScale = d3
        .scaleSqrt()
        .domain([0, d3.max(records, (d) => d.sample_size_n) || 5000])
        .range([5, 22]);

      if (showSpreadWhiskers) {
        const ciData = records.filter(
          (d) => d.ci_lower != null && d.ci_upper != null,
        );
        g.selectAll<SVGLineElement, TreatmentRecord>(".ci-line")
          .data(ciData, (d) => d._id)
          .join("line")
          .attr("class", "ci-line")
          .attr("x1", (d) => xScale(d.friction_score))
          .attr("x2", (d) => xScale(d.friction_score))
          .attr("y1", (d) => yScale(d.ci_lower ?? d.hedges_g))
          .attr("y2", (d) => yScale(d.ci_upper ?? d.hedges_g))
          .attr("stroke", (d) => colorMap[d.treatment] || "#4e79a7")
          .attr("stroke-width", 1.5)
          .attr("opacity", (d) =>
            !activeTreatment || activeTreatment === d.treatment ? 0.5 : 0.12,
          );
      }

      const sortedRecords = [...records].sort(
        (a, b) => b.sample_size_n - a.sample_size_n,
      );

      g.selectAll<SVGCircleElement, TreatmentRecord>(".bubble")
        .data(sortedRecords, (d) => d._id)
        .join("circle")
        .attr("class", "bubble")
        .attr("cx", (d) => xScale(d.friction_score))
        .attr("cy", (d) => yScale(d.hedges_g))
        .attr("r", (d) => rScale(d.sample_size_n))
        .attr("fill", (d) => colorMap[d.treatment] || "#4e79a7")
        .attr("fill-opacity", (d) => {
          if (activeRecordId) return activeRecordId === d._id ? 0.95 : 0.2;
          if (activeTreatment)
            return activeTreatment === d.treatment ? 0.85 : 0.2;
          return 0.8;
        })
        .attr("stroke", (d) =>
          activeRecordId === d._id ? "#0f172a" : "#ffffff",
        )
        .attr("stroke-width", (d) => (activeRecordId === d._id ? 2.5 : 1.2))
        .style("cursor", "pointer")
        .on("mouseenter", (event: MouseEvent, d: TreatmentRecord) => {
          onHoverRecord(d._id);
          setTooltip({ x: event.clientX, y: event.clientY, record: d });
        })
        .on("mousemove", (event: MouseEvent, d: TreatmentRecord) => {
          setTooltip({ x: event.clientX, y: event.clientY, record: d });
        })
        .on("mouseleave", () => {
          onHoverRecord(null);
          setTooltip(null);
        })
        .on("click", (_: MouseEvent, d: TreatmentRecord) => {
          onSelectRecord(d._id);
        });

      // Only label one representative per modality (or hovered row) to prevent text overlap
      const labeledIds = new Set<string>();
      summaries.forEach((s) => {
        const largest = [...s.studies].sort(
          (a, b) => b.sample_size_n - a.sample_size_n,
        )[0];
        if (largest) labeledIds.add(largest._id);
      });
      if (activeRecordId) labeledIds.add(activeRecordId);

      g.selectAll<SVGTextElement, TreatmentRecord>(".bubble-label")
        .data(
          sortedRecords.filter((d) => labeledIds.has(d._id)),
          (d) => d._id,
        )
        .join("text")
        .attr("class", "bubble-label")
        .attr("x", (d) => xScale(d.friction_score))
        .attr("y", (d) => yScale(d.hedges_g) - rScale(d.sample_size_n) - 5)
        .attr("text-anchor", "middle")
        .attr("font-size", "10.5px")
        .attr("font-weight", "600")
        .attr("fill", "#1e293b")
        .style("pointer-events", "none")
        .text((d) => d.treatment);
    }
  }, [
    summaries,
    records,
    aggregation,
    colorMap,
    showSpreadWhiskers,
    activeTreatment,
    activeRecordId,
    selectedTreatment,
    onHoverTreatment,
    onSelectTreatment,
    onHoverRecord,
    onSelectRecord,
  ]);

  return (
    <div className="chart-wrapper">
      {legendItems.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px 12px",
            marginBottom: "8px",
            padding: "6px 10px",
            backgroundColor: "#f8fafc",
            borderRadius: "6px",
            border: "1px solid #e2e8f0",
            fontSize: "11px",
            color: "#334155",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px 12px",
            }}
          >
            <span style={{ fontWeight: 600, color: "#475569" }}>
              Modality Color:
            </span>
            {legendItems.map((item) => {
              const isSelected = selectedTreatment === item.treatment;
              const isDimmed =
                activeTreatment !== null && activeTreatment !== item.treatment;
              return (
                <button
                  key={item.treatment}
                  type="button"
                  onMouseEnter={() => onHoverTreatment(item.treatment)}
                  onMouseLeave={() => onHoverTreatment(null)}
                  onClick={() => onSelectTreatment(item.treatment)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "2px 6px",
                    borderRadius: "4px",
                    border: isSelected
                      ? "1px solid #0f172a"
                      : "1px solid transparent",
                    backgroundColor: isSelected ? "#e2e8f0" : "transparent",
                    fontWeight: isSelected ? 600 : 400,
                    fontSize: "11px",
                    color: "#334155",
                    cursor: "pointer",
                    opacity: isDimmed ? 0.35 : 1,
                    transition: "opacity 0.15s ease",
                  }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      backgroundColor: colorMap[item.treatment] || "#4e79a7",
                      display: "inline-block",
                    }}
                  />
                  <span>{item.treatment}</span>
                </button>
              );
            })}
          </div>
          <span style={{ fontSize: "10.5px", color: "#64748b" }}>
            Bubble area = Sample size (N)
            {showSpreadWhiskers
              ? aggregation === "grouped"
                ? " · Whiskers = Min–Max g"
                : " · Whiskers = 95% CI"
              : ""}
          </span>
        </div>
      )}

      <svg ref={svgRef} className="responsive-svg" />

      {tooltip?.summary && (
        <div
          className="floating-tooltip"
          style={{ left: tooltip.x + 14, top: tooltip.y - 12 }}
        >
          <div className="tt-title">{tooltip.summary.treatment}</div>
          <div className="tt-sub">
            Aggregated across {tooltip.summary.studyCount}{" "}
            {tooltip.summary.studyCount === 1 ? "study" : "studies"} (N ={" "}
            {tooltip.summary.totalN.toLocaleString()})
          </div>
          <div className="tt-row">
            <span>N-Weighted Hedges&apos; g:</span>
            <strong>{tooltip.summary.weightedG.toFixed(2)}</strong>
          </div>
          <div className="tt-row">
            <span>Study Range (g / CI):</span>
            <span>
              {tooltip.summary.minG.toFixed(2)} –{" "}
              {tooltip.summary.maxG.toFixed(2)}
            </span>
          </div>
          <div className="tt-row">
            <span>N-Weighted Friction:</span>
            <strong>{tooltip.summary.weightedFriction.toFixed(1)}</strong>
          </div>
          <div className="tt-row">
            <span>Avg Clinician / Patient:</span>
            <span>
              {tooltip.summary.weightedClinicianHours.toFixed(1)}h /{" "}
              {tooltip.summary.weightedPatientHours.toFixed(1)}h
            </span>
          </div>
        </div>
      )}
      {tooltip?.record && (
        <div
          className="floating-tooltip"
          style={{ left: tooltip.x + 14, top: tooltip.y - 12 }}
        >
          <div className="tt-title">{tooltip.record.treatment}</div>
          <div className="tt-sub">
            {tooltip.record.illness} &bull; vs. {tooltip.record.comparator}
          </div>
          <div className="tt-row">
            <span>Hedges&apos; g:</span>
            <strong>{tooltip.record.hedges_g.toFixed(2)}</strong>
          </div>
          <div className="tt-row">
            <span>Friction Score:</span>
            <strong>{tooltip.record.friction_score.toFixed(1)}</strong>
          </div>
          <div className="tt-row">
            <span>Clinician / Patient:</span>
            <span>
              {tooltip.record.clinician_hours}h / {tooltip.record.patient_hours}
              h
            </span>
          </div>
          <div className="tt-row">
            <span>Sample Size (N):</span>
            <span>{tooltip.record.sample_size_n?.toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
}
