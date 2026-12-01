import { useCallback, useEffect, useState } from 'react';
import { FileText, FolderKanban, MessageSquare, NotebookPen, Plus, Trash2, X } from 'lucide-react';
import type { Conversation, Note, Project, ProjectItem, StoredDocument } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { Button, EmptyState, Input, Modal, Textarea } from '../components/ui';
import { cx, relativeTime } from '../lib/format';

const COLORS = ['indigo', 'teal', 'amber', 'rose', 'violet', 'lime'];

const COLOR_HEX: Record<string, string> = {
  indigo: '#6366f1',
  teal: '#14b8a6',
  amber: '#f59e0b',
  rose: '#f43f5e',
  violet: '#8b5cf6',
  lime: '#84cc16',
};

const KIND_ICON = {
  conversation: MessageSquare,
  note: NotebookPen,
  document: FileText,
} as const;

export function ProjectsWorkspace() {
  const toast = useApp((s) => s.toast);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState<Project | null>(null);
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', color: 'indigo' });
  const [addOpen, setAddOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);

  const load = useCallback(async () => {
    try {
      setProjects(await api.projects.list());
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load projects.');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = async (project: Project) => {
    setActive(project);
    try {
      setItems(await api.projects.items(project.id));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load project items.');
    }
  };

  const create = async () => {
    if (!form.name.trim()) {
      toast('info', 'Give the project a name.');
      return;
    }
    try {
      const project = await api.projects.save(form);
      setCreateOpen(false);
      setForm({ name: '', description: '', color: 'indigo' });
      await load();
      await open(project);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create the project.');
    }
  };

  const remove = async (project: Project) => {
    try {
      await api.projects.remove(project.id);
      if (active?.id === project.id) {
        setActive(null);
        setItems([]);
      }
      await load();
      toast('success', 'Project deleted.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the project.');
    }
  };

  const openAdd = async () => {
    setAddOpen(true);
    try {
      const [c, n, d] = await Promise.all([api.chat.list(undefined, undefined), api.notes.list(), api.documents.list()]);
      setConversations(c);
      setNotes(n);
      setDocuments(d);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load your items.');
    }
  };

  const addItem = async (kind: ProjectItem['kind'], refId: string, title: string) => {
    if (!active) return;
    try {
      await api.projects.addItem({ projectId: active.id, kind, refId, title });
      setItems(await api.projects.items(active.id));
      toast('success', 'Added to project.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not add the item.');
    }
  };

  const removeItem = async (item: ProjectItem) => {
    try {
      await api.projects.removeItem(item.id);
      if (active) setItems(await api.projects.items(active.id));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not remove the item.');
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[280px] shrink-0 flex-col border-r bg-surface/30">
        <div className="border-b p-2.5">
          <Button variant="primary" className="w-full justify-center" onClick={() => setCreateOpen(true)}>
            <Plus size={14} /> New project
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {projects.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] leading-5 text-muted">No projects yet. Group related chats, notes and documents.</p>
          ) : (
            projects.map((project) => (
              <button
                key={project.id}
                onClick={() => void open(project)}
                className={cx(
                  'mb-0.5 w-full rounded-lg px-2.5 py-2 text-left transition',
                  active?.id === project.id ? 'bg-brand/12' : 'hover:bg-elevated/70',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLOR_HEX[project.color] ?? '#6366f1' }} />
                  <span className="truncate text-[12px] font-medium text-ink">{project.name}</span>
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] text-muted">{project.description || 'No description'}</span>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {!active ? (
          <EmptyState
            icon={<FolderKanban size={20} />}
            title="Projects keep context together"
            description="Collect conversations, notes and documents for one subject, client or assignment. Everything stays local."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> New project
              </Button>
            }
          />
        ) : (
          <>
            <header className="flex items-start gap-3 border-b px-5 py-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold">{active.name}</h2>
                <p className="mt-0.5 text-[11px] text-muted">{active.description || 'No description'}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void openAdd()}>
                <Plus size={12} /> Add item
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void remove(active)} aria-label="Delete project">
                <Trash2 size={13} />
              </Button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {items.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-8 text-center text-[11.5px] text-muted">
                  Nothing in this project yet. Add an existing chat, note or document.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {items.map((item) => {
                    const Icon = KIND_ICON[item.kind];
                    return (
                      <div key={item.id} className="group flex items-center gap-2.5 rounded-lg border bg-surface/60 px-3 py-2">
                        <Icon size={13} className="text-muted" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12px] text-ink">{item.title}</p>
                          <p className="text-[10px] text-muted">
                            {item.kind} · added {relativeTime(item.createdAt)}
                          </p>
                        </div>
                        {item.kind === 'conversation' ? (
                          <Button size="sm" variant="ghost" onClick={() => setWorkspace('chat')}>
                            Open chat
                          </Button>
                        ) : item.kind === 'note' ? (
                          <Button size="sm" variant="ghost" onClick={() => setWorkspace('notes')}>
                            Open notes
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setWorkspace('documents')}>
                            Open documents
                          </Button>
                        )}
                        <button
                          onClick={() => void removeItem(item)}
                          className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                          aria-label="Remove from project"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New project"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void create()}>
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Name</label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="DBMS revision" autoFocus />
          </div>
          <div>
            <label className="label">Description</label>
            <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div>
            <label className="label">Colour</label>
            <div className="flex gap-2">
              {COLORS.map((color) => (
                <button
                  key={color}
                  onClick={() => setForm({ ...form, color })}
                  className={cx('h-6 w-6 rounded-full border-2', form.color === color ? 'border-ink' : 'border-transparent')}
                  style={{ background: COLOR_HEX[color] ?? '#6366f1' }}
                  aria-label={color}
                />
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add to project" description="Pick something you already have." width="max-w-2xl">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="label">Conversations</p>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {conversations.length === 0 ? <p className="text-[11px] text-muted">None yet.</p> : null}
              {conversations.slice(0, 30).map((conversation) => (
                <button
                  key={conversation.id}
                  onClick={() => void addItem('conversation', conversation.id, conversation.title)}
                  className="block w-full truncate rounded-md px-2 py-1 text-left text-[11px] text-muted hover:bg-elevated hover:text-ink"
                >
                  {conversation.title}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Notes</p>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {notes.length === 0 ? <p className="text-[11px] text-muted">None yet.</p> : null}
              {notes.slice(0, 30).map((note) => (
                <button
                  key={note.id}
                  onClick={() => void addItem('note', note.id, note.title)}
                  className="block w-full truncate rounded-md px-2 py-1 text-left text-[11px] text-muted hover:bg-elevated hover:text-ink"
                >
                  {note.title}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Documents</p>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {documents.length === 0 ? <p className="text-[11px] text-muted">None yet.</p> : null}
              {documents.slice(0, 30).map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => void addItem('document', doc.id, doc.name)}
                  className="block w-full truncate rounded-md px-2 py-1 text-left text-[11px] text-muted hover:bg-elevated hover:text-ink"
                >
                  {doc.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
