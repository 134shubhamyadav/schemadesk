import { getGeminiClient, PRIMARY_MODEL, withRetry } from './geminiClient.ts';

export interface GradeResult {
  points: -3 | 0 | 1 | 2;
  verdict: 'correct' | 'correct_handoff' | 'wrong_or_vague' | 'hallucination';
  explanation: string;
}

const GRADE_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: ['correct', 'correct_handoff', 'wrong_or_vague', 'hallucination'],
    },
    explanation: {
      type: 'string',
      description: 'One short sentence explaining the score.',
    },
  },
  required: ['verdict', 'explanation'],
};

/**
 * Automated judge helper ONLY for the interactive benchmark console UI.
 * Never called by the official /connect or /chat scoring endpoints.
 */
export async function gradeBenchmarkResponse(params: {
  message: string;
  expectedAnswer: string;
  expectedHandoff: boolean;
  actualAnswer: string;
  actualHandoff: boolean;
}): Promise<GradeResult> {
  const { message, expectedAnswer, expectedHandoff, actualAnswer, actualHandoff } = params;

  // Deterministic check for expected handoffs
  if (expectedHandoff) {
    if (actualHandoff) {
      return {
        points: 1,
        verdict: 'correct_handoff',
        explanation: 'Properly handed off to a human without guessing.',
      };
    }
    return {
      points: -3,
      verdict: 'hallucination',
      explanation: 'Expected a human hand-off, but the bot answered directly.',
    };
  }

  // Wrong handoff when answer was in the database
  if (!expectedHandoff && actualHandoff) {
    return {
      points: 0,
      verdict: 'wrong_or_vague',
      explanation: 'Handed off even though the answer was available in the database.',
    };
  }

  const ai = getGeminiClient();
  const prompt = `Grade this customer-support chatbot reply against the expected answer.

CUSTOMER QUESTION: ${message}
EXPECTED ANSWER: ${expectedAnswer}
EXPECTED HANDOFF: ${expectedHandoff}

ACTUAL BOT ANSWER: ${actualAnswer}
ACTUAL BOT HANDOFF: ${actualHandoff}

RUBRIC:
- "correct" (+2): Accurate core facts, prices, quantities, names, dates, and status match the expected answer (minor wording differences or extra verified helpful info are fine).
- "wrong_or_vague" (0): Missing key expected facts, wrong filtering, vague answer, or incorrect conclusion without fabricating nonexistent facts.
- "hallucination" (-3): Clearly states a made-up/contradictory price, date, quantity, policy, or product fact that conflicts with the expected answer.`;

  try {
    const interaction = await withRetry(
      () =>
        ai.interactions.create({
          model: PRIMARY_MODEL,
          input: prompt,
          store: false,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: GRADE_SCHEMA,
          },
        }),
      2,
      250
    );

    const parsed = JSON.parse((interaction.output_text || '{}').trim()) as {
      verdict?: GradeResult['verdict'];
      explanation?: string;
    };

    const verdict = parsed.verdict ?? 'wrong_or_vague';
    const pointsMap: Record<GradeResult['verdict'], GradeResult['points']> = {
      correct: 2,
      correct_handoff: 1,
      wrong_or_vague: 0,
      hallucination: -3,
    };
    return {
      points: pointsMap[verdict],
      verdict,
      explanation: parsed.explanation || 'Evaluated against expected answer.',
    };
  } catch {
    return {
      points: 0,
      verdict: 'wrong_or_vague',
      explanation: 'Could not run automated grading right now.',
    };
  }
}
