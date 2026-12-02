import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FolderSearch,
  Search,
  Trash2,
  RefreshCw,
  FileText,
  Globe,
  FileArchive,
  Type,
  Layers,
  ExternalLink,
} from 'lucide-react';
import {
  deleteSource,
  listSourceChunks,
  listSources,
  reindexSource,
  searchKnowledgeBase,
} from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { formatBytes } from '../ingestion/file_detector';
import type { Source } from '../types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { toast } from 'sonner';

export function SourceExplorerPage() {
  const queryClient = useQueryClient();
  const { activeKbId, globalSearch } = useAppStore();

  const [filterText, setFilterText] = useState(globalSearch);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [semanticQuery, setSemanticQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Record<string, unknown>[]>([]);
  const [searching, setSearching] = useState(false);

  const effectiveKbId = activeKbId === '__all__' ? null : activeKbId;

  const { data: sources = [], isLoading } = useQuery({
    queryKey: ['sources', effectiveKbId],
    queryFn: () => listSources(effectiveKbId),
  });

  const { data: chunks = [], isLoading: loadingChunks } = useQuery({
    queryKey: ['source_chunks', selectedSource?.id],
    queryFn: () => listSourceChunks(selectedSource!.id),
    enabled: !!selectedSource,
  });

  const deleteMutation = useMutation({
    mutationFn: deleteSource,
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
      if (selectedSource?.id === id) setSelectedSource(null);
      toast.success('Source and all associated chunks removed');
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const reindexMutation = useMutation({
    mutationFn: reindexSource,
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      toast.success(`Re-embedded ${count} chunks`);
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const filteredSources = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return sources.filter((s) => {
      if (typeFilter !== 'all' && s.source_type !== typeFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.original_path?.toLowerCase().includes(q) ?? false) ||
        (s.source_url?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sources, filterText, typeFilter]);

  const handleHybridTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveKbId || !semanticQuery.trim()) return;
    setSearching(true);
    try {
      const rows = await searchKnowledgeBase(effectiveKbId, semanticQuery.trim(), 'hybrid', 8);
      setSearchResults(rows);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const iconFor = (type: string) => {
    if (type === 'url') return <Globe className="h-4 w-4 text-cyan-500" />;
    if (type === 'archive_member') return <FileArchive className="h-4 w-4 text-amber-500" />;
    if (type === 'text') return <Type className="h-4 w-4 text-violet-500" />;
    return <FileText className="h-4 w-4 text-sky-500" />;
  };

  return (
    <div className="space-y-6 animate-in-up">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Source Explorer</h1>
        <p className="text-sm text-muted-foreground">
          Inspect indexed documents, chunk boundaries, metadata, or run direct hybrid retrieval tests.
        </p>
      </div>

      {/* Direct Hybrid Search Bar */}
      <Card>
        <CardContent className="pt-4">
          <form onSubmit={handleHybridTest} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={semanticQuery}
                onChange={(e) => setSemanticQuery(e.target.value)}
                placeholder="Test hybrid vector + keyword retrieval directly against active KB..."
                className="pl-9 text-sm"
              />
            </div>
            <Button type="submit" disabled={!activeKbId || !semanticQuery.trim() || searching}>
              {searching ? 'Searching...' : 'Search Chunks'}
            </Button>
          </form>
          {searchResults.length > 0 && (
            <div className="mt-4 space-y-2 max-h-60 overflow-y-auto">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Top {searchResults.length} Hybrid Matches</span>
                <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setSearchResults([])}>
                  Clear
                </Button>
              </div>
              {searchResults.map((r, i) => (
                <div key={i} className="rounded-lg border border-border p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span className="truncate">{String(r.source_path ?? r.source_url ?? r.source_id)}</span>
                    <Badge variant="secondary" className="text-[10px]">
                      score: {Number(r.score ?? 0).toFixed(3)}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-muted-foreground">{String(r.content ?? '')}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Split View */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Indexed Sources ({filteredSources.length})</CardTitle>
            </div>
            <div className="flex gap-2 pt-2">
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by filename or path..."
                className="h-8 text-xs"
              />
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-8 w-[125px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Types</SelectItem>
                  <SelectItem value="file" className="text-xs">Files</SelectItem>
                  <SelectItem value="archive_member" className="text-xs">Archive</SelectItem>
                  <SelectItem value="url" className="text-xs">URLs</SelectItem>
                  <SelectItem value="text" className="text-xs">Text</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="max-h-[520px] overflow-y-auto space-y-2">
            {isLoading ? (
              <p className="py-8 text-center text-xs text-muted-foreground">Loading sources...</p>
            ) : filteredSources.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                <FolderSearch className="mx-auto mb-2 h-8 w-8 opacity-50" />
                No matching sources in this knowledge base.
              </div>
            ) : (
              filteredSources.map((src) => (
                <div
                  key={src.id}
                  onClick={() => setSelectedSource(src)}
                  className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                    selectedSource?.id === src.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <div className="mt-0.5 shrink-0">{iconFor(src.source_type)}</div>
                    <div className="min-w-0">
                      <div className="truncate font-medium">{src.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {src.original_path || src.source_url || src.mime_type}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                        {src.size_bytes != null && <span>{formatBytes(src.size_bytes)}</span>}
                        <Badge
                          variant={src.status === 'indexed' ? 'default' : src.status === 'failed' ? 'destructive' : 'secondary'}
                          className="text-[10px] h-4"
                        >
                          {src.status}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          {!selectedSource ? (
            <CardContent className="flex h-full min-h-[360px] flex-col items-center justify-center text-center text-sm text-muted-foreground">
              <Layers className="mb-2 h-8 w-8 opacity-50" />
              Select a source on the left to inspect its metadata, extracted chunks, or reindex.
            </CardContent>
          ) : (
            <>
              <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-border pb-3">
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">{selectedSource.name}</CardTitle>
                  <CardDescription className="truncate text-xs mt-0.5">
                    {selectedSource.original_path || selectedSource.source_url || selectedSource.id}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedSource.source_url && (
                    <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                      <a href={selectedSource.source_url} target="_blank" rel="noreferrer">
                        <ExternalLink className="mr-1 h-3 w-3" /> Open
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={reindexMutation.isPending}
                    onClick={() => reindexMutation.mutate(selectedSource.id)}
                  >
                    <RefreshCw className={`mr-1 h-3 w-3 ${reindexMutation.isPending ? 'animate-spin' : ''}`} />
                    Reindex
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      if (confirm(`Delete "${selectedSource.name}" and all its chunks?`)) {
                        deleteMutation.mutate(selectedSource.id);
                      }
                    }}
                  >
                    <Trash2 className="mr-1 h-3 w-3" /> Delete
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-4 space-y-4 max-h-[480px] overflow-y-auto">
                <div className="rounded-lg bg-muted/50 p-3 text-xs">
                  <div className="font-semibold mb-1">Metadata</div>
                  <pre className="font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(selectedSource.metadata, null, 2)}
                  </pre>
                </div>

                <div>
                  <div className="text-xs font-semibold mb-2">
                    Extracted Chunks ({loadingChunks ? '...' : chunks.length})
                  </div>
                  <div className="space-y-2">
                    {chunks.map((c) => (
                      <div key={c.id} className="rounded-lg border border-border p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground mb-1.5">
                          <span className="font-semibold text-foreground">Chunk #{c.chunk_index}</span>
                          <div className="flex flex-wrap gap-2">
                            {c.page_number != null && <span>Page {c.page_number}</span>}
                            {c.row_number != null && <span>Row {c.row_number}</span>}
                            {c.sheet_name && <span>Sheet: {c.sheet_name}</span>}
                            {c.section && <span>Section: {c.section}</span>}
                            {c.json_path && <span className="font-mono">{c.json_path}</span>}
                          </div>
                        </div>
                        <p className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-foreground/90">
                          {c.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
