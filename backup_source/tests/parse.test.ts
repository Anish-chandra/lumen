import { describe, expect, it } from 'vitest';
import { parseFlashcards, parseJsonBlock, parseQuiz } from '../src/renderer/lib/parse';

describe('parseJsonBlock', () => {
  it('extracts JSON from a fenced block', () => {
    const parsed = parseJsonBlock<{ ok: boolean }>('Here you go:\n```json\n{"ok":true}\n```\nDone.');
    expect(parsed).toEqual({ ok: true });
  });

  it('extracts a bare JSON value surrounded by prose', () => {
    const parsed = parseJsonBlock<number[]>('Result: [1, 2, 3] — that is all.');
    expect(parsed).toEqual([1, 2, 3]);
  });

  it('returns null for text without JSON', () => {
    expect(parseJsonBlock('No structured data here.')).toBeNull();
  });
});

describe('parseFlashcards', () => {
  it('accepts question/answer and q/a keys', () => {
    const cards = parseFlashcards(
      JSON.stringify([
        { question: 'What is ACID?', answer: 'A set of transaction guarantees.' },
        { q: 'What is a B-tree?', a: 'A balanced search tree.' },
        { question: 'missing answer' },
      ]),
    );
    expect(cards).toEqual([
      { question: 'What is ACID?', answer: 'A set of transaction guarantees.' },
      { question: 'What is a B-tree?', answer: 'A balanced search tree.' },
    ]);
  });

  it('accepts a cards container object', () => {
    const cards = parseFlashcards('```json\n{"cards":[{"question":"Q","answer":"A"}]}\n```');
    expect(cards).toHaveLength(1);
  });
});

describe('parseQuiz', () => {
  const valid = {
    title: 'DBMS basics',
    questions: [
      { question: 'Which normal form removes partial dependencies?', options: ['1NF', '2NF', '3NF', 'BCNF'], answerIndex: 1, explanation: '2NF removes partial dependencies.' },
      { question: 'Which index suits equality lookups?', options: ['B-tree', 'Hash', 'GiST', 'GIN'], answerIndex: 1, explanation: 'Hash indexes are for equality.' },
    ],
  };

  it('parses a valid quiz object', () => {
    const quiz = parseQuiz(JSON.stringify(valid));
    expect(quiz?.title).toBe('DBMS basics');
    expect(quiz?.questions).toHaveLength(2);
    expect(quiz?.questions[0]?.answerIndex).toBe(1);
  });

  it('rejects questions with too few options or an out-of-range answer', () => {
    const quiz = parseQuiz(
      JSON.stringify({
        title: 'Broken',
        questions: [
          { question: 'One option', options: ['only'], answerIndex: 0 },
          { question: 'Out of range', options: ['a', 'b'], answerIndex: 9 },
          { question: 'Valid', options: ['a', 'b'], answerIndex: 0, explanation: '' },
        ],
      }),
    );
    expect(quiz?.questions).toHaveLength(1);
    expect(quiz?.questions[0]?.question).toBe('Valid');
  });

  it('returns null when no valid question remains', () => {
    expect(parseQuiz('{"questions":[{"question":"x","options":["a"],"answerIndex":0}]}')).toBeNull();
    expect(parseQuiz('not json')).toBeNull();
  });
});
