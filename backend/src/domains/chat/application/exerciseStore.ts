/** An exercise with its solution and hidden tests, which only leave the server once revealed. */
export interface ExerciseRecord<Exercise, Grade> {
  challenge: Exercise;
  attempts: number;
  passed: boolean;
  solutionRevealed: boolean;
  lastGrade?: Grade | undefined;
}

export interface ExerciseSnapshot<Exercise, Grade> {
  version: 1;
  ownerId: string;
  conversationId: string;
  records: ExerciseRecord<Exercise, Grade>[];
  latestChallengeId?: string | undefined;
  answeredChallengeId?: string | undefined;
  updatedAt: number;
}

export interface ExerciseGrade {
  passed: boolean;
  solutionRevealed: boolean;
  attemptNumber: number;
}

/**
 * The /coding, /debug or /sql exercises of one conversation. It never holds anybody else's, so an
 * ID that it doesn't know is simply not found.
 */
export class ExerciseStore<Exercise extends { id: string }, Grade extends ExerciseGrade> {
  private readonly records = new Map<string, ExerciseRecord<Exercise, Grade>>();
  private latestId: string | undefined;
  private answeredId: string | undefined;

  /** The exercise that was set last. */
  get latest(): ExerciseRecord<Exercise, Grade> | undefined {
    return this.latestId === undefined ? undefined : this.records.get(this.latestId);
  }

  /** The one the learner works on: they can go back to an earlier exercise. */
  get current(): ExerciseRecord<Exercise, Grade> | undefined {
    const answered = this.answeredId === undefined ? undefined : this.records.get(this.answeredId);
    return answered ?? this.latest;
  }

  add(challenge: Exercise): ExerciseRecord<Exercise, Grade> {
    const record = { challenge, attempts: 0, passed: false, solutionRevealed: false };
    this.records.set(challenge.id, record);
    this.latestId = challenge.id;
    this.answeredId = undefined;
    return record;
  }

  find(challengeId: string): ExerciseRecord<Exercise, Grade> | undefined {
    return this.records.get(challengeId);
  }

  /** Keeps the result of an attempt with its exercise. Whoever passes gets to see the solution. */
  recordGrade(challengeId: string, grade: Grade): void {
    const record = this.records.get(challengeId);
    if (!record) return;
    record.attempts = grade.attemptNumber;
    record.passed ||= grade.passed;
    record.solutionRevealed ||= grade.solutionRevealed;
    record.lastGrade = grade;
    this.answeredId = challengeId;
  }

  reveal(challengeId: string): ExerciseRecord<Exercise, Grade> | undefined {
    const record = this.records.get(challengeId);
    if (record) record.solutionRevealed = true;
    return record;
  }

  snapshot(ownerId: string, conversationId: string): ExerciseSnapshot<Exercise, Grade> | null {
    if (this.records.size === 0) return null;
    return {
      version: 1,
      ownerId,
      conversationId,
      records: [...this.records.values()],
      latestChallengeId: this.latestId,
      answeredChallengeId: this.answeredId,
      updatedAt: Date.now(),
    };
  }

  restore(snapshot: ExerciseSnapshot<Exercise, Grade>): void {
    for (const record of snapshot.records) this.records.set(record.challenge.id, record);
    this.latestId = snapshot.latestChallengeId ?? snapshot.records.at(-1)?.challenge.id;
    this.answeredId = snapshot.answeredChallengeId;
  }
}
