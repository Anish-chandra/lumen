import type { QuizQuestion } from '../../shared/types';

/** Pull the first JSON value out of a model response (fenced or bare). */
export function parseJsonBlock<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidates = [fenced?.[1], text];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const trimmed = candidate.trim();
    const start = trimmed.search(/[[{]/);
    if (start === -1) continue;
    const end = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
    if (end <= start) continue;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as T;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

export interface ParsedCard {
  question: string;
  answer: string;
}

export function parseFlashcards(text: string): ParsedCard[] {
  const parsed = parseJsonBlock<unknown>(text);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
      ? ((parsed as { cards: unknown[] }).cards as unknown[])
      : [];
  const cards: ParsedCard[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const question = typeof record.question === 'string' ? record.question : typeof record.q === 'string' ? record.q : null;
    const answer = typeof record.answer === 'string' ? record.answer : typeof record.a === 'string' ? record.a : null;
    if (question && answer) cards.push({ question: question.trim(), answer: answer.trim() });
  }
  return cards.slice(0, 40);
}

export function parseQuiz(text: string): { title: string; questions: QuizQuestion[] } | null {
  const parsed = parseJsonBlock<unknown>(text);
  const container = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  const list = Array.isArray(parsed) ? parsed : Array.isArray(container?.questions) ? (container!.questions as unknown[]) : [];
  const questions: QuizQuestion[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const question = typeof record.question === 'string' ? record.question.trim() : '';
    const options = Array.isArray(record.options) ? record.options.filter((o): o is string => typeof o === 'string') : [];
    const answerIndex =
      typeof record.answerIndex === 'number'
        ? record.answerIndex
        : typeof record.answer === 'number'
          ? record.answer
          : typeof record.correctIndex === 'number'
            ? record.correctIndex
            : -1;
    if (!question || options.length < 2 || answerIndex < 0 || answerIndex >= options.length) continue;
    questions.push({
      question,
      options,
      answerIndex,
      explanation: typeof record.explanation === 'string' ? record.explanation : '',
    });
  }
  if (questions.length === 0) return null;
  return {
    title: typeof container?.title === 'string' ? container.title : 'Generated quiz',
    questions: questions.slice(0, 30),
  };
}
