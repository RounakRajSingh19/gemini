import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Loader2, Save, PlugZap } from 'lucide-react';
import { listKnowledgeBases, updateKnowledgeBase } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../stores/useAppStore';
import { ALL_DATASETS_KEY } from '../layouts/AppLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId, activeKbId } = useAppStore();

  const { data: kbs = [] } = useQuery({
    queryKey: ['knowledge_bases', activeWorkspaceId],
    queryFn: () => listKnowledgeBases(activeWorkspaceId),
    enabled: !!activeWorkspaceId,
  });
  const activeKb = activeKbId === ALL_DATASETS_KEY ? null : kbs.find((k) => k.id === activeKbId) ?? null;

  const { data: backendHealth } = useQuery({
    queryKey: ['backend_health'],
    queryFn: async () => {
      const resp = await fetch('/api/health');
      if (!resp.ok) return { ok: false, gemini_configured: false, supabase_configured: false };
      return resp.json() as Promise<{ ok: boolean; gemini_configured: boolean; supabase_configured: boolean }>;
    },
    retry: false,
  });

  const [chunkSize, setChunkSize] = useState(600);
  const [chunkOverlap, setChunkOverlap] = useState(100);
  const [topK, setTopK] = useState(8);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ db: boolean; ai: boolean; detail: string } | null>(null);

  useEffect(() => {
    if (activeKb) {
      setChunkSize(activeKb.chunk_size);
      setChunkOverlap(activeKb.chunk_overlap);
      setTopK(activeKb.retrieval_top_k);
    }
  }, [activeKb]);

  const saveKbMutation = useMutation({
    mutationFn: () => {
      if (!activeKb) throw new Error('Select a specific collection to update its settings');
      return updateKnowledgeBase(activeKb.id, {
        chunk_size: chunkSize,
        chunk_overlap: chunkOverlap,
        retrieval_top_k: topK,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge_bases'] });
      toast.success('Preferences saved');
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    let dbOk = false;
    let aiOk = false;
    let detail = '';

    try {
      const { error } = await supabase.from('workspaces').select('id').limit(1);
      if (error) throw error;
      dbOk = true;
    } catch (err) {
      detail += `Storage: ${(err as Error).message}. `;
    }

    try {
      const resp = await fetch('/api/health');
      const data = await resp.json();
      if (resp.ok && data.ok && data.gemini_configured) aiOk = true;
      else detail += 'AI service not ready. ';
    } catch (err) {
      detail += `AI service: ${(err as Error).message}`;
    }

    setTestResult({
      db: dbOk,
      ai: aiOk,
      detail: detail || 'All services are connected and ready.',
    });
    setTesting(false);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 animate-in-up">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Check system health and customize document processing preferences.
        </p>
      </div>

      {/* System Status */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" /> System Status
          </CardTitle>
          <CardDescription>
            Document processing, indexing, and answer generation run automatically on the server.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border p-3">
              <div className="text-muted-foreground">AI Service</div>
              <div className="mt-1 font-semibold">
                {backendHealth?.gemini_configured ? (
                  <span className="text-emerald-500">Connected &amp; Ready</span>
                ) : (
                  <span className="text-amber-500">Unavailable</span>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="text-muted-foreground">Document Indexing</div>
              <div className="mt-1 font-semibold">Automatic on Upload</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={handleTestConnection} disabled={testing}>
              {testing ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Checking...
                </>
              ) : (
                <>
                  <PlugZap className="mr-1.5 h-3.5 w-3.5" /> Test Connection
                </>
              )}
            </Button>
            {testResult && (
              <div className="flex items-center gap-2">
                <Badge variant={testResult.db ? 'default' : 'destructive'}>
                  Storage: {testResult.db ? 'OK' : 'Error'}
                </Badge>
                <Badge variant={testResult.ai ? 'default' : 'destructive'}>
                  AI: {testResult.ai ? 'OK' : 'Error'}
                </Badge>
              </div>
            )}
          </div>
          {testResult && <p className="text-xs text-muted-foreground">{testResult.detail}</p>}
        </CardContent>
      </Card>

      {/* Processing Preferences */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Document Processing Preferences</CardTitle>
          <CardDescription>
            {activeKb ? `Editing "${activeKb.name}"` : 'Select a specific collection in the top bar to adjust its preferences.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Section Size</Label>
              <Input
                type="number"
                min={150}
                max={2000}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                disabled={!activeKb}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Section Overlap</Label>
              <Input
                type="number"
                min={0}
                max={500}
                value={chunkOverlap}
                onChange={(e) => setChunkOverlap(Number(e.target.value))}
                disabled={!activeKb}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reference Count</Label>
              <Input
                type="number"
                min={1}
                max={30}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                disabled={!activeKb}
              />
            </div>
          </div>
          <Button onClick={() => saveKbMutation.mutate()} disabled={!activeKb || saveKbMutation.isPending}>
            <Save className="mr-1.5 h-4 w-4" />
            {saveKbMutation.isPending ? 'Saving...' : 'Save Preferences'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
