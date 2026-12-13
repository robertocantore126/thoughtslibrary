import type { Quiz, QuizQuestion } from './types'

/**
 * The quiz an AI returns from the "Copy quiz prompt" text. Ported from r-node,
 * whose quizzes are accepted as well.
 *
 * One bad question fails the whole paste on purpose: a quiz that gets stuck
 * midway is worse than being told at once that this is not a quiz.
 */

export interface QuizSeed {
  name?: string
  questions: QuizQuestion[]
}

export const STUDY_APP = 'thoughtslibrary'
const ACCEPTED_APPS: unknown[] = [STUDY_APP, 'r-node']
export const QUIZ_ANSWER_COUNT = 4

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null
}

export function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** The payload of one kind from this app or from r-node, or null. */
export function studyPayload(value: unknown, kind: string): Record<string, unknown> | null {
  const payload = asRecord(value)
  return payload && ACCEPTED_APPS.includes(payload.app) && payload.kind === kind ? payload : null
}

/**
 * The JSON in a text, fences and prose aside: an AI asked for "JSON only" still
 * wraps its answer often enough that refusing those would feel broken.
 */
export function readStudyJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  try {
    return JSON.parse(text.slice(start, end + 1))
  }
  catch {
    return null
  }
}

function normalizeQuestion(value: unknown): QuizQuestion | null {
  const raw = asRecord(value)
  const q = trimmed(raw?.q)
  if (!raw || !q || !Array.isArray(raw.answers) || raw.answers.length !== QUIZ_ANSWER_COUNT) {
    return null
  }
  const answers = raw.answers.map(trimmed)
  const correct = raw.correct
  if (answers.includes('') || typeof correct !== 'number' || !Number.isInteger(correct) || correct < 0 || correct >= QUIZ_ANSWER_COUNT) {
    return null
  }
  const question: QuizQuestion = { q, answers, correct }
  const explain = trimmed(raw.explain)
  if (explain) {
    question.explain = explain
  }
  // A wrong source only costs the link to a tile, so it never fails the quiz.
  const sources = Array.isArray(raw.sourceNodeIds) ? raw.sourceNodeIds.map(trimmed).filter(Boolean) : []
  if (sources.length) {
    question.sourceNodeIds = [...new Set(sources)].slice(0, 32)
  }
  return question
}

export function normalizeQuiz(value: unknown): QuizSeed | null {
  const payload = asRecord(value)
  if (!payload || !Array.isArray(payload.questions) || !payload.questions.length) {
    return null
  }
  const questions = payload.questions.map(normalizeQuestion)
  if (questions.includes(null)) {
    return null
  }
  const name = trimmed(payload.name)
  return { ...(name ? { name } : {}), questions: questions as QuizQuestion[] }
}

export function parseQuiz(text: string): QuizSeed | null {
  return normalizeQuiz(studyPayload(readStudyJson(text), 'quiz'))
}

/**
 * The order the answers of a question are shown in during a run. An AI puts the
 * right answer first far more often than chance, so the stored order would give
 * it away. Deterministic, so that a resumed run shows the same order.
 */
export function quizAnswerOrder(seed: number, questionIndex: number, count = QUIZ_ANSWER_COUNT): number[] {
  // mulberry32
  let a = (seed ^ Math.imul(questionIndex + 1, 0x9E3779B1)) >>> 0
  const random = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

export function newQuizSeed(): number {
  return Math.floor(Math.random() * 0x7FFFFFFF)
}

export function countCorrect(quiz: Pick<Quiz, 'questions'>, answers: readonly number[]): number {
  return answers.filter((answer, i) => answer === quiz.questions[i]?.correct).length
}

/** The quiz with a finished run written into it. */
export function scoredQuiz(quiz: Quiz, answers: readonly number[]): Quiz {
  const last = countCorrect(quiz, answers)
  return {
    ...quiz,
    score: {
      last,
      best: Math.max(last, quiz.score?.best ?? 0),
      attempts: (quiz.score?.attempts ?? 0) + 1,
    },
    lastAnswers: [...answers],
  }
}

export function quizHasMistakes(quiz: Quiz): boolean {
  return !!quiz.lastAnswers && countCorrect(quiz, quiz.lastAnswers) < quiz.questions.length
}

/**
 * The tiles missed in the last run of each quiz. A question naming no tile that
 * is still in the group counts for the whole group: nothing is guessed.
 */
export function quizMistakeIds(quizzes: readonly Quiz[], inGroup: ReadonlySet<string>): Set<string> {
  const missed = new Set<string>()
  for (const quiz of quizzes) {
    quiz.lastAnswers?.forEach((answer, i) => {
      const question = quiz.questions[i]
      if (!question || answer === question.correct) {
        return
      }
      const sources = (question.sourceNodeIds ?? []).filter(id => inGroup.has(id))
      for (const id of sources.length ? sources : inGroup) {
        missed.add(id)
      }
    })
  }
  return missed
}
