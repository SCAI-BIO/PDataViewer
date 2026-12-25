import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";

import { useExplorationParams } from "@/hooks/useExplorationParams";
import { cohortQueries, selectCohortColors } from "@/lib/queries/cohorts";

import { biomarkerQueries } from "../queries";
import type { BiomarkerDiagnosisOption, BiomarkerDistribution } from "../types";
import { parseDiagnosisOptions } from "../utils/diagnosis-options";

const EMPTY_NAMES: string[] = [];
const EMPTY_OPTIONS: BiomarkerDiagnosisOption[] = [];
const EMPTY_COLORS: Readonly<Record<string, string>> = {};

interface MeasurementError {
  readonly label: string;
  readonly message: string;
}

export function useBiomarkers() {
  const { params, updateParams } = useExplorationParams();

  const biomarkersQuery = useQuery(biomarkerQueries.biomarkers());
  const availableBiomarkers = biomarkersQuery.data ?? EMPTY_NAMES;
  const requestedBiomarker = params.get("biomarker") ?? "";
  const selectedBiomarker = availableBiomarkers.includes(requestedBiomarker)
    ? requestedBiomarker
    : "";

  const cohortsQuery = useQuery(biomarkerQueries.cohorts(selectedBiomarker));

  const diagnosesQuery = useQuery(
    biomarkerQueries.diagnoses(selectedBiomarker),
  );

  const metadataQuery = useQuery({
    ...cohortQueries.metadata(),
    select: selectCohortColors,
  });

  const availableDiagnosisOptions = useMemo(() => {
    if (!cohortsQuery.data || !diagnosesQuery.data) {
      return EMPTY_OPTIONS;
    }

    return parseDiagnosisOptions(diagnosesQuery.data, cohortsQuery.data);
  }, [cohortsQuery.data, diagnosesQuery.data]);

  const availableDiagnosisLabels = useMemo(
    () => availableDiagnosisOptions.map((option) => option.label),
    [availableDiagnosisOptions],
  );

  const selectedGroups = useMemo(() => {
    const optionsByLabel = new Map(
      availableDiagnosisOptions.map((option) => [option.label, option]),
    );

    return [...new Set(params.getAll("diagnosis"))].flatMap((label) => {
      const option = optionsByLabel.get(label);
      return option ? [option] : [];
    });
  }, [availableDiagnosisOptions, params]);
  const selectedDiagnosisLabels = selectedGroups.map((group) => group.label);

  const measurementQueries = useQueries({
    queries: selectedGroups.map(({ cohort, diagnosis }) =>
      biomarkerQueries.measurements({
        biomarker: selectedBiomarker,
        cohort,
        diagnosis,
      }),
    ),
  });

  const distributions: BiomarkerDistribution[] = [];
  const failedGroups: MeasurementError[] = [];
  const unavailableGroups: string[] = [];

  for (const [index, result] of measurementQueries.entries()) {
    const group = selectedGroups[index];
    if (!group) continue;

    if (result.isError) {
      failedGroups.push({
        label: group.label,
        message: result.error.message,
      });
    }

    if (result.data !== undefined) {
      if (result.data.some(Number.isFinite)) {
        distributions.push({
          label: group.label,
          cohort: group.cohort,
          diagnosis: group.diagnosis,
          values: result.data,
        });
      } else {
        unavailableGroups.push(group.label);
      }
    }
  }

  function selectBiomarker(biomarker: string) {
    const normalized = biomarker.trim();
    if (normalized === selectedBiomarker) return;
    updateParams({ biomarker: normalized || null, diagnosis: null });
  }

  function updateSelectedDiagnosisLabels(next: string[]) {
    const available = new Set(availableDiagnosisLabels);

    const normalized = [
      ...new Set(next.filter((label) => available.has(label))),
    ];

    updateParams({ diagnosis: normalized }, { replace: true });
  }

  function retryFailedMeasurements() {
    for (const result of measurementQueries) {
      if (result.isError) {
        void result.refetch();
      }
    }
  }

  const isLoadingMeasurements = measurementQueries.some(
    (result) => result.isLoading,
  );

  const isFetchingMeasurements = measurementQueries.some(
    (result) => result.isFetching,
  );

  return {
    selectedBiomarker,
    selectedDiagnosisLabels,
    selectBiomarker,
    updateSelectedDiagnosisLabels,
    availableBiomarkers,
    availableDiagnosisOptions,
    availableDiagnosisLabels,
    distributions,
    cohortColors: metadataQuery.data ?? EMPTY_COLORS,
    isLoadingDiagnosisOptions:
      cohortsQuery.isLoading || diagnosesQuery.isLoading,
    isLoadingMeasurements,
    isFetchingMeasurements,
    failedGroups,
    unavailableGroups,
    biomarkersQuery,
    cohortsQuery,
    diagnosesQuery,
    metadataQuery,
    measurementQueries,
    retryFailedMeasurements,
  };
}
