import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Database,
  FileText,
  Globe,
  Layers,
  Cpu,
  Table2,
  AlertTriangle,
  UploadCloud,
  MessageSquare,
  PlusCircle,
  CheckCircle2,
  Clock,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import {
  getAnalyticsOverview,
  listIngestionJobs,
  listSources,
  listConversations,
} from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';

const CHART_COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#6366f1', '#ec4899', '#8b5cf6'];

export function DashboardPage() {
  const navigate = useNavigate();
  const { activeKbId } = useAppStore();

  const { data: overview, isLoading: loadingOverview } = useQuery({
    queryKey: ['analytics_overview'],
    queryFn: getAnalyticsOverview,
    refetchInterval: 15000,
  });

  const { data: jobs = [] } = useQuery({
    queryKey: ['ingestion_jobs', null],
    queryFn: () => listIngestionJobs(null),
  });

  const { data: sources = [] } = useQuery({
    queryKey: ['sources', activeKbId],
    queryFn: () => listSources(activeKbId),
  });

  const { data: conversations = [] } = useQuery({
    queryKey: ['conversations', activeKbId],
    queryFn: () => listConversations(activeKbId),
  });

  // Content distribution by source_type / mime_type
  const formatData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of sources) {
      const ext = s.name.includes('.') ? s.name.split('.').pop()?.toLowerCase() ?? s.source_type : s.source_type;
      const label = s.source_type === 'url' ? 'webpage' : ext;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [sources]);

  // Ingestion success vs failure
  const jobOutcomeData = useMemo(() => {
    const succeeded = jobs.reduce((acc, j) => acc + (j.processed_files ?? 0), 0);
    const failed = jobs.reduce((acc, j) => acc + (j.failed_files ?? 0), 0);
    return [
      { name: 'Indexed', count: succeeded },
      { name: 'Failed', count: failed },
    ];
  }, [jobs]);

  // Files ingested over time (grouped by day)
  const timelineData = useMemo(() => {
    const byDay = new Map<string, { date: string; files: number; chunks: number }>();
    for (const j of [...jobs].reverse()) {
      const day = new Date(j.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const prev = byDay.get(day) ?? { date: day, files: 0, chunks: 0 };
      prev.files += j.processed_files ?? 0;
      prev.chunks += j.chunks_created ?? 0;
      byDay.set(day, prev);
    }
    return [...byDay.values()].slice(-14);
  }, [jobs]);

  const runningJobs = jobs.filter((j) => j.status === 'processing' || j.status === 'queued');

  const kpis = [
    { label: 'Knowledge Bases', value: overview?.knowledge_bases ?? 0, icon: Database, color: 'text-sky-500' },
    { label: 'Indexed Sources', value: overview?.sources ?? 0, icon: FileText, color: 'text-emerald-500' },
    { label: 'Webpages', value: overview?.webpages ?? 0, icon: Globe, color: 'text-cyan-500' },
    { label: 'Total Chunks', value: overview?.chunks ?? 0, icon: Layers, color: 'text-indigo-500' },
    { label: 'Vector Embeddings', value: overview?.embeddings ?? 0, icon: Cpu, color: 'text-violet-500' },
    { label: 'Structured Rows', value: overview?.structured_records ?? 0, icon: Table2, color: 'text-amber-500' },
    { label: 'Failed Jobs', value: overview?.failed_jobs ?? 0, icon: AlertTriangle, color: 'text-destructive' },
  ];

  return (
    <div className="space-y-6 animate-in-up">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Intelligence Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Live ingestion telemetry, vector index health, and multi-source retrieval overview.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/knowledge-bases/new')}>
            <PlusCircle className="mr-1.5 h-4 w-4" /> New KB
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/upload')}>
            <UploadCloud className="mr-1.5 h-4 w-4" /> Upload Sources
          </Button>
          <Button size="sm" onClick={() => navigate('/chat')}>
            <MessageSquare className="mr-1.5 h-4 w-4" /> Open AI Chat
          </Button>
        </div>
      </div>

      {/* System Processing Status Banner */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2.5 text-sm">
            {runningJobs.length > 0 ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span className="font-medium">
                  {runningJobs.length} ingestion job{runningJobs.length > 1 ? 's' : ''} currently running
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                <span className="font-medium">System Ready</span>
                <span className="text-muted-foreground">— Ingestion, pgvector hybrid search & Gemini RAG online</span>
              </>
            )}
          </div>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => navigate('/history')}>
            View Jobs <ArrowRight className="ml-1 h-3 w-3" />
          </Button>
        </CardContent>
      </Card>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="transition-shadow hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5 pt-3 px-3.5">
              <CardTitle className="text-[11px] font-medium text-muted-foreground">{kpi.label}</CardTitle>
              <kpi.icon className={`h-3.5 w-3.5 ${kpi.color}`} />
            </CardHeader>
            <CardContent className="px-3.5 pb-3">
              <div className="text-xl font-bold tabular-nums">
                {loadingOverview ? '—' : kpi.value.toLocaleString()}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Ingestion Activity Over Time</CardTitle>
            <CardDescription>Files processed and chunks indexed per day</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {timelineData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No ingestion runs recorded yet. Upload files or crawl a website to begin.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      borderColor: 'hsl(var(--border))',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="chunks" name="Chunks" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.2} />
                  <Area type="monotone" dataKey="files" name="Files" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Content by Format</CardTitle>
            <CardDescription>Distribution in active knowledge base</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {formatData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No sources indexed yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={formatData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {formatData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      borderColor: 'hsl(var(--border))',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Success vs Failure + Recent Activity & Questions */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Ingestion Reliability</CardTitle>
            <CardDescription>Succeeded vs failed file extractions</CardDescription>
          </CardHeader>
          <CardContent className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={jobOutcomeData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis tick={{ fontSize: 12 }} stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    borderColor: 'hsl(var(--border))',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  <Cell fill="#10b981" />
                  <Cell fill="#ef4444" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Recent Ingestion Jobs</CardTitle>
            <CardDescription>Latest file, archive, and crawl runs</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {jobs.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No jobs yet.</p>
            ) : (
              jobs.slice(0, 5).map((job) => (
                <div key={job.id} className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium capitalize">{job.job_type} ingestion</div>
                    <div className="text-muted-foreground flex items-center gap-1.5 mt-0.5">
                      <Clock className="h-3 w-3" />
                      {new Date(job.created_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge
                    variant={
                      job.status === 'completed'
                        ? 'default'
                        : job.status === 'failed'
                        ? 'destructive'
                        : 'secondary'
                    }
                  >
                    {job.status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Recent Conversations</CardTitle>
            <CardDescription>Jump back into a grounded Q&A thread</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {conversations.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No conversations yet.</p>
            ) : (
              conversations.slice(0, 5).map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => navigate(`/chat?c=${conv.id}`)}
                  className="flex w-full items-center justify-between rounded-lg border border-border p-2.5 text-left text-xs transition-colors hover:bg-muted"
                >
                  <span className="truncate font-medium pr-2">{conv.title}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
