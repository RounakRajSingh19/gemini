import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  History,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { cancelIngestionJob, listIngestionErrors, listIngestionJobs } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';

function JobErrorsList({ jobId }: { jobId: string }) {
  const { data: errors = [], isLoading } = useQuery({
    queryKey: ['ingestion_errors', jobId],
    queryFn: () => listIngestionErrors(jobId),
  });

  if (isLoading) return <div className="p-2 text-xs text-muted-foreground">Loading errors...</div>;
  if (!errors.length) return <div className="p-2 text-xs text-muted-foreground">No per-file errors logged.</div>;

  return (
    <div className="mt-2 space-y-1.5 rounded-lg bg-destructive/5 border border-destructive/20 p-2.5">
      {errors.map((err) => (
        <div key={err.id} className="text-xs">
          <span className="font-semibold text-destructive">{err.source_name}: </span>
          <span className="text-muted-foreground">{err.error}</span>
        </div>
      ))}
    </div>
  );
}

export function IngestionHistoryPage() {
  const queryClient = useQueryClient();
  const { activeKbId } = useAppStore();
  const [expandedJob, setExpandedJob] = useState<string | null>(null);

  const { data: jobs = [], isLoading } = useQuery({
    queryKey: ['ingestion_jobs', activeKbId],
    queryFn: () => listIngestionJobs(activeKbId),
    refetchInterval: 6000,
  });

  const cancelMutation = useMutation({
    mutationFn: cancelIngestionJob,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ingestion_jobs'] });
      toast.success('Job cancelled');
    },
  });

  const formatDuration = (start: string | null, end: string | null) => {
    if (!start) return '—';
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : Date.now();
    const sec = Math.max(0, Math.round((e - s) / 1000));
    return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`;
  };

  return (
    <div className="space-y-6 animate-in-up">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ingestion History</h1>
        <p className="text-sm text-muted-foreground">
          Monitor active and historical file, archive, and web crawl ingestion jobs.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Jobs ({jobs.length})</CardTitle>
          <CardDescription>Auto-refreshes every 6 seconds</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading jobs...</p>
          ) : jobs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <History className="mx-auto mb-2 h-8 w-8 opacity-50" />
              No ingestion jobs recorded yet.
            </div>
          ) : (
            jobs.map((job) => {
              const isExpanded = expandedJob === job.id;
              const isRunning = job.status === 'processing' || job.status === 'queued';
              return (
                <div key={job.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {isRunning ? (
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      ) : job.status === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : job.status === 'partially_completed' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-destructive" />
                      )}
                      <div>
                        <div className="font-semibold capitalize">{job.job_type.replace('_', ' ')}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{job.id}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[11px]">
                      <div>
                        <span className="text-muted-foreground">Files: </span>
                        <span className="font-medium">
                          {job.processed_files}/{job.total_files}
                        </span>
                        {job.failed_files > 0 && (
                          <span className="ml-1 text-destructive">({job.failed_files} failed)</span>
                        )}
                      </div>
                      <div>
                        <span className="text-muted-foreground">Chunks: </span>
                        <span className="font-medium">{job.chunks_created}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Embeddings: </span>
                        <span className="font-medium">{job.embeddings_generated}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Duration: </span>
                        <span className="font-medium">{formatDuration(job.started_at, job.completed_at)}</span>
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
                      {isRunning && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => cancelMutation.mutate(job.id)}
                        >
                          <Ban className="mr-1 h-3 w-3" /> Cancel
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => setExpandedJob(isExpanded ? null : job.id)}
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && <JobErrorsList jobId={job.id} />}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
