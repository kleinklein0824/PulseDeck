'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flame } from 'lucide-react';
import { CalendarHeatmapChart } from '@/components/insights/CalendarHeatmapChart';
import { HealthRadarChart } from '@/components/insights/HealthRadarChart';
import { WeekdayRhythmChart } from '@/components/insights/WeekdayRhythmChart';
import { GrowthAnnotationsPanel } from '@/components/insights/GrowthAnnotationsPanel';
import { DigestPanel } from '@/components/insights/DigestPanel';
import {
  ProjectSmartSelect,
  type ProjectSelectOption,
} from '@/components/shared/ProjectSmartSelect';
import type {
  AnnotationImpact,
  HealthRadarResult,
  WeekdayRhythmResult,
} from '@/lib/insights';

interface InsightsPayload {
  projects: ProjectSelectOption[];
  calendarHeatmap: {
    startDate: string;
    endDate: string;
    maxVal: number;
    data: Array<[string, number]>;
  };
  weekdayRhythm: WeekdayRhythmResult;
  healthRadar: HealthRadarResult;
  annotationImpacts: AnnotationImpact[];
}

export default function InsightsPage() {
  const queryClient = useQueryClient();
  const [selectedProjectId, setSelectedProjectId] = useState('');

  const insightsQuery = useQuery<InsightsPayload>({
    queryKey: ['insights', selectedProjectId],
    queryFn: async () => {
      const sp = new URLSearchParams({ days: '365' });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/insights?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load insights');
      return res.json();
    },
  });

  const data = insightsQuery.data;

  async function handleAnnotationsChanged() {
    await queryClient.invalidateQueries({ queryKey: ['insights'] });
    await queryClient.invalidateQueries({ queryKey: ['timeseries'] });
    await queryClient.invalidateQueries({ queryKey: ['digest'] });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Flame className="h-4 w-4 text-brand-text" />
            <span>增长实验室 · Growth Lab</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            365 天热度日历墙、六维项目健康雷达、周内最佳发版节律、自定义推广事件归因与一键 Markdown 复盘简报。
          </p>
        </div>

        <ProjectSmartSelect
          projects={data?.projects ?? []}
          value={selectedProjectId}
          onChange={setSelectedProjectId}
          ariaLabel="筛选分析项目"
          allOptionLabel="全部项目聚合视角"
        />
      </div>

      {insightsQuery.isLoading || !data ? (
        <div className="py-16 text-center text-xs text-[var(--fg-muted)]">
          正在计算 365 天增长洞察与健康雷达...
        </div>
      ) : (
        <>
          <CalendarHeatmapChart heatmap={data.calendarHeatmap} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <HealthRadarChart radar={data.healthRadar} />
            <WeekdayRhythmChart rhythm={data.weekdayRhythm} />
          </div>

          <GrowthAnnotationsPanel
            selectedProjectId={selectedProjectId}
            annotations={data.annotationImpacts}
            onChanged={handleAnnotationsChanged}
          />

          <DigestPanel selectedProjectId={selectedProjectId} />
        </>
      )}
    </div>
  );
}
