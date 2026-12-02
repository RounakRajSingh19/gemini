import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  UploadCloud,
  MessageSquare,
  FolderSearch,
  Settings,
  Sun,
  Moon,
  Monitor,
  PanelLeftClose,
  PanelLeft,
  Plus,
  Menu,
  X,
  Trash2,
  FolderKanban,
} from 'lucide-react';
import { RetrievaBrand } from '../components/RetrievaBrand';
import { useAppStore, type ThemeMode } from '../stores/useAppStore';
import {
  ensureDefaultWorkspace,
  listWorkspaces,
  createWorkspace,
  listKnowledgeBases,
  listConversations,
  createConversation,
  deleteConversation,
} from '../lib/api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { cn } from '../lib/utils';

export const ALL_DATASETS_KEY = '__all__';

const COMPACT_NAV = [
  { to: '/upload', label: 'Upload Files', icon: UploadCloud },
  { to: '/explorer', label: 'Library', icon: FolderSearch },
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeConvId = searchParams.get('c');
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');

  const {
    theme,
    setTheme,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeKbId,
    setActiveKbId,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useAppStore();

  useEffect(() => {
    const root = document.documentElement;
    const apply = (mode: ThemeMode) => {
      if (mode === 'system') {
        root.classList.toggle('dark', window.matchMedia('(prefers-color-scheme: dark)').matches);
      } else {
        root.classList.toggle('dark', mode === 'dark');
      }
    };
    apply(theme);
  }, [theme]);

  const { data: projects = [] } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => {
      const list = await listWorkspaces();
      if (list.length === 0) return [await ensureDefaultWorkspace()];
      return list;
    },
  });

  useEffect(() => {
    if (projects.length > 0 && (!activeWorkspaceId || !projects.some((w) => w.id === activeWorkspaceId))) {
      setActiveWorkspaceId(projects[0].id);
    }
  }, [projects, activeWorkspaceId, setActiveWorkspaceId]);

  const { data: datasets = [] } = useQuery({
    queryKey: ['knowledge_bases', activeWorkspaceId],
    queryFn: () => listKnowledgeBases(activeWorkspaceId),
    enabled: !!activeWorkspaceId,
  });

  useEffect(() => {
    if (datasets.length > 0) {
      const valid = activeKbId === ALL_DATASETS_KEY || datasets.some((k) => k.id === activeKbId);
      if (!activeKbId || !valid) {
        setActiveKbId(datasets.length > 1 ? ALL_DATASETS_KEY : datasets[0].id);
      }
    } else if (activeKbId) {
      setActiveKbId(null);
    }
  }, [datasets, activeKbId, setActiveKbId]);

  const { data: conversations = [] } = useQuery({
    queryKey: ['conversations', activeKbId],
    queryFn: () => listConversations(activeKbId === ALL_DATASETS_KEY ? null : activeKbId),
    enabled: !!activeKbId,
  });

  const createProjectMutation = useMutation({
    mutationFn: () => createWorkspace(newProjectName, newProjectDesc),
    onSuccess: (ws) => {
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setActiveWorkspaceId(ws.id);
      setActiveKbId(null);
      setNewProjectOpen(false);
      setNewProjectName('');
      setNewProjectDesc('');
    },
  });

  const deleteConvMutation = useMutation({
    mutationFn: deleteConversation,
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      if (activeConvId === id) navigate('/');
    },
  });

  const handleNewChat = async () => {
    setMobileOpen(false);
    const targetKbId = activeKbId === ALL_DATASETS_KEY ? datasets[0]?.id ?? null : activeKbId;
    if (!targetKbId) {
      navigate('/');
      return;
    }
    const conv = await createConversation(targetKbId, 'New chat');
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
    navigate(`/?c=${conv.id}`);
  };

  const SidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand + Collapse */}
      <div className="flex h-14 items-center justify-between px-3">
        <div
          className={cn('flex items-center cursor-pointer', sidebarCollapsed && 'justify-center w-full')}
          onClick={() => navigate('/')}
        >
          <RetrievaBrand compact={sidebarCollapsed} size="sm" />
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="hidden h-7 w-7 lg:flex"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        >
          {sidebarCollapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </Button>
      </div>

      {/* New Chat Button */}
      <div className="px-2.5 pb-3">
        <Button
          variant="outline"
          className={cn('w-full justify-start gap-2 rounded-xl text-xs font-medium', sidebarCollapsed && 'justify-center px-0')}
          onClick={handleNewChat}
          title="New Chat"
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!sidebarCollapsed && <span>New chat</span>}
        </Button>
      </div>

      {/* Projects Section (ChatGPT-style) */}
      {!sidebarCollapsed && (
        <div className="px-2.5 pb-3">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Projects
            </span>
            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Create Project"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1 space-y-0.5 max-h-36 overflow-y-auto">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActiveWorkspaceId(p.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                  activeWorkspaceId === p.id
                    ? 'bg-primary/12 text-primary font-medium'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto px-2.5 space-y-1">
        {!sidebarCollapsed && (
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Recent Chats
          </div>
        )}
        {conversations.map((c) => (
          <div
            key={c.id}
            onClick={() => {
              setMobileOpen(false);
              navigate(`/?c=${c.id}`);
            }}
            className={cn(
              'group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors',
              activeConvId === c.id ? 'bg-primary/12 text-primary font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              sidebarCollapsed && 'justify-center px-2'
            )}
            title={c.title}
          >
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">{c.title}</span>}
            </div>
            {!sidebarCollapsed && (
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 opacity-0 group-hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteConvMutation.mutate(c.id);
                }}
              >
                <Trash2 className="h-3 w-3 hover:text-destructive" />
              </Button>
            )}
          </div>
        ))}
      </div>

      {/* Compact Tools Navigation */}
      <div className="border-t border-border p-2 space-y-0.5">
        {COMPACT_NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                isActive ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                sidebarCollapsed && 'justify-center px-2'
              )
            }
            title={sidebarCollapsed ? item.label : undefined}
          >
            <item.icon className="h-3.5 w-3.5 shrink-0" />
            {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <aside
        className={cn(
          'hidden shrink-0 border-r border-border bg-card/50 transition-all duration-200 lg:block',
          sidebarCollapsed ? 'w-16' : 'w-64'
        )}
      >
        {SidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-border bg-card">
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-3 h-8 w-8"
              onClick={() => setMobileOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
            {SidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/80 px-3 sm:px-5">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="h-8 w-8 lg:hidden" onClick={() => setMobileOpen(true)}>
              <Menu className="h-4 w-4" />
            </Button>

            {/* Dataset Selector: All Datasets or Single Dataset */}
            <Select value={activeKbId ?? ''} onValueChange={setActiveKbId} disabled={datasets.length === 0}>
              <SelectTrigger className="h-8 w-[200px] text-xs">
                <SelectValue placeholder="Select Dataset" />
              </SelectTrigger>
              <SelectContent>
                {datasets.length > 1 && (
                  <SelectItem value={ALL_DATASETS_KEY} className="text-xs font-medium">
                    All Datasets ({datasets.length})
                  </SelectItem>
                )}
                {datasets.map((kb) => (
                  <SelectItem key={kb.id} value={kb.id} className="text-xs">
                    {kb.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => navigate('/knowledge-bases/new')}>
              <Plus className="mr-1 h-3.5 w-3.5" /> New Dataset
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" title="Theme">
                  {theme === 'dark' ? <Moon className="h-4 w-4" /> : theme === 'light' ? <Sun className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setTheme('light')} className="text-xs gap-2">
                  <Sun className="h-3.5 w-3.5" /> Light
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme('dark')} className="text-xs gap-2">
                  <Moon className="h-3.5 w-3.5" /> Dark
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme('system')} className="text-xs gap-2">
                  <Monitor className="h-3.5 w-3.5" /> System
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-5">
          <Outlet />
        </main>
      </div>

      <Dialog open={newProjectOpen} onOpenChange={setNewProjectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Project</DialogTitle>
            <DialogDescription>Group related datasets and conversations inside a dedicated project.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input value={newProjectName} onChange={(e) => setNewProjectName(e.target.value)} placeholder="Project name" />
            <Input value={newProjectDesc} onChange={(e) => setNewProjectDesc(e.target.value)} placeholder="Optional description" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewProjectOpen(false)}>Cancel</Button>
            <Button onClick={() => createProjectMutation.mutate()} disabled={!newProjectName.trim() || createProjectMutation.isPending}>
              Create Project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
