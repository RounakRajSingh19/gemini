import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Database,
  PlusCircle,
  Trash2,
  CheckCircle2,
  UploadCloud,
  Globe,
  MessageSquare,
  SlidersHorizontal,
} from 'lucide-react';
import { deleteKnowledgeBase, listKnowledgeBases, listSources } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';

export function KnowledgeBasesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeWorkspaceId, activeKbId, setActiveKbId } = useAppStore();

  const { data: kbs = [], isLoading } = useQuery({
    queryKey: ['knowledge_bases', activeWorkspaceId],
    queryFn: () => listKnowledgeBases(activeWorkspaceId),
    enabled: !!activeWorkspaceId,
  });

  const { data: allSources = [] } = useQuery({
    queryKey: ['sources', null],
    queryFn: () => listSources(null),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteKnowledgeBase,
    onSuccess: (_, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ['knowledge_bases'] });
      if (activeKbId === deletedId) setActiveKbId(null);
      toast.success('Knowledge base deleted');
    },
    onError: (err) => toast.error((err as Error).message),
  });

  return (
    <div className="space-y-6 animate-in-up">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Knowledge Bases</h1>
          <p className="text-sm text-muted-foreground">
            Manage isolated vector collections, chunking strategies, and crawler defaults.
          </p>
        </div>
        <Button onClick={() => navigate('/knowledge-bases/new')}>
          <PlusCircle className="mr-1.5 h-4 w-4" /> New Knowledge Base
        </Button>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="h-48 animate-pulse bg-muted/40" />
          ))}
        </div>
      ) : kbs.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <Database className="h-10 w-10 text-muted-foreground/60 mb-3" />
            <h3 className="text-base font-semibold">No Knowledge Bases Yet</h3>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Create your first knowledge base to configure chunking, embeddings, and start ingesting files or websites.
            </p>
            <Button className="mt-4" onClick={() => navigate('/knowledge-bases/new')}>
              <PlusCircle className="mr-1.5 h-4 w-4" /> Create Knowledge Base
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kbs.map((kb) => {
            const isActive = kb.id === activeKbId;
            const srcCount = allSources.filter((s) => s.kb_id === kb.id).length;
            return (
              <Card
                key={kb.id}
                className={`flex flex-col justify-between transition-all ${
                  isActive ? 'ring-2 ring-primary border-primary/50' : 'hover:border-primary/30'
                }`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-base flex items-center gap-2">
                        {kb.name}
                      </CardTitle>
                      <CardDescription className="mt-1 line-clamp-2 text-xs">
                        {kb.description || 'No description provided'}
                      </CardDescription>
                    </div>
                    {isActive && (
                      <Badge className="shrink-0 gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Active
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 p-2.5">
                    <div>
                      <span className="text-muted-foreground">Sources</span>
                      <div className="font-semibold">{srcCount}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Embedding</span>
                      <div className="truncate font-mono text-[11px] font-medium">{kb.embedding_model}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Chunking</span>
                      <div className="font-medium">
                        {kb.chunk_size} / {kb.chunk_overlap}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Top-K</span>
                      <div className="font-medium">{kb.retrieval_top_k}</div>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex items-center gap-1">
                    {!isActive && (
                      <Button variant="secondary" size="sm" className="h-7 text-xs" onClick={() => setActiveKbId(kb.id)}>
                        Select
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Upload Sources"
                      onClick={() => {
                        setActiveKbId(kb.id);
                        navigate('/upload');
                      }}
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Crawl Website"
                      onClick={() => {
                        setActiveKbId(kb.id);
                        navigate('/crawler');
                      }}
                    >
                      <Globe className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Ask AI"
                      onClick={() => {
                        setActiveKbId(kb.id);
                        navigate('/chat');
                      }}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    title="Delete Knowledge Base"
                    onClick={() => {
                      if (confirm(`Delete "${kb.name}" and all its indexed sources and chunks?`)) {
                        deleteMutation.mutate(kb.id);
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
