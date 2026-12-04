import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import { TreatmentRecord } from "../types";

interface SecondaryBarChartProps {
  data: TreatmentRecord[];
  colorMap: Record<string, string>;
  mode: "hours" | "forest";
  activeTreatment: string | null;
  activeRecordId: string | null;
  selectedRecordId: string | null;
  onHoverRecord: (id: string | null) => void;
  onSelectRecord: (id: string) => void;
}

interface HoursBarItem {
  id: string;
  label: string;
  clinician_hours: number;
  patient_hours: number;
  color: string;
  treatments: Set<string>;
  records: TreatmentRecord[];
  uniqueStudyCount: number;
  representative: TreatmentRecord;
}

interface TooltipState {
  x: number;
  y: number;
  record: TreatmentRecord;
  groupedStudyCount?: number;
  groupedRowCount?: number;
  groupedLabel?: string;
}

const isMbct = (treatment: string) => {
  const lower = treatment.toLowerCase();
  return lower.includes("mbct") || lower.includes("mcbt");
};

const isMindfulnessOnly = (treatment: string) => {
  const lower = treatment.toLowerCase();
  return lower.includes("mindfulness") && !isMbct(treatment);
};

const countUniqueStudies = (records: TreatmentRecord[]) =>
  new Set(records.map((r) => (r.source_citation || r._id).trim().toLowerCase()))
    .size;

const wrapText = (
  selection: d3.Selection<d3.BaseType, unknown, SVGGElement, unknown>,
  maxChars = 28,
) => {
  selection.each(function () {
    const text = d3.select(this);
    if (text.text().length <= maxChars) return;

    const lines: string[] = [];
    let current = "";
    for (const w of text.text().split(" ")) {
      if ((current + " " + w).trim().length > maxChars && current) {
        lines.push(current);
        current = w;
      } else {
        current = (current + " " + w).trim();
      }
    }
    if (current) lines.push(current);

    text.text(null);
    lines.forEach((line, i) => {
      text
        .append("tspan")
        .attr("x", -9)
        .attr("dy", i === 0 ? `${0.32 - (lines.length - 1) * 0.55}em` : "1.1em")
        .text(line);
    });
  });
};

