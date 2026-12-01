import { useState } from 'react';
import { BookOpen, Bug, FileCode2, FlaskConical, GraduationCap, Lightbulb, Play, Wand2 } from 'lucide-react';
import { useApp } from '../stores/app';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { CODING_SYSTEM } from '../../shared/prompts';
import { AiResult, saveNoteFromText } from '../components/AiResult';
import { Badge, Button, Input, Select, Textarea } from '../components/ui';
import { cx } from '../lib/format';
import { ModelPicker } from '../components/ModelPicker';

type Mode = 'explain' | 'generate' | 'debug' | 'review' | 'refactor' | 'error' | 'tests' | 'algorithm' | 'tutorial';

const MODES: Array<{ id: Mode; label: string; icon: typeof BookOpen; hint: string; placeholder: string }> = [
  { id: 'explain', label: 'Explain', icon: BookOpen, hint: 'Line-by-line walkthrough', placeholder: 'Paste the code to explain' },
  { id: 'generate', label: 'Generate', icon: Wand2, hint: 'Write code from a spec', placeholder: 'Describe what to build' },
  { id: 'debug', label: 'Debug', icon: Bug, hint: 'Find the defect', placeholder: 'Paste the failing code and the error' },
  { id: 'review', label: 'Review', icon: FileCode2, hint: 'Severity-ranked review', placeholder: 'Paste the code to review' },
  { id: 'refactor', label: 'Refactor', icon: Play, hint: 'Improve without changing behaviour', placeholder: 'Paste the code to refactor' },
  { id: 'error', label: 'Error', icon: Lightbulb, hint: 'Explain an error message', placeholder: 'Paste the error / stack trace' },
  { id: 'tests', label: 'Tests', icon: FlaskConical, hint: 'Generate unit tests', placeholder: 'Paste the code to test' },
  { id: 'algorithm', label: 'Algorithm', icon: GraduationCap, hint: 'Approach + complexity', placeholder: 'Describe the problem' },
  { id: 'tutorial', label: 'Tutorial', icon: BookOpen, hint: 'Teach the concept', placeholder: 'What do you want to learn?' },
];

const LANGUAGES = [
  ['c', 'C'],
  ['cpp', 'C++'],
  ['java', 'Java'],
  ['python', 'Python'],
  ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'],
  ['sql', 'SQL'],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['csharp', 'C#'],
  ['go', 'Go'],
  ['rust', 'Rust'],
] as const;

function buildPrompt(mode: Mode, language: string, code: string, question: string): string {
  const lang = LANGUAGES.find(([id]) => id === language)?.[1] ?? language;
  const fenced = code.trim() ? `\n\n\`\`\`${language}\n${code.trim()}\n\`\`\`` : '';
  const ask = question.trim() ? `\n\nMy request: ${question.trim()}` : '';
  switch (mode) {
    case 'explain':
      return `Explain this ${lang} code. Structure: purpose, walkthrough of each block, data flow, and any risky parts.${fenced}${ask}`;
    case 'generate':
      return `Write ${lang} code for this request. Return the full file, then a short note about assumptions and how to run it.${ask}${fenced}`;
    case 'debug':
      return `Find the bug in this ${lang} code. Give the root cause first, then the minimal fix, then how to verify it.${fenced}${ask}`;
    case 'review':
      return `Review this ${lang} code. List findings as Critical / Major / Minor, each with location, why it matters and a concrete fix. Mention missing tests.${fenced}${ask}`;
    case 'refactor':
      return `Refactor this ${lang} code. Keep behaviour identical. Show the refactored code, then a short changelog of what changed and why.${fenced}${ask}`;
    case 'error':
      return `Explain this error for a ${lang} codebase. Cover what it means, the most likely causes ordered by probability, and how to confirm each one.${fenced}${ask}`;
    case 'tests':
      return `Write unit tests for this ${lang} code. Cover happy paths, boundaries and failure cases. Use the idiomatic test framework for ${lang}.${fenced}${ask}`;
    case 'algorithm':
      return `Explain the algorithm needed here. Give intuition, approach, pseudocode, ${lang} implementation, time and space complexity with justification, and edge cases.${fenced}${ask}`;
    case 'tutorial':
      return `Teach me this topic in ${lang}: ${question || 'the concept in the code'}. Build from first principles with small runnable examples, then 3 exercises with answers hidden below a "Solutions" heading.${fenced}`;
    default:
      return `${question}${fenced}`;
  }
}

export function CodingWorkspace() {
  const toast = useApp((s) => s.toast);
  const model = useApp((s) => s.model);
  const [mode, setMode] = useState<Mode>('explain');
  const [language, setLanguage] = useState('python');
  const [code, setCode] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const active = MODES.find((m) => m.id === mode)!;

  const run = async () => {
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    if (!code.trim() && !question.trim()) {
      toast('info', 'Add some code or describe the task first.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult('');
    try {
      const text = await complete({
        system: CODING_SYSTEM,
        prompt: buildPrompt(mode, language, code, question),
        maxTokens: 8000,
      });
      setResult(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setLoading(false);
    }
  };

  const lines = code ? code.split('\n').length : 0;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[46%] min-w-[380px] max-w-[720px] shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <div className="flex flex-1 flex-wrap gap-1">
            {MODES.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setMode(item.id)}
                  title={item.hint}
                  className={cx(
                    'flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-medium transition',
                    mode === item.id ? 'bg-brand/15 text-brand' : 'text-muted hover:bg-elevated hover:text-ink',
                  )}
                >
                  <Icon size={13} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <div className="flex items-center gap-2">
            <Select value={language} onChange={(e) => setLanguage(e.target.value)} className="h-8 w-[130px] text-xs">
              {LANGUAGES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
            <span className="text-[11px] text-muted">{lines ? `${lines} lines` : active.hint}</span>
            <div className="ml-auto">
              <ModelPicker compact />
            </div>
          </div>

          <Textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={active.placeholder}
            spellCheck={false}
            className="min-h-0 flex-1 resize-none font-mono text-[12.5px] leading-5"
          />

          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={mode === 'tutorial' ? 'Topic to learn' : 'Optional: add context or a specific question'}
            className="h-9 text-xs"
          />

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={() => void run()} loading={loading} className="flex-1 justify-center">
              <Wand2 size={14} />
              {active.label} with {model || 'model'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setCode('');
                setQuestion('');
                setResult('');
                setError(null);
              }}
            >
              Clear
            </Button>
          </div>
          <p className="text-[10px] leading-4 text-muted">
            Generated code is never executed here. Copy it into your own sandbox if you want to run it.
          </p>
        </div>
      </div>

      <div className="min-w-0 flex-1 bg-surface/30">
        <div className="flex h-9 items-center gap-2 border-b px-3">
          <Badge tone="brand">{active.label}</Badge>
          <span className="text-[11px] text-muted">{active.hint}</span>
        </div>
        <div className="h-[calc(100%-36px)]">
          <AiResult
            text={result}
            loading={loading}
            error={error}
            onRetry={() => void run()}
            onSaveNote={(text) => saveNoteFromText(`${active.label} · ${language}`, text, 'Coding')}
            emptyHint="Choose a mode, paste code or describe the task, then run. Responses are streamed from the model you selected."
          />
        </div>
      </div>
    </div>
  );
}
