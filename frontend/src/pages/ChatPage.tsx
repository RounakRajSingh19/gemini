import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import {
  Send,
  Copy,
  Check,
  RotateCcw,
  FileText,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Loader2,
  Paperclip,
  FolderUp,
  Link2,
  Database,
} from 'lucide-react';
import {
  askRagChat,
  createConversation,
  createIngestionJob,
  createKnowledgeBase,
  ensureDefaultWorkspace,
  ingestLink,
  listKnowledgeBases,
  listMessages,
  listSources,
  saveMessage,
  updateConversationTitle,
} from '../lib/api';
import { ingestFiles, type IngestProgress } from '../ingestion/ingest_pipeline';
import { extractDroppedFiles, pickFolderFiles, type PickedFile } from '../ingestion/folder_picker';
import { useAppStore } from '../stores/useAppStore';
import { ALL_DATASETS_KEY } from '../layouts/AppLayout';
import { RetrievaBrand } from '../components/RetrievaBrand';
import type { CitationSource } from '../types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { toast } from 'sonner';

function CitationCard({ citation }: { citation: CitationSource }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate font-medium">{citation.source_name}</span>
          {citation.page_number != null && (
            <Badge variant="outline" className="text-[10px] shrink-0">
              Page {citation.page_number}
            </Badge>
          )}
          {citation.row_number != null && (
            <Badge variant="outline" className="text-[10px] shrink-0">
              Row {citation.row_number}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {citation.source_url && (
            <a href={citation.source_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="text-muted-foreground hover:text-foreground"
            title={expanded ? 'Hide excerpt' : 'Show excerpt'}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {citation.source_path && (
        <div className="mt-1 truncate text-[10px] text-muted-foreground" title={citation.source_path}>
          Location: {citation.source_path}
        </div>
      )}

      {expanded && citation.snippet && (
        <p className="mt-2 rounded-lg bg-background p-2 text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
          {citation.snippet}
        </p>
      )}
    </div>
  );
}

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const {
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeKbId,
    setActiveKbId,
  } = useAppStore();

  const [activeConvId, setActiveConvId] = useState<string | null>(searchParams.get('c'));
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [ingestProgress, setIngestProgress] = useState<IngestProgress | null>(null);
  const [dragging, setDragging] = useState(false);

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [addingLink, setAddingLink] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const { data: datasets = [] } = useQuery({
    queryKey: ['knowledge_bases', activeWorkspaceId],
    queryFn: () => listKnowledgeBases(activeWorkspaceId),
    enabled: !!activeWorkspaceId,
  });

  const isAllDatasets = activeKbId === ALL_DATASETS_KEY;
  const activeDataset = isAllDatasets ? null : datasets.find((k) => k.id === activeKbId) ?? null;
  const targetKbIds = isAllDatasets ? datasets.map((d) => d.id) : activeDataset ? [activeDataset.id] : [];

  const { data: sources = [] } = useQuery({
    queryKey: ['sources', isAllDatasets ? 'all' : activeKbId],
    queryFn: () => listSources(isAllDatasets ? null : activeKbId),
    enabled: targetKbIds.length > 0,
  });

  const { data: messages = [] } = useQuery({
    queryKey: ['messages', activeConvId],
    queryFn: () => listMessages(activeConvId!),
    enabled: !!activeConvId,
  });

  useEffect(() => {
    setActiveConvId(searchParams.get('c'));
  }, [searchParams]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const ensureUploadDataset = async () => {
    if (activeDataset) return activeDataset;
    if (datasets.length > 0) return datasets[0];
    let wsId = activeWorkspaceId;
    if (!wsId) {
      const ws = await ensureDefaultWorkspace();
      wsId = ws.id;
      setActiveWorkspaceId(wsId);
    }
    const created = await createKnowledgeBase({
      workspace_id: wsId,
      name: 'My Files',
      description: 'Default document collection',
    });
    queryClient.invalidateQueries({ queryKey: ['knowledge_bases'] });
    setActiveKbId(created.id);
    return created;
  };

  const handleAttachPicked = async (picked: PickedFile[]) => {
    if (!picked.length || ingesting) return;
    const files = picked.map(({ file, relativePath }) => {
      (file as File & { customRelativePath?: string }).customRelativePath = relativePath;
      return file;
    });

    setIngesting(true);
    setIngestProgress({ stage: 'detecting', pct: 5, label: `Preparing ${files.length} file(s)...` });
    try {
      const kb = await ensureUploadDataset();
      const job = await createIngestionJob(kb.id, 'chat_upload', files.length);
      const summary = await ingestFiles(kb, files, (p) => setIngestProgress({ ...p, label: `Processing ${p.currentFile ?? 'files'}...` }), job.id);
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
      queryClient.invalidateQueries({ queryKey: ['ingestion_jobs'] });
      toast.success(`Added ${summary.succeeded} file(s)`);
    } catch (err) {
      toast.error((err as Error).message || 'Upload failed');
    } finally {
      setIngesting(false);
      setTimeout(() => setIngestProgress(null), 2500);
    }
  };

  const handleAttachFiles = async (fileList: FileList | File[]) => {
    const picked = Array.from(fileList).map((file) => ({
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    await handleAttachPicked(picked);
  };

  const handlePickFolder = async () => {
    const picked = await pickFolderFiles(folderInputRef.current);
    if (picked?.length) await handleAttachPicked(picked);
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkUrl.trim() || addingLink) return;
    setAddingLink(true);
    try {
      const kb = await ensureUploadDataset();
      const res = await ingestLink(kb.id, linkUrl.trim());
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
      toast.success(`Added link: ${res.title}`);
      setLinkUrl('');
      setLinkDialogOpen(false);
    } catch (err) {
      toast.error((err as Error).message || 'Could not process link');
    } finally {
      setAddingLink(false);
    }
  };

  const sendQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || sending) return;

    if (targetKbIds.length === 0) {
      toast.error('Upload a file or add a link first');
      return;
    }

    setSending(true);
    try {
      let convId = activeConvId;
      if (!convId) {
        const conv = await createConversation(targetKbIds[0], q.slice(0, 60));
        convId = conv.id;
        setActiveConvId(convId);
        setSearchParams({ c: convId });
      } else if (messages.length === 0) {
        await updateConversationTitle(convId, q.slice(0, 60));
      }

      await saveMessage({
        conversation_id: convId,
        role: 'user',
        content: q,
        retrieval_mode: 'auto',
      });
      queryClient.invalidateQueries({ queryKey: ['messages', convId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });

      const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
      const resp = await askRagChat({
        kb_ids: targetKbIds,
        question: q,
        conversation_id: convId,
        retrieval_mode: 'auto',
        history,
      });

      await saveMessage({
        conversation_id: convId,
        role: 'assistant',
        content: resp.answer,
        sources: resp.citations ?? [],
        retrieval_mode: resp.mode_used,
      });
      queryClient.invalidateQueries({ queryKey: ['messages', convId] });
    } catch (err) {
      toast.error((err as Error).message || 'Failed to generate answer');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input;
    setInput('');
    await sendQuestion(q);
  };

  const handleRegenerate = async () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) await sendQuestion(lastUser.content);
  };

  const copyAnswer = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const scopeLabel = isAllDatasets
    ? `All Collections (${datasets.length} collections, ${sources.length} items)`
    : activeDataset
    ? `${activeDataset.name} (${sources.length} items)`
    : 'No collection selected';

  return (
    <div
      className={`relative flex h-full flex-col ${dragging ? 'ring-2 ring-primary ring-inset rounded-xl' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        const picked = await extractDroppedFiles(e.dataTransfer);
        if (picked.length) await handleAttachPicked(picked);
      }}
    >
      {/* Clean Scope Indicator */}
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 pb-3 text-xs">
        <Badge variant="secondary" className="gap-1.5 font-normal">
          <Database className="h-3 w-3 text-primary" />
          {scopeLabel}
        </Badge>
      </div>

      {/* Centered Message Stream */}
      <div className="flex-1 overflow-y-auto px-2">
        <div className="mx-auto max-w-3xl space-y-6 pb-6">
          {messages.length === 0 ? (
            <div className="flex min-h-[52vh] flex-col items-center justify-center text-center">
              <RetrievaBrand size="lg" className="mb-4" />
              <h1 className="text-2xl font-semibold tracking-tight">Ask anything about your files</h1>
              <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
                Upload any document, spreadsheet, archive, folder, or web link, and get clear answers with exact source references.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {[
                  'Summarize my uploaded documents',
                  'What are the key takeaways and action items?',
                  'Find important figures, dates, or policies in my files',
                ].map((prompt) => (
                  <Button
                    key={prompt}
                    variant="outline"
                    size="sm"
                    className="h-auto rounded-full px-3.5 py-1.5 text-xs"
                    onClick={() => setInput(prompt)}
                  >
                    {prompt}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                {m.role === 'user' ? (
                  <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </div>
                ) : (
                  <div className="w-full space-y-2.5">
                    <div className="md-answer text-sm leading-relaxed">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          code({ className, children, ...props }) {
                            const match = /language-(\w+)/.exec(className || '');
                            return match ? (
                              <SyntaxHighlighter style={oneDark} language={match[1]} PreTag="div">
                                {String(children).replace(/\n$/, '')}
                              </SyntaxHighlighter>
                            ) : (
                              <code className={className} {...props}>
                                {children}
                              </code>
                            );
                          },
                        }}
                      >
                        {m.content}
                      </ReactMarkdown>
                    </div>

                    {m.sources && m.sources.length > 0 && (
                      <div className="grid gap-1.5 sm:grid-cols-2 pt-1">
                        {m.sources.slice(0, 6).map((src, sIdx) => (
                          <CitationCard key={sIdx} citation={src} />
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => copyAnswer(m.id, m.content)}
                      >
                        {copiedId === m.id ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
                        Copy
                      </Button>
                      {idx === messages.length - 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={handleRegenerate}
                          disabled={sending}
                        >
                          <RotateCcw className="mr-1 h-3 w-3" /> Regenerate
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Reading your files &amp; preparing answer...
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="mx-auto w-full max-w-3xl pt-2">
        {ingestProgress && (
          <div className="mb-2 rounded-xl border border-border bg-card px-3 py-2 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="truncate font-medium">{ingestProgress.label}</span>
              <span className="tabular-nums text-muted-foreground">{ingestProgress.pct}%</span>
            </div>
            <Progress value={ingestProgress.pct} className="h-1.5" />
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-1.5 rounded-2xl border border-border bg-card p-2 shadow-sm focus-within:ring-1 focus-within:ring-primary"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && handleAttachFiles(e.target.files)}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            className="hidden"
            onChange={(e) => e.target.files && handleAttachFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl"
            disabled={ingesting}
            title="Upload any files"
            onClick={() => fileInputRef.current?.click()}
          >
            {ingesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl"
            disabled={ingesting}
            title="Upload folder"
            onClick={handlePickFolder}
          >
            <FolderUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl"
            disabled={ingesting}
            title="Add web link"
            onClick={() => setLinkDialogOpen(true)}
          >
            <Link2 className="h-4 w-4" />
          </Button>

          <Textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Ask a question... (or drop files / folders here)"
            disabled={sending}
            className="min-h-[38px] max-h-36 flex-1 resize-none border-0 bg-transparent px-1.5 py-2 text-sm shadow-none focus-visible:ring-0"
          />

          <Button
            type="submit"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl"
            disabled={!input.trim() || sending}
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
          Answers are grounded in your uploaded files and links with source references.
        </p>
      </div>

      {/* Add Link Dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Web Link</DialogTitle>
            <DialogDescription>
              Paste a webpage link to extract and index its content into your active collection.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddLink} className="space-y-4">
            <Input
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com/article"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setLinkDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!linkUrl.trim() || addingLink}>
                {addingLink ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Processing...
                  </>
                ) : (
                  'Add & Process'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