export default function SecondaryBarChart({
  data,
  colorMap,
  mode,
  activeTreatment,
  activeRecordId,
  selectedRecordId,
  onHoverRecord,
  onSelectRecord,
}: SecondaryBarChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const visibleTreatments = Array.from(
    new Set(data.map((d) => d.treatment)),
  ).sort((a, b) => a.localeCompare(b));

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    if (!data.length) {
      const gEmpty = svg
        .attr("viewBox", "0 0 620 470")
        .append("g")
        .attr("transform", "translate(215,36)");
      gEmpty
        .append("text")
        .attr("x", 180)
        .attr("y", 190)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b")
        .text("No records to display.");
      return;
    }

    const shortAuthor = (citation: string) => {
      if (!citation) return "";
      const match = citation.match(/^([^,(]+).*?(\d{4})/);
      if (match) return `${match[1].trim()} '${match[2].slice(-2)}`;
      return citation.slice(0, 14);
    };

    if (mode === "hours") {
      // Group Mindfulness rows into 1 bar and MBCT/MCBT rows into 1 separate bar
      const mindfulnessRecords = data.filter((d) =>
        isMindfulnessOnly(d.treatment),
      );
      const mbctRecords = data.filter((d) => isMbct(d.treatment));
      const otherRecords = data.filter(
        (d) => !isMindfulnessOnly(d.treatment) && !isMbct(d.treatment),
      );

      const items: HoursBarItem[] = [];

      if (mindfulnessRecords.length > 0) {
        const rep = mindfulnessRecords[0];
        const uniqueNames = Array.from(
          new Set(mindfulnessRecords.map((r) => r.treatment)),
        );
        const k = countUniqueStudies(mindfulnessRecords);
        const baseName = uniqueNames.join(" / ");
        items.push({
          id: "grouped-mindfulness",
          label: k > 1 ? `${baseName} (k=${k})` : baseName,
          clinician_hours: rep.clinician_hours,
          patient_hours: rep.patient_hours,
          color: colorMap[rep.treatment] || "#76b7b2",
          treatments: new Set(uniqueNames),
          records: mindfulnessRecords,
          uniqueStudyCount: k,
          representative: rep,
        });
      }

      if (mbctRecords.length > 0) {
        const rep = mbctRecords[0];
        const uniqueNames = Array.from(
          new Set(mbctRecords.map((r) => r.treatment)),
        );
        const k = countUniqueStudies(mbctRecords);
        const baseName = uniqueNames.join(" / ");
        items.push({
          id: "grouped-mbct",
          label: k > 1 ? `${baseName} (k=${k})` : baseName,
          clinician_hours: rep.clinician_hours,
          patient_hours: rep.patient_hours,
          color: colorMap[rep.treatment] || "#59a14f",
          treatments: new Set(uniqueNames),
          records: mbctRecords,
          uniqueStudyCount: k,
          representative: rep,
        });
      }

      otherRecords.forEach((row) => {
        const comp = row.comparator_key || row.comparator || row.illness;
        const author = shortAuthor(row.source_citation);
        items.push({
          id: row._id,
          label: `${row.treatment} · ${comp}${author ? ` (${author})` : ""}`,
          clinician_hours: row.clinician_hours,
          patient_hours: row.patient_hours,
          color: colorMap[row.treatment] || "#4e79a7",
          treatments: new Set([row.treatment]),
          records: [row],
          uniqueStudyCount: 1,
          representative: row,
        });
      });

      items.sort(
        (a, b) =>
          b.clinician_hours +
          b.patient_hours -
          (a.clinician_hours + a.patient_hours),
      );

      const width = 620;
      const height = Math.max(470, items.length * 40 + 80);
      const margin = { top: 16, right: 48, bottom: 54, left: 215 };
      const innerW = width - margin.left - margin.right;
      const innerH = height - margin.top - margin.bottom;

      const g = svg
        .attr("viewBox", `0 0 ${width} ${height}`)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

      const yScale = d3
        .scaleBand<string>()
        .domain(items.map((d) => d.id))
        .range([0, innerH])
        .padding(0.28);

      const maxTotalHours =
        d3.max(items, (d) => d.clinician_hours + d.patient_hours) || 20;
      const xScale = d3
        .scaleLinear()
        .domain([0, maxTotalHours * 1.15])
        .nice()
        .range([0, innerW]);

      g.append("g")
        .attr("transform", `translate(0,${innerH})`)
        .call(d3.axisBottom(xScale).ticks(6))
        .selectAll("text")
        .attr("fill", "#334155");

      g.append("g")
        .call(
          d3
            .axisLeft(yScale)
            .tickFormat(
              (id) => items.find((item) => item.id === id)?.label || "",
            ),
        )
        .selectAll("text")
        .attr("fill", "#1e293b")
        .attr("font-size", "10.5px")
        .call(wrapText);

      g.append("text")
        .attr("x", innerW / 2)
        .attr("y", innerH + 42)
        .attr("text-anchor", "middle")
        .attr("fill", "#1e293b")
        .attr("font-size", "12.5px")
        .attr("font-weight", "600")
        .text("Total Implementation Time (Hours)");

      const getBarOpacity = (item: HoursBarItem) => {
        if (activeRecordId) {
          return item.records.some((r) => r._id === activeRecordId) ? 1 : 0.22;
        }
        if (activeTreatment) {
          return item.treatments.has(activeTreatment) ? 1 : 0.2;
        }
        return 1;
      };

      const rows = g
        .selectAll<SVGGElement, HoursBarItem>(".bar-row")
        .data(items, (d) => d.id)
        .join("g")
        .attr("class", "bar-row")
        .style("cursor", "pointer")
        .attr("opacity", getBarOpacity)
        .on("mouseenter", (event: MouseEvent, item: HoursBarItem) => {
          onHoverRecord(item.representative._id);
          setTooltip({
            x: event.clientX,
            y: event.clientY,
            record: item.representative,
            groupedStudyCount: item.uniqueStudyCount,
            groupedRowCount: item.records.length,
            groupedLabel: item.label,
          });
        })
        .on("mousemove", (event: MouseEvent, item: HoursBarItem) => {
          setTooltip({
            x: event.clientX,
            y: event.clientY,
            record: item.representative,
            groupedStudyCount: item.uniqueStudyCount,
            groupedRowCount: item.records.length,
            groupedLabel: item.label,
          });
        })
        .on("mouseleave", () => {
          onHoverRecord(null);
          setTooltip(null);
        })
        .on("click", (_: MouseEvent, item: HoursBarItem) =>
          onSelectRecord(item.representative._id),
        );

      rows
        .append("rect")
        .attr("x", 0)
        .attr("y", (d) => yScale(d.id) ?? 0)
        .attr("width", (d) => xScale(d.clinician_hours))
        .attr("height", yScale.bandwidth())
        .attr("fill", "#1e293b");

      rows
        .append("rect")
        .attr("x", (d) => xScale(d.clinician_hours))
        .attr("y", (d) => yScale(d.id) ?? 0)
        .attr("width", (d) => xScale(d.patient_hours))
        .attr("height", yScale.bandwidth())
        .attr("fill", (d) => d.color);

      rows
        .append("text")
        .attr("x", (d) => xScale(d.clinician_hours + d.patient_hours) + 6)
        .attr("y", (d) => (yScale(d.id) ?? 0) + yScale.bandwidth() / 2 + 4)
        .attr("font-size", "10.5px")
        .attr("font-weight", "600")
        .attr("fill", "#334155")
        .text((d) => `${(d.clinician_hours + d.patient_hours).toFixed(1)}h`);
    } else {
      // FOREST PLOT MODE (keeps all individual studies ungrouped)
      const sorted = [...data].sort((a, b) => {
        if (a.treatment !== b.treatment) {
          return a.treatment.localeCompare(b.treatment);
        }
        return b.hedges_g - a.hedges_g;
      });

      const width = 620;
      const height = Math.max(470, sorted.length * 36 + 80);
      const margin = { top: 16, right: 48, bottom: 54, left: 215 };
      const innerW = width - margin.left - margin.right;
      const innerH = height - margin.top - margin.bottom;

      const g = svg
        .attr("viewBox", `0 0 ${width} ${height}`)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

      const yScale = d3
        .scaleBand<string>()
        .domain(sorted.map((d) => d._id))
        .range([0, innerH])
        .padding(0.26);

      const formatYLabel = (id: string): string => {
        const row = sorted.find((d) => d._id === id);
        if (!row) return "";
        const comp = row.comparator_key || row.comparator || row.illness;
        const author = shortAuthor(row.source_citation);
        return `${row.treatment} · ${comp}${author ? ` (${author})` : ""}`;
      };

      const getRowOpacity = (d: TreatmentRecord) => {
        if (activeRecordId) {
          return activeRecordId === d._id ? 1 : 0.22;
        }
        if (activeTreatment) {
          return activeTreatment === d.treatment ? 1 : 0.2;
        }
        return 1;
      };

      const minX = Math.min(
        0,
        d3.min(sorted, (d) => d.ci_lower ?? d.hedges_g) || 0,
      );
      const maxX = d3.max(sorted, (d) => d.ci_upper ?? d.hedges_g) || 1.2;
      const xScale = d3
        .scaleLinear()
        .domain([minX - 0.05, maxX * 1.15])
        .nice()
        .range([0, innerW]);

      g.append("line")
        .attr("x1", xScale(0))
        .attr("x2", xScale(0))
        .attr("y1", 0)
        .attr("y2", innerH)
        .attr("stroke", "#94a3b8")
        .attr("stroke-dasharray", "3 3");

      g.append("g")
        .attr("transform", `translate(0,${innerH})`)
        .call(d3.axisBottom(xScale).ticks(6))
        .selectAll("text")
        .attr("fill", "#334155");

      g.append("g")
        .call(d3.axisLeft(yScale).tickFormat(formatYLabel))
        .selectAll("text")
        .attr("fill", "#1e293b")
        .attr("font-size", "10.5px")
        .call(wrapText);

      g.append("text")
        .attr("x", innerW / 2)
        .attr("y", innerH + 42)
        .attr("text-anchor", "middle")
        .attr("fill", "#1e293b")
        .attr("font-size", "12.5px")
        .attr("font-weight", "600")
        .text("Standardized Effect Size (Hedges' g) with 95% CI");

      const rows = g
        .selectAll<SVGGElement, TreatmentRecord>(".forest-row")
        .data(sorted, (d) => d._id)
        .join("g")
        .attr("class", "forest-row")
        .style("cursor", "pointer")
        .attr("opacity", getRowOpacity)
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
        .on("click", (_: MouseEvent, d: TreatmentRecord) =>
          onSelectRecord(d._id),
        );

      rows
        .filter((d) => d.ci_lower != null && d.ci_upper != null)
        .append("line")
        .attr("x1", (d) => xScale(d.ci_lower ?? d.hedges_g))
        .attr("x2", (d) => xScale(d.ci_upper ?? d.hedges_g))
        .attr("y1", (d) => (yScale(d._id) ?? 0) + yScale.bandwidth() / 2)
        .attr("y2", (d) => (yScale(d._id) ?? 0) + yScale.bandwidth() / 2)
        .attr("stroke", (d) => colorMap[d.treatment] || "#4e79a7")
        .attr("stroke-width", 3);

      rows
        .append("circle")
        .attr("cx", (d) => xScale(d.hedges_g))
        .attr("cy", (d) => (yScale(d._id) ?? 0) + yScale.bandwidth() / 2)
        .attr("r", 5.5)
        .attr("fill", (d) => colorMap[d.treatment] || "#4e79a7")
        .attr("stroke", "#0f172a")
        .attr("stroke-width", (d) =>
          selectedRecordId === d._id || activeRecordId === d._id ? 2 : 1,
        );

      rows
        .append("text")
        .attr("x", (d) => xScale(d.ci_upper ?? d.hedges_g) + 8)
        .attr("y", (d) => (yScale(d._id) ?? 0) + yScale.bandwidth() / 2 + 4)
        .attr("font-size", "10.5px")
        .attr("font-weight", "600")
        .attr("fill", "#334155")
        .text((d) => d.hedges_g.toFixed(2));
    }
  }, [
    data,
    colorMap,
    mode,
    activeTreatment,
    activeRecordId,
    selectedRecordId,
    onHoverRecord,
    onSelectRecord,
  ]);

  return (
    <div className="chart-wrapper">
      {visibleTreatments.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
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
          {mode === "hours" && (
            <>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 2,
                    backgroundColor: "#1e293b",
                    display: "inline-block",
                  }}
                />
                Clinician Hours
              </span>
              <span style={{ color: "#94a3b8", fontSize: "10.5px" }}>
                | Patient Hours by Modality:
              </span>
            </>
          )}
          {mode === "forest" && (
            <span style={{ fontWeight: 600, color: "#475569" }}>
              Modality Color:
            </span>
          )}
          {visibleTreatments.map((treatment) => {
            const dimmed =
              activeTreatment !== null && activeTreatment !== treatment;
            return (
              <span
                key={treatment}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  opacity: dimmed ? 0.35 : 1,
                  transition: "opacity 0.15s ease",
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: mode === "hours" ? 2 : "50%",
                    backgroundColor: colorMap[treatment] || "#4e79a7",
                    display: "inline-block",
                  }}
                />
                <span>{treatment}</span>
              </span>
            );
          })}
        </div>
      )}

      <svg ref={svgRef} className="responsive-svg" />

      {tooltip && (
        <div
          className="floating-tooltip"
          style={{ left: tooltip.x + 14, top: tooltip.y - 12 }}
        >
          <div className="tt-title">
            {tooltip.groupedLabel || tooltip.record.treatment}
          </div>
          <div className="tt-sub">
            {tooltip.groupedRowCount && tooltip.groupedRowCount > 1
              ? `Identical protocol hours across ${tooltip.groupedStudyCount} ${
                  tooltip.groupedStudyCount === 1 ? "study" : "studies"
                } (${tooltip.groupedRowCount} comparisons)`
              : `${tooltip.record.illness} · vs. ${tooltip.record.comparator}`}
          </div>
          <div className="tt-row">
            <span>Clinician Hours:</span>
            <strong>{tooltip.record.clinician_hours}h</strong>
          </div>
          <div className="tt-row">
            <span>Patient Hours:</span>
            <strong>{tooltip.record.patient_hours}h</strong>
          </div>
          {(!tooltip.groupedRowCount || tooltip.groupedRowCount === 1) && (
            <>
              <div className="tt-row">
                <span>Hedges&apos; g:</span>
                <strong>{tooltip.record.hedges_g.toFixed(2)}</strong>
              </div>
              <div className="tt-row">
                <span>Source:</span>
                <span>{tooltip.record.source_citation}</span>
              </div>
            </>
          )}
          {tooltip.record.hours_notes && (
            <div className="tt-note">{tooltip.record.hours_notes}</div>
          )}
        </div>
      )}
    </div>
  );
}
