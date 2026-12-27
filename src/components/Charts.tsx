"use client";
import {
  Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

const GRID = "#232833";
const TICK = "#8b93a7";

export function ScoreBarChart({ data, height = 260 }: { data: { name: string; score: number; isDemo?: boolean }[]; height?: number }) {
  if (!data.length) return <p className="py-8 text-center text-sm text-muted">No evaluated results yet.</p>;
  return (
    <div style={{ height }} role="img" aria-label="Average score by agent">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: TICK, fontSize: 11 }} axisLine={{ stroke: GRID }} tickLine={false} interval={0} angle={-18} textAnchor="end" height={52} />
          <YAxis domain={[0, 100]} tick={{ fill: TICK, fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ background: "#161a21", border: "1px solid #232833", borderRadius: 8, color: "#e6e9f0", fontSize: 12 }}
            formatter={(v: any, _n: any, p: any) => [`${Number(v).toFixed(1)} / 100${p?.payload?.isDemo ? " (demonstration agent)" : ""}`, "Adjusted score"]}
          />
          <Bar dataKey="score" radius={[4, 4, 0, 0]}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.isDemo ? "#8b5cf6" : "#4f7cff"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BreakdownChart({ breakdown }: { breakdown: { correctness: number; regression: number; quality: number; efficiency: number | null; reliability: number } }) {
  const data = [
    { name: "Correctness /50", value: breakdown.correctness, max: 50, fill: "#4f7cff" },
    { name: "Regression /20", value: breakdown.regression, max: 20, fill: "#22c55e" },
    { name: "Quality /15", value: breakdown.quality, max: 15, fill: "#8b5cf6" },
    { name: "Efficiency /10", value: breakdown.efficiency ?? 0, max: 10, fill: "#f59e0b" },
    { name: "Reliability /5", value: breakdown.reliability, max: 5, fill: "#38bdf8" },
  ];
  return (
    <div style={{ height: 200 }} role="img" aria-label="Score breakdown">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" domain={[0, 50]} tick={{ fill: TICK, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={118} tick={{ fill: TICK, fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ background: "#161a21", border: "1px solid #232833", borderRadius: 8, color: "#e6e9f0", fontSize: 12 }}
            formatter={(v: any, _n: any, p: any) => [`${v} of ${p?.payload?.max}`, "Points"]}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
