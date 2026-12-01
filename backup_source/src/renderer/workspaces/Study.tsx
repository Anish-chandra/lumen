import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Brain,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type { Flashcard, Quiz, QuizQuestion, RevisionItem, StudyGoal, Subject } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { STUDY_SYSTEM } from '../../shared/prompts';
import { parseQuiz } from '../lib/parse';
import { Badge, Button, EmptyState, Input, Modal, Select, Textarea } from '../components/ui';
import { cx, formatDate, relativeTime } from '../lib/format';

type Tab = 'cards' | 'quizzes' | 'goals' | 'revision';

const TABS: Array<{ id: Tab; label: string; icon: typeof Layers }> = [
  { id: 'cards', label: 'Flashcards', icon: Layers },
  { id: 'quizzes', label: 'Quizzes', icon: BookOpenCheck },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'revision', label: 'Revision', icon: CalendarClock },
];

const SUBJECT_COLORS = ['indigo', 'teal', 'amber', 'rose', 'violet', 'lime'];

const COLOR_HEX: Record<string, string> = {
  indigo: '#6366f1',
  teal: '#14b8a6',
  amber: '#f59e0b',
  rose: '#f43f5e',
  violet: '#8b5cf6',
  lime: '#84cc16',
};

const BOX_LABELS = ['New', 'Learning', 'Familiar', 'Strong', 'Mastered'];

