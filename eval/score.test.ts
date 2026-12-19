import { describe, expect, it } from 'vitest';
import { answerCorrect, answerMatches, isRefusal, retrievalHit } from './score.js';

describe('isRefusal', () => {
  it.each([
    "I don't have current information about that.",
    'The data does not mention the transfer fee.',
    'The fee was not disclosed.',
    'There is no information about the kick off time.',
    'I cannot predict who will win the league.',
  ])('accepts "%s"', (text) => expect(isRefusal(text)).toBe(true));

  it.each(['Kestrel Bay beat Ostervik 2-1.', 'Tomas Brekke is a forward for Kestrel Bay FC.'])(
    'rejects "%s"',
    (text) => expect(isRefusal(text)).toBe(false)
  );
});

describe('answerMatches', () => {
  it('needs one string from every group, ignoring case', () => {
    expect(answerMatches('They drew 0-0 with Marlow', [['draw', '0-0'], ['marlow']])).toBe(true);
    expect(answerMatches('They drew', [['draw'], ['marlow']])).toBe(false);
  });
});

describe('answerCorrect', () => {
  it('scores unanswerable questions by refusal', () => {
    expect(answerCorrect({ id: 'x', category: 'unanswerable', question: '', refuse: true }, 'The fee was not disclosed.')).toBe(true);
    expect(answerCorrect({ id: 'x', category: 'unanswerable', question: '', refuse: true }, 'They paid 5 million.')).toBe(false);
  });
});

describe('retrievalHit', () => {
  const ids = new Set(['m201', 'a501']);
  it('needs every id in context and one of contextAny', () => {
    expect(retrievalHit({ id: 'x', category: '', question: '', context: ['m201'], contextAny: ['a501', 'a999'] }, ids)).toBe(true);
    expect(retrievalHit({ id: 'x', category: '', question: '', context: ['m201', 'm202'] }, ids)).toBe(false);
  });
  it('is not scored when the question needs nothing', () => {
    expect(retrievalHit({ id: 'x', category: '', question: '' }, ids)).toBeNull();
  });
});
