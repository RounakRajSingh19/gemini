import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  UploadCloud,
  FolderUp,
  FileArchive,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Trash2,
  Play,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  Folder,
  FileText,
  Type,
  Link2,
} from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { createIngestionJob, ingestLink, listKnowledgeBases } from '../lib/api';
import { detectFile, formatBytes, type DetectedFile } from '../ingestion/file_detector';
import { ingestFiles, ingestText, type IngestFileResult, type IngestProgress } from '../ingestion/ingest_pipeline';
import { extractDroppedFiles, pickFolderFiles, type PickedFile } from '../ingestion/folder_picker';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { toast } from 'sonner';

interface QueuedFile {
  id: string;
  file: File;
  detected: DetectedFile;
  relativePath: string;
}

interface TreeNode {
  name: string;
  path: string;
  children: Map<string, TreeNode>;
  result?: IngestFileResult;
}

function buildResultTree(results: IngestFileResult[]): TreeNode {
  const root: TreeNode = { name: 'root', path: '', children: new Map() };
  for (const r of results) {
    const full = r.path || r.name;
    const parts = full.split('/').filter(Boolean);
    let cur = root;
    let acc = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      if (!cur.children.has(part)) {
        cur.children.set(part, { name: part, path: acc, children: new Map() });
      }
      cur = cur.children.get(part)!;
      if (i === parts.length - 1) cur.result = r;
    }
  }
  return root;
}

