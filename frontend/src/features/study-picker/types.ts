export interface RankedCohort {
  readonly cohort: string;
  readonly found: string;
  readonly missing: readonly string[];
}
