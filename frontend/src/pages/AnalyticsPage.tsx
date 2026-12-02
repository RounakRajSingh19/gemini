import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Table2, Database, Layers, Cpu } from 'lucide-react';
import { getAnalyticsOverview, listSources, listStructuredTables } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { formatBytes } from '../ingestion/file_detector';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';

const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#6366f1', '#ec4899', '#8b5cf6'];

export function AnalyticsPage() {
  const { activeKbId } = useAppStore();

  const { data: overview } = useQuery({
    queryKey: ['analytics_overview'],
    queryFn: getAnalyticsOverview,
  });

  const { data: sources = [] } = useQuery({
    queryKey: ['sources', activeKbId],
    queryFn: () => listSources(activeKbId),
  });

  const { data: tables = [] } = useQuery({
    queryKey: ['structured_tables', activeKbId],
    queryFn: () => listStructuredTables(activeKbId),
  });

  const totalBytes = useMemo(
    () => sources.reduce((sum, s) => sum + (s.size_bytes ?? 0), 0),
    [sources]
  );

  const byType = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sources) {
      map.set(s.source_type, (map.get(s.source_type) ?? 0) + 1);
    }
    return [...map.entries()].map(([name, value]) => ({ name, value }));
  }, [sources]);

  const byStatus = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sources) {
      map.set(s.status, (map.get(s.status) ?? 0) + 1);
    }
    return [...map.entries()].map(([name, count]) => ({ name, count }));
  }, [sources]);

  return (
    <div className="space-y-6 animate-in-up">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Analytics & Telemetry</h1>
        <p className="text-sm text-muted-foreground">
          Storage footprint, embedding coverage, and structured dataset inventory.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Ingested Volume (Active KB)</CardTitle>
            <Database className="h-4 w-4 text-sky-500" />
          </CardHeader>
          <CardContent className="text-2xl font-bold">{formatBytes(totalBytes)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Total Chunks</CardTitle>
            <Layers className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent className="text-2xl font-bold">{(overview?.chunks ?? 0).toLocaleString()}</CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Embedding Coverage</CardTitle>
            <Cpu className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent className="text-2xl font-bold">
            {overview?.chunks
              ? `${Math.round(((overview.embeddings ?? 0) / overview.chunks) * 100)}%`
              : '0%'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Structured Tables</CardTitle>
            <Table2 className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent className="text-2xl font-bold">{tables.length}</CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sources by Ingestion Origin</CardTitle>
            <CardDescription>Files, archive members, webpages, and text</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {byType.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No data yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={byType} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                    {byType.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Source Indexing Status</CardTitle>
            <CardDescription>Breakdown of source states in active KB</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {byStatus.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No data yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byStatus}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Structured Datasets Inventory */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registered Structured Tables</CardTitle>
          <CardDescription>CSV and Excel datasets available for safe analytical queries</CardDescription>
        </CardHeader>
        <CardContent>
          {tables.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4">No structured datasets registered in this KB.</p>
          ) : (
            <div className="space-y-2">
              {tables.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold">{t.table_name}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Columns: {t.columns.map((c) => c.name).join(', ')}
                    </div>
                  </div>
                  <Badge variant="secondary">{t.row_count} rows</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