function TreeRow({ node, depth = 0 }: { node: TreeNode; depth?: number }) {
  const [open, setOpen] = useState(true);
  const hasChildren = node.children.size > 0;
  const isLeaf = !hasChildren && !!node.result;

  return (
    <div>
      <div
        className="flex items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-muted/60"
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          onClick={() => hasChildren && setOpen(!open)}
        >
          {hasChildren ? (
            open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          {hasChildren ? (
            <Folder className="h-3.5 w-3.5 shrink-0 text-sky-500" />
          ) : (
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate font-medium">{node.name}</span>
        </button>
        {isLeaf && node.result && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-muted-foreground">{node.result.chunks} chunks</span>
            <Badge
              variant={
                node.result.status === 'indexed'
                  ? 'default'
                  : node.result.status === 'failed'
                  ? 'destructive'
                  : 'secondary'
              }
              className="text-[10px]"
            >
              {node.result.status}
            </Badge>
          </div>
        )}
      </div>
      {hasChildren && open && (
        <div>
          {[...node.children.values()].map((child) => (
            <TreeRow key={child.path} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function UploadSourcesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeWorkspaceId, activeKbId } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<IngestProgress | null>(null);
  const [results, setResults] = useState<IngestFileResult[]>([]);

  // Text & link ingestion state
  const [textTitle, setTextTitle] = useState('');
  const [textBody, setTextBody] = useState('');
  const [ingestingText, setIngestingText] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [addingLink, setAddingLink] = useState(false);

  const { data: kbs = [] } = useQuery({
    queryKey: ['knowledge_bases', activeWorkspaceId],
    queryFn: () => listKnowledgeBases(activeWorkspaceId),
    enabled: !!activeWorkspaceId,
  });

  const activeKb = kbs.find((k) => k.id === activeKbId) ?? (activeKbId === '__all__' ? kbs[0] ?? null : null);

  const addPickedFiles = async (picked: PickedFile[]) => {
    const items: QueuedFile[] = [];
    for (const { file, relativePath } of picked) {
      const detected = await detectFile(file);
      (file as File & { customRelativePath?: string }).customRelativePath = relativePath;
      items.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        detected,
        relativePath,
      });
    }
    setQueue((prev) => [...prev, ...items]);
  };

  const addFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList).map((file) => ({
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    await addPickedFiles(arr);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const picked = await extractDroppedFiles(e.dataTransfer);
    if (picked.length) await addPickedFiles(picked);
  };

  const handleSelectFolder = async () => {
    const picked = await pickFolderFiles(folderInputRef.current);
    if (picked?.length) await addPickedFiles(picked);
  };

  const handleStartIngestion = async () => {
    if (!activeKb) {
      toast.error('Please select or create a Knowledge Base first');
      return;
    }
    if (!queue.length) return;

    setRunning(true);
    setResults([]);
    setProgress({ stage: 'detecting', pct: 2, label: 'Creating ingestion job...' });

    try {
      const job = await createIngestionJob(activeKb.id, 'file_upload', queue.length);
      const summary = await ingestFiles(
        activeKb,
        queue.map((q) => q.file),
        (p) => setProgress(p),
        job.id
      );
      setResults(summary.results);
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['ingestion_jobs'] });
      queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
      toast.success(`Indexed ${summary.succeeded} files (${summary.chunksCreated} chunks)`);
    } catch (err) {
      toast.error((err as Error).message || 'Ingestion failed');
      setProgress({ stage: 'error', pct: 0, label: (err as Error).message });
    } finally {
      setRunning(false);
    }
  };

  const handleRetryFailed = () => {
    const failedNames = new Set(results.filter((r) => r.status === 'failed').map((r) => r.name));
    setQueue((prev) => prev.filter((q) => failedNames.has(q.file.name) || failedNames.has(q.relativePath)));
    setResults([]);
  };

  const handleTextIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeKb) {
      toast.error('Please select a Knowledge Base first');
      return;
    }
    if (!textTitle.trim() || !textBody.trim()) return;
    setIngestingText(true);
    try {
      const res = await ingestText(activeKb, textTitle.trim(), textBody.trim(), setProgress);
      setResults((prev) => [res, ...prev]);
      setTextTitle('');
      setTextBody('');
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
      toast.success(`Indexed "${res.name}" (${res.chunks} chunks)`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setIngestingText(false);
    }
  };

  const resultTree = useMemo(() => buildResultTree(results), [results]);

  return (
    <div className="space-y-6 animate-in-up">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Upload & Ingest Sources</h1>
          <p className="text-sm text-muted-foreground">
            Ingest files, folders, nested ZIP archives, structured data, code, or raw text into{' '}
            <span className="font-semibold text-foreground">{activeKb?.name ?? 'no KB selected'}</span>.
          </p>
        </div>
        {!activeKb && (
          <Button variant="outline" size="sm" onClick={() => navigate('/knowledge-bases/new')}>
            Create Knowledge Base
          </Button>
        )}
      </div>

      <Tabs defaultValue="files">
        <TabsList>
          <TabsTrigger value="files" className="gap-1.5">
            <UploadCloud className="h-3.5 w-3.5" /> Files &amp; Folders
          </TabsTrigger>
          <TabsTrigger value="link" className="gap-1.5">
            <Link2 className="h-3.5 w-3.5" /> Add Link
          </TabsTrigger>
          <TabsTrigger value="text" className="gap-1.5">
            <Type className="h-3.5 w-3.5" /> Paste Text
          </TabsTrigger>
        </TabsList>

        <TabsContent value="files" className="space-y-4 mt-4">
          {/* Drag and drop zone */}
          <Card
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed transition-colors ${
              dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
            }`}
          >
            <CardContent className="flex flex-col items-center justify-center py-10 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <UploadCloud className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold">Drag & drop files, folders, or ZIP archives</h3>
              <p className="mt-1 max-w-lg text-xs text-muted-foreground">
                Supports PDF, DOCX, CSV, XLSX, JSON, XML, YAML, HTML, PPTX, Markdown, Source Code, and nested ZIP archives.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <FileArchive className="mr-1.5 h-3.5 w-3.5" /> Select Files / ZIPs
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleSelectFolder}>
                  <FolderUp className="mr-1.5 h-3.5 w-3.5" /> Select Folder
                </Button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => e.target.files && addFiles(e.target.files)}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                className="hidden"
                onChange={(e) => e.target.files && addFiles(e.target.files)}
              />
            </CardContent>
          </Card>

          {/* Progress Bar */}
          {progress && (
            <Card>
              <CardContent className="py-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-2">
                    {running && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
                    <span className="capitalize">{progress.stage}:</span> {progress.label}
                  </span>
                  <span className="tabular-nums font-semibold">{progress.pct}%</span>
                </div>
                <Progress value={progress.pct} className="h-2" />
              </CardContent>
            </Card>
          )}

          {/* Staged Queue */}
          {queue.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-base">Staged Files ({queue.length})</CardTitle>
                  <CardDescription>Verified via magic-byte & extension detection</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={running}
                    onClick={() => setQueue([])}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Clear
                  </Button>
                  <Button size="sm" disabled={running || !activeKb} onClick={handleStartIngestion}>
                    {running ? (
                      <>
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Processing...
                      </>
                    ) : (
                      <>
                        <Play className="mr-1.5 h-3.5 w-3.5" /> Start Ingestion
                      </>
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="max-h-72 overflow-y-auto space-y-1.5">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{item.relativePath}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                        <span>{item.detected.mime_type}</span>
                        <span>•</span>
                        <span>{formatBytes(item.file.size)}</span>
                        <span>•</span>
                        <span className="uppercase">{item.detected.category}</span>
                        {item.detected.mismatch && (
                          <Badge variant="destructive" className="text-[10px]">
                            Extension mismatch
                          </Badge>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      disabled={running}
                      onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Results & Folder/Archive Tree */}
          {results.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div>
                    <CardTitle className="text-base">Ingestion Results</CardTitle>
                    <CardDescription>
                      {results.filter((r) => r.status === 'indexed').length} indexed,{' '}
                      {results.filter((r) => r.status === 'failed').length} failed
                    </CardDescription>
                  </div>
                  {results.some((r) => r.status === 'failed') && (
                    <Button variant="outline" size="sm" onClick={handleRetryFailed}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Retry Failed
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="max-h-80 overflow-y-auto space-y-2">
                  {results.map((r, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        {r.status === 'indexed' ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                        ) : r.status === 'failed' ? (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium">{r.name}</div>
                          {r.error && <div className="text-[11px] text-destructive mt-0.5">{r.error}</div>}
                          {r.structured && (
                            <div className="text-[11px] text-primary mt-0.5">
                              Structured table: {r.structured.table_name} ({r.structured.rows} rows)
                            </div>
                          )}
                        </div>
                      </div>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {r.chunks} chunks
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Folder & Archive Tree</CardTitle>
                  <CardDescription>Hierarchical view of extracted and indexed files</CardDescription>
                </CardHeader>
                <CardContent className="max-h-80 overflow-y-auto">
                  {[...resultTree.children.values()].map((node) => (
                    <TreeRow key={node.path} node={node} />
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="link" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Add Web Link</CardTitle>
              <CardDescription>Paste any webpage URL to extract and index its content.</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!activeKb) {
                    toast.error('Please select a collection first');
                    return;
                  }
                  if (!linkUrl.trim() || addingLink) return;
                  setAddingLink(true);
                  try {
                    const res = await ingestLink(activeKb.id, linkUrl.trim());
                    setLinkUrl('');
                    queryClient.invalidateQueries({ queryKey: ['sources'] });
                    queryClient.invalidateQueries({ queryKey: ['analytics_overview'] });
                    toast.success(`Added link: ${res.title}`);
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setAddingLink(false);
                  }
                }}
                className="flex flex-col gap-3 sm:flex-row"
              >
                <Input
                  type="url"
                  required
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com/page"
                  className="flex-1"
                />
                <Button type="submit" disabled={addingLink || !activeKb}>
                  {addingLink ? 'Processing...' : 'Add & Process'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="text" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ingest Raw Text or Notes</CardTitle>
              <CardDescription>Paste documentation snippets, meeting notes, or URL lists directly.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleTextIngest} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Document Title</label>
                  <Input
                    required
                    value={textTitle}
                    onChange={(e) => setTextTitle(e.target.value)}
                    placeholder="e.g., Architecture Notes"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Content</label>
                  <Textarea
                    required
                    rows={8}
                    value={textBody}
                    onChange={(e) => setTextBody(e.target.value)}
                    placeholder="Paste text content here..."
                  />
                </div>
                <Button type="submit" disabled={ingestingText || !activeKb}>
                  {ingestingText ? 'Indexing...' : 'Index Text'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
