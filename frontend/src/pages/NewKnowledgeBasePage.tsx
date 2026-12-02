import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Database } from 'lucide-react';
import { createKnowledgeBase } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Label } from '../components/ui/label';
import { toast } from 'sonner';

export function NewKnowledgeBasePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeWorkspaceId, setActiveKbId } = useAppStore();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const createMutation = useMutation({
    mutationFn: () => {
      if (!activeWorkspaceId) throw new Error('No active project selected');
      return createKnowledgeBase({
        workspace_id: activeWorkspaceId,
        name,
        description,
      });
    },
    onSuccess: (kb) => {
      queryClient.invalidateQueries({ queryKey: ['knowledge_bases'] });
      setActiveKbId(kb.id);
      toast.success(`Collection "${kb.name}" created`);
      navigate('/upload');
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 animate-in-up">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate('/')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">New Dataset Collection</h1>
          <p className="text-sm text-muted-foreground">
            Create a new collection to organize uploaded files, folders, and web links.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" /> Collection Details
            </CardTitle>
            <CardDescription>Give your dataset collection a clear name and optional description.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="kb-name">Name</Label>
              <Input
                id="kb-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Company Policies, Financial Reports, Research Notes"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-desc">Description</Label>
              <Textarea
                id="kb-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional notes about what files belong here"
              />
            </div>
          </CardContent>
          <CardFooter className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={() => navigate('/')}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Collection'}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
