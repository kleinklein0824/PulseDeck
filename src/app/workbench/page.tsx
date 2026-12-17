'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck, Sparkles } from 'lucide-react';
import { AnomalyRadarPanel } from '@/components/workbench/AnomalyRadarPanel';
import { GrowthSimulatorCard } from '@/components/workbench/GrowthSimulatorCard';
import { ChannelIntelligencePanel } from '@/components/workbench/ChannelIntelligencePanel';
import {
  ProjectSmartSelect,
  type ProjectSelectOption,
} from '@/components/shared/ProjectSmartSelect';
import type { AnomalyDetectionResult, ChannelIntelligenceResult } from '@/lib/workbench-engine';

interface WorkbenchPayload {
  projects: ProjectSelectOption[];
  summary: {
    totalCumulative: number;
    totalStars: number;
    dailyBaseline: number;
    baselineSlope: number;
    nextMilestoneTarget: number;
    historicalReleaseLiftPct: number;
  };
  anomalies: AnomalyDetectionResult;
  channelIntelligence: ChannelIntelligenceResult;
}

export default function WorkbenchPage() {
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [days, setDays] = useState(90);

  const workbenchQuery = useQuery<WorkbenchPayload>({
    queryKey: ['workbench', selectedProjectId, days],
    queryFn: async () => {
      const sp = new URLSearchParams({ days: String(days) });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/workbench?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load workbench');
      return res.json();
    },
  });

  const data = workbenchQuery.data;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-text" />
            <span>智能研判与增长沙盘工作台</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            统计异动自动归因、What-If 目标达成模拟推演与国内外渠道效率情报。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <ProjectSmartSelect
            projects={data?.projects ?? []}
            value={selectedProjectId}
            onChange={setSelectedProjectId}
            ariaLabel="筛选研判项目"
            allOptionLabel="全部项目聚合视角"
          />

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {[60, 90, 180].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  days === d
                    ? 'bg-[var(--surface)] text-[var(--fg)] font-medium border border-[var(--border)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {d}天
              </button>
            ))}
          </div>

          <Link
            href="/methodology"
            className="h-8 px-2.5 rounded-md border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5"
          >
            <BookOpenCheck className="h-3.5 w-3.5 text-brand-text" />
            <span>数据原理</span>
          </Link>
        </div>
      </div>

      {workbenchQuery.isLoading || !data ? (
        <div className="py-16 text-center text-xs text-[var(--fg-muted)]">
          正在分析异动曲线与构建增长沙盘...
        </div>
      ) : (
        <>
          <AnomalyRadarPanel
            selectedProjectId={selectedProjectId}
            data={data.anomalies}
          />
          <GrowthSimulatorCard
            key={`${selectedProjectId || 'all'}::${data.summary.totalCumulative}`}
            summary={data.summary}
          />
          <ChannelIntelligencePanel data={data.channelIntelligence} />
        </>
      )}
    </div>
  );
}
