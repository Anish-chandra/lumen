import { useEffect, useState } from 'react';
import { Binary, CheckCircle2, Circle, Lightbulb, ListChecks, PlayCircle, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../stores/app';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { DSA_SYSTEM } from '../../shared/prompts';
import { AiResult, saveNoteFromText } from '../components/AiResult';
import { Badge, Button, Input, Select, Textarea } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { cx } from '../lib/format';

type Action = 'explain' | 'approach' | 'pseudocode' | 'code' | 'complexity' | 'edge' | 'practice';

const ACTIONS: Array<{ id: Action; label: string }> = [
  { id: 'explain', label: 'Understand' },
  { id: 'approach', label: 'Approach' },
  { id: 'pseudocode', label: 'Pseudocode' },
  { id: 'code', label: 'Implementation' },
  { id: 'complexity', label: 'Complexity' },
  { id: 'edge', label: 'Edge cases' },
  { id: 'practice', label: 'Practice' },
];

interface ProgressEntry {
  id: string;
  title: string;
  solved: boolean;
  createdAt: number;
}

const PROGRESS_KEY = 'lumen.dsa.progress';

function loadProgress(): ProgressEntry[] {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as ProgressEntry[]) : [];
  } catch {
    return [];
  }
}

export function DsaWorkspace() {
  const toast = useApp((s) => s.toast);
  const model = useApp((s) => s.model);
  const [problem, setProblem] = useState('');
  const [language, setLanguage] = useState('python');
  const [hintLevel, setHintLevel] = useState(0);
  const [label, setLabel] = useState('Hint 1');
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<ProgressEntry[]>(() => loadProgress());

  useEffect(() => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  }, [progress]);

  const run = async (kind: Action | 'hint', level = 0) => {
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    if (!problem.trim()) {
      toast('info', 'Paste a problem statement first.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult('');

    const prompts: Record<string, string> = {
      explain: `Explain this problem as if teaching a beginner.\n\n1. Restate the problem in one sentence.\n2. Explain the input format and what each part means.\n3. Walk through the given examples step by step.\n4. List the constraints and what each constraint rules out (for example O(n^2) vs O(n log n)).\n5. Ask me one check-for-understanding question at the end.\n\nProblem:\n${problem}`,
      approach: `Give the optimal approach for this problem. Start with brute force in one paragraph, then the improved idea, then the optimal idea. Do not write full code yet.\n\nProblem:\n${problem}`,
      pseudocode: `Write language-agnostic pseudocode for the optimal approach. Keep it under 30 lines and use clear variable names.\n\nProblem:\n${problem}`,
      code: `Implement the optimal solution in ${language}. Include comments only where the logic is non-obvious, then a short note on why it is correct.\n\nProblem:\n${problem}`,
      complexity: `State the time and space complexity of the optimal solution. For each, give a one-line justification tied to the code structure. Mention the dominant term and any hidden cost.\n\nProblem:\n${problem}`,
      edge: `List the edge cases that break naive solutions for this problem. For each: the case, why it breaks, and the guard that fixes it.\n\nProblem:\n${problem}`,
      practice: `Create 3 practice problems in increasing difficulty that train the same pattern as this one. For each give the statement, constraints, and a one-line hint. Do not include solutions.\n\nProblem:\n${problem}`,
    };

    const prompt =
      kind === 'hint'
        ? `Give ONLY hint level ${level} of 3 for this problem. Do not reveal the algorithm or any code. Hint 1 should nudge toward the right data structure or observation. Hint 2 should narrow the approach. Hint 3 may outline the algorithm but must not give full code.\n\nProblem:\n${problem}`
        : prompts[kind]!;

    setLabel(kind === 'hint' ? `Hint ${level}` : ACTIONS.find((a) => a.id === kind)?.label ?? 'Result');

    try {
      const text = await complete({ system: DSA_SYSTEM, prompt, maxTokens: 6000 });
      setResult(text);
      if (kind === 'hint') setHintLevel(level);
      if (problem.trim() && !progress.some((p) => p.title === problem.trim().slice(0, 80))) {
        setProgress((prev) => [
          { id: `${Date.now()}`, title: problem.trim().slice(0, 80), solved: false, createdAt: Date.now() },
          ...prev,
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[42%] min-w-[360px] max-w-[620px] shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Binary size={15} className="text-brand" />
          <span className="text-[12px] font-semibold">Problem</span>
          <div className="ml-auto flex items-center gap-1.5">
            <Select value={language} onChange={(e) => setLanguage(e.target.value)} className="h-7 w-[110px] text-[11px]">
              <option value="python">Python</option>
              <option value="cpp">C++</option>
              <option value="java">Java</option>
              <option value="javascript">JavaScript</option>
              <option value="c">C</option>
              <option value="go">Go</option>
              <option value="rust">Rust</option>
            </Select>
            <ModelPicker compact />
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <Textarea
            value={problem}
            onChange={(e) => {
              setProblem(e.target.value);
              setHintLevel(0);
            }}
            placeholder={'Paste the problem statement, including examples and constraints…'}
            className="min-h-0 flex-1 text-[12.5px] leading-6"
          />

          <div className="flex flex-wrap gap-1.5">
            {ACTIONS.map((action) => (
              <Button key={action.id} size="sm" variant="secondary" onClick={() => void run(action.id)} disabled={loading}>
                {action.label}
              </Button>
            ))}
          </div>

          <div className="rounded-xl border bg-base/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                <Lightbulb size={12} className="text-amber-400" /> Hint ladder
              </span>
              <span className="text-[10px] text-muted">{hintLevel}/3 used</span>
            </div>
            <div className="mt-2 flex gap-1.5">
              {[1, 2, 3].map((level) => (
                <Button
                  key={level}
                  size="sm"
                  variant={hintLevel >= level ? 'outline' : 'ghost'}
                  className="flex-1 justify-center"
                  disabled={loading || level > hintLevel + 1}
                  onClick={() => void run('hint', level)}
                >
                  Hint {level}
                </Button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-4 text-muted">
              Hints unlock one at a time and never contain the full solution.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Input
              placeholder="Track this problem as…"
              className="h-8 text-xs"
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const value = (e.target as HTMLInputElement).value.trim();
                if (!value) return;
                setProgress((prev) => [{ id: `${Date.now()}`, title: value.slice(0, 80), solved: false, createdAt: Date.now() }, ...prev]);
                (e.target as HTMLInputElement).value = '';
              }}
            />
            <Button size="sm" variant="ghost" onClick={() => setProgress((prev) => [...prev])}>
              <Plus size={12} />
            </Button>
          </div>

          <div className="max-h-[150px] min-h-[60px] overflow-y-auto rounded-xl border">
            {progress.length === 0 ? (
              <p className="px-3 py-4 text-center text-[11px] text-muted">Solved problems appear here. Progress is stored on this device.</p>
            ) : (
              progress.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 border-b px-2.5 py-1.5 last:border-b-0">
                  <button
                    onClick={() =>
                      setProgress((prev) => prev.map((p) => (p.id === entry.id ? { ...p, solved: !p.solved } : p)))
                    }
                    className={cx('transition', entry.solved ? 'text-success' : 'text-muted hover:text-ink')}
                    aria-label={entry.solved ? 'Mark unsolved' : 'Mark solved'}
                  >
                    {entry.solved ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  </button>
                  <span className={cx('min-w-0 flex-1 truncate text-[11.5px]', entry.solved ? 'text-muted line-through' : 'text-ink')}>
                    {entry.title}
                  </span>
                  <button
                    onClick={() => setProgress((prev) => prev.filter((p) => p.id !== entry.id))}
                    className="text-muted hover:text-danger"
                    aria-label="Remove"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1 bg-surface/30">
        <div className="flex h-9 items-center gap-2 border-b px-3">
          <Badge tone="brand">{label}</Badge>
          <span className="flex items-center gap-1 text-[11px] text-muted">
            <Sparkles size={11} /> {model || 'no model'}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => void run('code')} disabled={loading}>
              <PlayCircle size={12} /> Show solution
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void run('practice')} disabled={loading}>
              <ListChecks size={12} /> Practice set
            </Button>
          </div>
        </div>
        <div className="h-[calc(100%-36px)]">
          <AiResult
            text={result}
            loading={loading}
            error={error}
            onRetry={() => void run('explain')}
            onSaveNote={(text) => saveNoteFromText(`${label} · DSA`, `${text}\n\n---\nProblem:\n${problem}`, 'DSA')}
            emptyHint="Paste a problem, then work up the hint ladder before revealing the approach. Complexity and edge cases are one click away."
          />
        </div>
      </div>
    </div>
  );
}
