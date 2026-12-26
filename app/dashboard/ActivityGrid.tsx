"use client";

import { Fragment, memo } from "react";
import { activityColor } from "./activityColor";

const dateFormat = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default memo(function ActivityGrid({ end, counts }: { end: string; counts: Record<string, number> }) {
  const today = new Date(end);
  const firstDay = new Date(today);
  firstDay.setUTCDate(firstDay.getUTCDate() - 364);
  const dateKey = (value: Date) => value.toISOString().slice(0, 10);
  const gridStart = new Date(firstDay);
  gridStart.setUTCDate(gridStart.getUTCDate() - ((gridStart.getUTCDay() + 6) % 7));
  const weeks: Array<Array<{ date: string; count: number | null }>> = [];
  const monthLabels: string[] = [];
  let priorMonthKey = "";
  for (let week = 0; ; week += 1) {
    const weekStart = new Date(gridStart);
    weekStart.setUTCDate(gridStart.getUTCDate() + week * 7);
    if (weekStart > today) break;
    const days = Array.from({ length: 7 }, (_, dayIndex) => {
      const date = new Date(weekStart);
      date.setUTCDate(weekStart.getUTCDate() + dayIndex);
      const key = dateKey(date);
      const inRange = date >= firstDay && date <= today;
      return { date: key, count: inRange ? counts[key] ?? 0 : null };
    });
    weeks.push(days);
    const firstInRange = days.find((day) => day.count !== null);
    const monthKey = firstInRange?.date.slice(0, 7) ?? "";
    monthLabels.push(monthKey && monthKey !== priorMonthKey
      ? new Date(`${monthKey}-01T00:00:00Z`).toLocaleDateString("en", { month: "short", timeZone: "UTC" })
      : "");
    if (monthKey) priorMonthKey = monthKey;
  }
  return (
    <div className="min-w-[650px]">
      <div className="relative mb-2 ml-[33px] h-4 text-[10px] leading-4 text-gray-500" aria-hidden="true">
        {monthLabels.map((month, index) => month ? <span key={`month-${index}`} className="absolute top-0 whitespace-nowrap" style={{ left: `${(index / weeks.length) * 100}%` }}>{month}</span> : null)}
      </div>
      <div className="grid gap-x-[3px] gap-y-[3px] text-[10px] text-gray-500" style={{ gridTemplateColumns: `30px repeat(${weeks.length}, minmax(8px, 1fr))` }}>
      {["Mon", "", "Wed", "", "Fri", "", ""].map((label, rowIndex) => <Fragment key={`day-row-${rowIndex}`}>
        <span className="h-[10px] pr-1 leading-[10px]">{label}</span>
        {weeks.map((week, weekIndex) => {
          const day = week[rowIndex];
          const count = day.count ?? 0;
          const dateLabel = dateFormat.format(new Date(day.date));
          return <span key={`${weekIndex}-${day.date}`} aria-hidden="true" title={day.count === null ? undefined : `${dateLabel}: ${count} ${count === 1 ? "contribution" : "contributions"}`} className={`aspect-square min-w-2 rounded-[3px] ${activityColor(day.count)}`} />;
        })}
      </Fragment>)}
      </div>
    </div>
  );
});
