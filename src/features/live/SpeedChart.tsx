import { useId, useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import { speedHistoryLength } from "@/features/adapter";

// Geometry of the legacy LiveSpeedChart, in points.
const axisWidth = 44;
const rightPadding = 8;
const topPadding = 22;
const bottomPadding = 24;
const traceInset = 4;
const height = 220;

type Point = { x: number; y: number };

/** The y of a speed inside a plot `plotHeight` tall whose top is `ceiling` mph, with 4pt kept clear top and bottom. */
function speedY(speed: number, plotHeight: number, ceiling: number) {
  const ratio = Math.min(Math.max(speed / ceiling, 0), 1);
  return traceInset + (plotHeight - traceInset * 2) * (1 - ratio);
}

/**
 * A monotone cubic curve through the points (Fritsch-Carlson), so the line never draws a peak
 * between two readings that neither reading had.
 */
function tracePath(points: readonly Point[]) {
  const slopes = points.slice(1).map((point, index) => {
    const previous = points[index] ?? point;
    return (point.y - previous.y) / (point.x - previous.x);
  });
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before === undefined) return after ?? 0;
    if (after === undefined) return before;
    return before * after <= 0 ? 0 : (before + after) / 2;
  });
  slopes.forEach((slope, index) => {
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      return;
    }
    const left = (tangents[index] ?? 0) / slope;
    const right = (tangents[index + 1] ?? 0) / slope;
    const magnitude = left * left + right * right;
    if (magnitude <= 9) return;
    const scale = 3 / Math.sqrt(magnitude);
    tangents[index] = scale * left * slope;
    tangents[index + 1] = scale * right * slope;
  });
  const round = (value: number) => Number(value.toFixed(2));
  return points
    .map((point, index) => {
      const previous = points[index - 1];
      if (!previous) return `M ${round(point.x)} ${round(point.y)}`;
      const third = (point.x - previous.x) / 3;
      const c1 = previous.y + (tangents[index - 1] ?? 0) * third;
      const c2 = point.y - (tangents[index] ?? 0) * third;
      return `C ${round(previous.x + third)} ${round(c1)} ${round(point.x - third)} ${round(c2)} ${round(point.x)} ${round(point.y)}`;
    })
    .join(" ");
}

/**
 * The last 30 seconds of speed, newest on the right, with a dot on the newest reading and axis
 * labels at the ceiling, half of it and zero. The ceiling is at least 120 mph, rounded up to 20
 * over the fastest reading and the limit. With a posted `limit` it draws the legacy limit line,
 * turns the trace red above it, and turns the dot red while the newest speed is over it
 * (components/LiveSpeedChart.tsx). It fills its container's width. `speeds` are mph, oldest
 * first, and must not be empty.
 */
export function SpeedChart({
  testID,
  speeds,
  limit,
}: {
  testID: string;
  speeds: readonly number[];
  limit: number | null;
}) {
  const [width, setWidth] = useState(0);
  const clipId = `over-limit-${useId().replaceAll(":", "")}`;
  const line = useCSSVariable("--color-chart-line");
  const grid = useCSSVariable("--color-chart-grid");
  const error = useCSSVariable("--color-error");
  const lineColor = typeof line === "string" ? line : undefined;
  const gridColor = typeof grid === "string" ? grid : undefined;
  const errorColor = typeof error === "string" ? error : undefined;

  const ceiling = Math.max(120, Math.ceil(Math.max(0, limit ?? 0, ...speeds) / 20) * 20);
  const plotWidth = Math.max(1, width - axisWidth - rightPadding);
  const plotHeight = height - topPadding - bottomPadding;
  const step = (plotWidth - traceInset * 2) / (speedHistoryLength - 1);
  const endX = plotWidth - traceInset;
  const points = speeds.map((speed, index) => ({
    x: endX - step * (speeds.length - 1 - index),
    y: speedY(speed, plotHeight, ceiling),
  }));
  const newest = points.at(-1);
  const current = speeds.at(-1) ?? 0;
  const limitY = limit === null ? null : speedY(limit, plotHeight, ceiling);
  const trace = tracePath(points);
  const label = `Speed history. Current speed ${Math.round(current)} miles per hour${limit === null ? "" : `, posted limit ${Math.round(limit)} miles per hour`}.`;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      className="my-2.5 h-chart w-full overflow-hidden"
    >
      {width === 0 ? null : (
        <Svg width={width} height={height}>
          {[ceiling, ceiling / 2, 0].map((label) => {
            const y = topPadding + speedY(label, plotHeight, ceiling);
            return (
              <Line
                key={label}
                x1={axisWidth}
                x2={width - rightPadding}
                y1={y}
                y2={y}
                stroke={gridColor}
                strokeWidth={1}
              />
            );
          })}
          {limitY === null ? null : (
            <Line
              x1={axisWidth}
              x2={width - rightPadding}
              y1={topPadding + limitY}
              y2={topPadding + limitY}
              stroke={errorColor}
              strokeOpacity={0.55}
              strokeWidth={1}
            />
          )}
          <Path
            d={trace}
            transform={`translate(${axisWidth} ${topPadding})`}
            fill="none"
            stroke={lineColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {limitY === null ? null : (
            <>
              <Defs>
                <ClipPath id={clipId}>
                  <Rect x={axisWidth} y={topPadding} width={plotWidth} height={limitY} />
                </ClipPath>
              </Defs>
              <G clipPath={`url(#${clipId})`}>
                <Path
                  d={trace}
                  transform={`translate(${axisWidth} ${topPadding})`}
                  fill="none"
                  stroke={errorColor}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </G>
            </>
          )}
          {newest ? (
            <Circle
              cx={axisWidth + newest.x}
              cy={topPadding + newest.y}
              r={3.5}
              fill={limit !== null && current > limit ? errorColor : lineColor}
            />
          ) : null}
        </Svg>
      )}
      {[ceiling, ceiling / 2, 0].map((label) => (
        <Text
          key={label}
          style={{ top: topPadding + speedY(label, plotHeight, ceiling) - 7, width: axisWidth - 6 }}
          className="absolute left-0 text-right text-micro text-text-secondary"
        >
          {label}
        </Text>
      ))}
      <Text
        style={{ width: axisWidth - 6 }}
        className="absolute top-1 left-0 text-right text-micro text-text-muted"
      >
        mph
      </Text>
      <Text style={{ left: axisWidth }} className="absolute bottom-0.5 text-micro text-text-muted">
        30s
      </Text>
      <Text
        style={{ right: rightPadding }}
        className="absolute bottom-0.5 text-micro text-text-muted"
      >
        now
      </Text>
    </View>
  );
}