export function StudyWorkspace() {
  const toast = useApp((s) => s.toast);
  const model = useApp((s) => s.model);

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [activeSubject, setActiveSubject] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('cards');

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [goals, setGoals] = useState<StudyGoal[]>([]);
  const [revision, setRevision] = useState<RevisionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [subjectOpen, setSubjectOpen] = useState(false);
  const [subjectForm, setSubjectForm] = useState({ name: '', color: 'indigo' });

  const [cardOpen, setCardOpen] = useState(false);
  const [cardForm, setCardForm] = useState({ question: '', answer: '' });

  const [reviewIndex, setReviewIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const [taking, setTaking] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const [goalForm, setGoalForm] = useState({ title: '', target: '10', due: '' });
  const [revisionTitle, setRevisionTitle] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [subjectList, cardList, quizList, goalList, revisionList] = await Promise.all([
        api.study.subjects(),
        api.study.cards(activeSubject ? { subjectId: activeSubject } : undefined),
        api.study.quizzes(activeSubject),
        api.study.goals(),
        api.study.revision(),
      ]);
      setSubjects(subjectList);
      setCards(cardList);
      setQuizzes(quizList);
      setGoals(activeSubject ? goalList.filter((g) => g.subjectId === activeSubject) : goalList);
      setRevision(activeSubject ? revisionList.filter((r) => r.subjectId === activeSubject) : revisionList);
      setReviewIndex(0);
      setRevealed(false);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load study data.');
    } finally {
      setLoading(false);
    }
  }, [activeSubject, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const dueCards = useMemo(() => cards.filter((card) => card.dueAt <= Date.now()), [cards]);
  const reviewQueue = dueCards.length > 0 ? dueCards : cards;
  const currentCard = reviewQueue[reviewIndex] ?? null;

  const createSubject = async () => {
    if (!subjectForm.name.trim()) {
      toast('info', 'Name the subject first.');
      return;
    }
    try {
      const subject = await api.study.createSubject(subjectForm.name.trim(), subjectForm.color);
      setSubjectOpen(false);
      setSubjectForm({ name: '', color: 'indigo' });
      setActiveSubject(subject.id);
      toast('success', 'Subject created.');
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create the subject.');
    }
  };

  const removeSubject = async (subject: Subject) => {
    try {
      await api.study.deleteSubject(subject.id);
      if (activeSubject === subject.id) setActiveSubject(null);
      toast('success', 'Subject deleted. Its cards are kept without a subject.');
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the subject.');
    }
  };

  const saveCard = async () => {
    if (!cardForm.question.trim() || !cardForm.answer.trim()) {
      toast('info', 'A card needs both a question and an answer.');
      return;
    }
    try {
      await api.study.saveCard({
        subjectId: activeSubject,
        question: cardForm.question,
        answer: cardForm.answer,
        source: 'manual',
      });
      setCardOpen(false);
      setCardForm({ question: '', answer: '' });
      await load();
      toast('success', 'Flashcard added.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the card.');
    }
  };

  const grade = async (correct: boolean) => {
    if (!currentCard) return;
    try {
      await api.study.gradeCard(currentCard.id, correct);
      setRevealed(false);
      if (reviewIndex + 1 >= reviewQueue.length) {
        setReviewIndex(0);
        toast('success', 'You reached the end of this queue. Cards are rescheduled by your answers.');
      } else {
        setReviewIndex((index) => index + 1);
      }
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not grade the card.');
    }
  };

  const removeCard = async (card: Flashcard) => {
    try {
      await api.study.deleteCard(card.id);
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the card.');
    }
  };

  const generateQuiz = async () => {
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    if (!aiTopic.trim()) {
      toast('info', 'Describe the topic for the quiz.');
      return;
    }
    setAiBusy(true);
    try {
      const subject = subjects.find((s) => s.id === activeSubject);
      const text = await complete({
        system: STUDY_SYSTEM,
        prompt: `Create a multiple-choice quiz on: ${aiTopic.trim()}${
          subject ? ` (subject: ${subject.name})` : ''
        }.\n\nReturn ONLY JSON: {"title": string, "questions": [{"question": string, "options": [4 strings], "answerIndex": number, "explanation": string}]} with 6 questions. No prose.`,
        maxTokens: 3000,
      });
      const parsed = parseQuiz(text);
      if (!parsed) throw new Error('The model did not return a usable quiz. Try again.');
      const saved = await api.study.saveQuiz({
        subjectId: activeSubject,
        title: parsed.title,
        questions: parsed.questions,
      });
      setAiTopic('');
      await load();
      startQuiz(saved);
      toast('success', 'Quiz generated and saved.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The quiz could not be generated.');
    } finally {
      setAiBusy(false);
    }
  };

  const startQuiz = (quiz: Quiz) => {
    setTaking(quiz);
    setAnswers(new Array(quiz.questions.length).fill(-1));
    setSubmitted(false);
  };

  const submitQuiz = async () => {
    if (!taking) return;
    if (answers.some((answer) => answer < 0)) {
      toast('info', 'Answer every question before submitting.');
      return;
    }
    const score = taking.questions.reduce((sum, question, index) => (answers[index] === question.answerIndex ? sum + 1 : sum), 0);
    setSubmitted(true);
    try {
      await api.study.recordAttempt(taking.id, score, taking.questions.length);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the attempt.');
    }
  };

  const removeQuiz = async (quiz: Quiz) => {
    try {
      await api.study.deleteQuiz(quiz.id);
      if (taking?.id === quiz.id) setTaking(null);
      await load();
      toast('success', 'Quiz deleted.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the quiz.');
    }
  };

  const addGoal = async () => {
    if (!goalForm.title.trim()) {
      toast('info', 'Name the goal first.');
      return;
    }
    try {
      await api.study.saveGoal({
        subjectId: activeSubject,
        title: goalForm.title.trim(),
        target: Math.max(1, Number(goalForm.target) || 10),
        progress: 0,
        dueAt: goalForm.due ? new Date(goalForm.due).getTime() : null,
      });
      setGoalForm({ title: '', target: '10', due: '' });
      await load();
      toast('success', 'Goal added.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the goal.');
    }
  };

  const updateGoal = async (goal: StudyGoal, progress: number) => {
    try {
      await api.study.saveGoal({
        id: goal.id,
        subjectId: goal.subjectId,
        title: goal.title,
        target: goal.target,
        progress: Math.max(0, Math.min(goal.target, progress)),
        dueAt: goal.dueAt,
      });
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update the goal.');
    }
  };

  const removeGoal = async (goal: StudyGoal) => {
    try {
      await api.study.deleteGoal(goal.id);
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the goal.');
    }
  };

  const addRevision = async () => {
    if (!revisionTitle.trim()) return;
    try {
      await api.study.saveRevision({ subjectId: activeSubject, title: revisionTitle.trim() });
      setRevisionTitle('');
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not add the revision item.');
    }
  };

  const toggleRevision = async (item: RevisionItem) => {
    try {
      await api.study.saveRevision({ id: item.id, done: !item.done });
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update the revision item.');
    }
  };

  const removeRevision = async (item: RevisionItem) => {
    try {
      await api.study.deleteRevision(item.id);
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the revision item.');
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[260px] shrink-0 flex-col border-r bg-surface/30">
        <div className="space-y-2 border-b p-2.5">
          <Button variant="primary" className="w-full justify-center" onClick={() => setSubjectOpen(true)}>
            <Plus size={14} /> New subject
          </Button>
          <p className="px-1 text-[10px] leading-4 text-muted">
            Flashcards use a five-box schedule. Correct answers push a card further out; a miss resets it.
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          <button
            onClick={() => setActiveSubject(null)}
            className={cx(
              'mb-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition',
              activeSubject === null ? 'bg-brand/12 text-ink' : 'text-muted hover:bg-elevated/70 hover:text-ink',
            )}
          >
            <GraduationCap size={13} />
            <span className="flex-1 text-[12px] font-medium">All subjects</span>
          </button>
          {subjects.map((subject) => (
            <div key={subject.id} className="group relative">
              <button
                onClick={() => setActiveSubject(subject.id)}
                className={cx(
                  'w-full rounded-lg px-2.5 py-2 pr-7 text-left transition',
                  activeSubject === subject.id ? 'bg-brand/12 text-ink' : 'text-muted hover:bg-elevated/70 hover:text-ink',
                )}
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: COLOR_HEX[subject.color] ?? '#6366f1' }}
                  />
                  <span className="truncate text-[12px] font-medium">{subject.name}</span>
                </span>
              </button>
              <button
                onClick={() => void removeSubject(subject)}
                className="absolute right-1 top-2 rounded p-1 text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                aria-label={`Delete ${subject.name}`}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
          {subjects.length === 0 && !loading ? (
            <p className="px-2 py-4 text-center text-[10.5px] leading-5 text-muted">
              Create a subject to group cards, quizzes and goals.
            </p>
          ) : null}
        </div>
        <div className="border-t p-2.5 text-[10.5px] text-muted">
          <p className="flex items-center justify-between">
            <span>Cards</span>
            <span className="text-ink">{cards.length}</span>
          </p>
          <p className="mt-1 flex items-center justify-between">
            <span>Due now</span>
            <span className={dueCards.length > 0 ? 'text-amber-400' : 'text-ink'}>{dueCards.length}</span>
          </p>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b px-3 py-1.5">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={cx(
                  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition',
                  tab === item.id ? 'bg-elevated text-ink' : 'text-muted hover:text-ink',
                )}
              >
                <Icon size={13} />
                {item.label}
              </button>
            );
          })}
          <div className="ml-auto text-[10.5px] text-muted">
            {activeSubject ? subjects.find((s) => s.id === activeSubject)?.name : 'All subjects'}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 size={18} className="animate-spin text-muted" />
            </div>
          ) : tab === 'cards' ? (
            <div className="mx-auto grid max-w-5xl gap-4 px-5 py-5 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div>
                {currentCard ? (
                  <div className="panel overflow-hidden">
                    <div className="flex items-center gap-2 border-b px-4 py-2">
                      <Badge tone="brand">Review</Badge>
                      <span className="text-[10.5px] text-muted">
                        {reviewIndex + 1} of {reviewQueue.length} · {dueCards.length > 0 ? 'due queue' : 'all cards'}
                      </span>
                      <span className="ml-auto text-[10px] text-muted">{BOX_LABELS[Math.min(4, currentCard.box - 1)] ?? 'New'}</span>
                    </div>
                    <div className="px-6 py-8 text-center">
                      <p className="mx-auto max-w-xl text-[15px] font-medium leading-7 text-ink">{currentCard.question}</p>
                      {revealed ? (
                        <div className="mx-auto mt-5 max-w-xl rounded-xl border bg-base/40 px-4 py-3 text-left">
                          <p className="whitespace-pre-wrap text-[13px] leading-6 text-ink/90">{currentCard.answer}</p>
                        </div>
                      ) : (
                        <Button className="mt-6" variant="secondary" onClick={() => setRevealed(true)}>
                          Show answer
                        </Button>
                      )}
                    </div>
                    {revealed ? (
                      <div className="flex items-center justify-center gap-2 border-t px-4 py-3">
                        <Button variant="danger" onClick={() => void grade(false)}>
                          <RotateCcw size={13} /> Missed it
                        </Button>
                        <Button variant="primary" onClick={() => void grade(true)}>
                          <Check size={13} /> Got it
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Layers size={20} />}
                    title="No cards to review"
                    description="Add a flashcard manually, or generate them from a note or document in those workspaces."
                    action={
                      <Button variant="primary" onClick={() => setCardOpen(true)}>
                        <Plus size={14} /> Add flashcard
                      </Button>
                    }
                  />
                )}
              </div>

              <div className="space-y-3">
                <div className="panel p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] font-semibold">Card bank</p>
                    <Button size="sm" variant="ghost" onClick={() => setCardOpen(true)}>
                      <Plus size={12} /> Add
                    </Button>
                  </div>
                  <div className="mt-2 max-h-[260px] space-y-1 overflow-y-auto">
                    {cards.length === 0 ? (
                      <p className="py-4 text-center text-[11px] text-muted">No cards yet.</p>
                    ) : (
                      cards.map((card) => (
                        <div key={card.id} className="group flex items-start gap-1.5 rounded-lg px-2 py-1.5 hover:bg-elevated/60">
                          <button
                            onClick={() => {
                              setReviewIndex(Math.max(0, reviewQueue.findIndex((c) => c.id === card.id)));
                              setRevealed(false);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <span className="block truncate text-[11.5px] text-ink">{card.question}</span>
                            <span className="block text-[9.5px] text-muted">
                              box {card.box} · due {relativeTime(card.dueAt)}
                            </span>
                          </button>
                          <button
                            onClick={() => void removeCard(card)}
                            className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                            aria-label="Delete card"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-brand/20 bg-brand/5 p-3 text-[10.5px] leading-4 text-muted">
                  <Brain size={12} className="mb-1 text-brand" />
                  Spaced repetition is local: a correct answer moves the card up one box (10 min → 1 day → 3 days → 7 days →
                  21 days). A miss returns it to box 1.
                </div>
              </div>
            </div>
          ) : tab === 'quizzes' ? (
            <div className="mx-auto max-w-4xl space-y-3 px-5 py-5">
              <div className="panel p-3">
                <div className="flex items-center gap-2">
                  <Sparkles size={13} className="text-brand" />
                  <p className="text-[12px] font-semibold">Generate a quiz</p>
                  <span className="ml-auto text-[10px] text-muted">{model || 'no model'}</span>
                </div>
                <div className="mt-2 flex gap-2">
                  <Input
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void generateQuiz();
                    }}
                    placeholder="Topic, e.g. DBMS normal forms and functional dependencies"
                    className="h-9 text-xs"
                  />
                  <Button variant="primary" onClick={() => void generateQuiz()} loading={aiBusy}>
                    Generate
                  </Button>
                </div>
                <p className="mt-1.5 text-[10px] text-muted">
                  The model returns structured JSON; the quiz is saved locally before you start.
                </p>
              </div>

              {taking ? (
                <div className="panel overflow-hidden">
                  <div className="flex items-center gap-2 border-b px-4 py-2">
                    <p className="text-[12.5px] font-semibold">{taking.title}</p>
                    <span className="ml-auto text-[10.5px] text-muted">
                      {taking.questions.length} questions
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setTaking(null);
                        setSubmitted(false);
                      }}
                    >
                      Close
                    </Button>
                  </div>
                  <div className="space-y-4 px-4 py-4">
                    {taking.questions.map((question, index) => (
                      <div key={index} className="rounded-xl border bg-base/30 p-3">
                        <p className="text-[12.5px] font-medium text-ink">
                          {index + 1}. {question.question}
                        </p>
                        <div className="mt-2 space-y-1">
                          {question.options.map((option, optionIndex) => {
                            const chosen = answers[index] === optionIndex;
                            const correct = submitted && optionIndex === question.answerIndex;
                            const wrong = submitted && chosen && optionIndex !== question.answerIndex;
                            return (
                              <button
                                key={optionIndex}
                                disabled={submitted}
                                onClick={() =>
                                  setAnswers((prev) => prev.map((value, i) => (i === index ? optionIndex : value)))
                                }
                                className={cx(
                                  'flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] transition',
                                  correct
                                    ? 'border-success/50 bg-success/10 text-success'
                                    : wrong
                                      ? 'border-danger/50 bg-danger/10 text-danger'
                                      : chosen
                                        ? 'border-brand/50 bg-brand/10 text-ink'
                                        : 'text-muted hover:bg-elevated/60 hover:text-ink',
                                )}
                              >
                                {submitted ? (
                                  correct ? (
                                    <CheckCircle2 size={12} />
                                  ) : wrong ? (
                                    <X size={12} />
                                  ) : (
                                    <Circle size={12} />
                                  )
                                ) : (
                                  <Circle size={12} className={chosen ? 'text-brand' : ''} />
                                )}
                                {String.fromCharCode(65 + optionIndex)}. {option}
                              </button>
                            );
                          })}
                        </div>
                        {submitted ? (
                          <p className="mt-2 text-[10.5px] leading-4 text-muted">
                            {question.explanation || `Correct answer: ${String.fromCharCode(65 + question.answerIndex)}.`}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 border-t px-4 py-3">
                    {submitted ? (
                      <>
                        <p className="flex items-center gap-1.5 text-[12px] text-ink">
                          <Trophy size={13} className="text-amber-400" />
                          {taking.questions.reduce(
                            (sum, question, index) => (answers[index] === question.answerIndex ? sum + 1 : sum),
                            0,
                          )}{' '}
                          / {taking.questions.length}
                        </p>
                        <Button
                          className="ml-auto"
                          variant="secondary"
                          onClick={() => {
                            setAnswers(new Array(taking.questions.length).fill(-1));
                            setSubmitted(false);
                          }}
                        >
                          <RotateCcw size={12} /> Try again
                        </Button>
                      </>
                    ) : (
                      <Button className="ml-auto" variant="primary" onClick={() => void submitQuiz()}>
                        Submit answers
                      </Button>
                    )}
                  </div>
                </div>
              ) : null}

              {quizzes.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-8 text-center text-[11.5px] text-muted">
                  No quizzes yet. Generate one above, or save a quiz from Notes or Documents.
                </p>
              ) : (
                quizzes.map((quiz) => (
                  <div key={quiz.id} className="group flex items-center gap-3 rounded-xl border bg-surface/60 px-3.5 py-2.5">
                    <BookOpenCheck size={15} className="text-muted" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-ink">{quiz.title}</p>
                      <p className="text-[10px] text-muted">
                        {quiz.questions.length} questions · {formatDate(quiz.createdAt)}
                      </p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => startQuiz(quiz)}>
                      Start
                    </Button>
                    <button
                      onClick={() => void removeQuiz(quiz)}
                      className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                      aria-label="Delete quiz"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : tab === 'goals' ? (
            <div className="mx-auto max-w-3xl space-y-3 px-5 py-5">
              <div className="panel p-3">
                <p className="text-[12px] font-semibold">Add a goal</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Input
                    value={goalForm.title}
                    onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })}
                    placeholder="e.g. Finish 200 DSA problems"
                    className="h-9 min-w-[220px] flex-1 text-xs"
                  />
                  <Input
                    type="number"
                    min={1}
                    value={goalForm.target}
                    onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })}
                    className="h-9 w-24 text-xs"
                    aria-label="Target"
                  />
                  <Input
                    type="date"
                    value={goalForm.due}
                    onChange={(e) => setGoalForm({ ...goalForm, due: e.target.value })}
                    className="h-9 w-40 text-xs"
                    aria-label="Due date"
                  />
                  <Button variant="primary" onClick={() => void addGoal()}>
                    <Plus size={13} /> Add
                  </Button>
                </div>
              </div>

              {goals.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-8 text-center text-[11.5px] text-muted">
                  No goals yet. Set a target and move it forward one session at a time.
                </p>
              ) : (
                goals.map((goal) => {
                  const percent = Math.round((goal.progress / Math.max(1, goal.target)) * 100);
                  return (
                    <div key={goal.id} className="panel p-3.5">
                      <div className="flex items-center gap-2">
                        <Target size={13} className="text-brand" />
                        <p className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">{goal.title}</p>
                        <span className="text-[10.5px] text-muted">
                          {goal.progress} / {goal.target}
                        </span>
                        <button
                          onClick={() => void removeGoal(goal)}
                          className="text-muted transition hover:text-danger"
                          aria-label="Delete goal"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated">
                        <div
                          className="h-full rounded-full bg-brand transition-all"
                          style={{ width: `${Math.min(100, percent)}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => void updateGoal(goal, goal.progress - 1)}>
                          −1
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => void updateGoal(goal, goal.progress + 1)}>
                          +1
                        </Button>
                        <span className="text-[10px] text-muted">
                          {percent}%{goal.dueAt ? ` · due ${formatDate(goal.dueAt)}` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-3 px-5 py-5">
              <div className="panel p-3">
                <div className="flex gap-2">
                  <Input
                    value={revisionTitle}
                    onChange={(e) => setRevisionTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void addRevision();
                    }}
                    placeholder="Topic to revise, e.g. transaction isolation levels"
                    className="h-9 text-xs"
                  />
                  <Button variant="primary" onClick={() => void addRevision()}>
                    <Plus size={13} /> Add
                  </Button>
                </div>
              </div>
              {revision.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-8 text-center text-[11.5px] text-muted">
                  Nothing on the revision list. Add the topics you keep forgetting.
                </p>
              ) : (
                revision.map((item) => (
                  <div key={item.id} className="group flex items-center gap-2.5 rounded-xl border bg-surface/60 px-3 py-2">
                    <button
                      onClick={() => void toggleRevision(item)}
                      className={cx('transition', item.done ? 'text-success' : 'text-muted hover:text-ink')}
                      aria-label={item.done ? 'Mark not done' : 'Mark done'}
                    >
                      {item.done ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                    </button>
                    <span className={cx('min-w-0 flex-1 text-[12px]', item.done ? 'text-muted line-through' : 'text-ink')}>
                      {item.title}
                    </span>
                    <span className="text-[9.5px] text-muted">{relativeTime(item.createdAt)}</span>
                    <button
                      onClick={() => void removeRevision(item)}
                      className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                      aria-label="Delete revision item"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      <Modal
        open={subjectOpen}
        onClose={() => setSubjectOpen(false)}
        title="New subject"
        description="Subjects group flashcards, quizzes, goals and revision items."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSubjectOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void createSubject()}>
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Name</label>
            <Input
              autoFocus
              value={subjectForm.name}
              onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
              placeholder="e.g. Operating Systems"
            />
          </div>
          <div>
            <label className="label">Colour</label>
            <div className="flex gap-2">
              {SUBJECT_COLORS.map((color) => (
                <button
                  key={color}
                  onClick={() => setSubjectForm({ ...subjectForm, color })}
                  className={cx('h-6 w-6 rounded-full border-2', subjectForm.color === color ? 'border-ink' : 'border-transparent')}
                  style={{ background: COLOR_HEX[color] }}
                  aria-label={color}
                />
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={cardOpen}
        onClose={() => setCardOpen(false)}
        title="Add flashcard"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCardOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void saveCard()}>
              Save card
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Question</label>
            <Textarea
              autoFocus
              rows={2}
              value={cardForm.question}
              onChange={(e) => setCardForm({ ...cardForm, question: e.target.value })}
              placeholder="What does ACID stand for?"
            />
          </div>
          <div>
            <label className="label">Answer</label>
            <Textarea
              rows={4}
              value={cardForm.answer}
              onChange={(e) => setCardForm({ ...cardForm, answer: e.target.value })}
              placeholder="Atomicity, Consistency, Isolation, Durability…"
            />
          </div>
          <p className="text-[10.5px] text-muted">
            Saved to {activeSubject ? subjects.find((s) => s.id === activeSubject)?.name : 'all subjects'} and due immediately.
          </p>
        </div>
      </Modal>
    </div>
  );
}
