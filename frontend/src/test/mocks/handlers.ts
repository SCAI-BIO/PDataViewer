import { http, HttpResponse } from "msw";

import type { LongitudinalData } from "@/features/longitudinal/types";
import type { ChordDiagramData } from "@/features/mappings/types";
import type { RaceDistributionData } from "@/features/races/types";
import type { RankedCohort } from "@/features/study-picker/types";
import type { Metadata } from "@/lib/api/cohorts";

export const TEST_API_URL = "http://pdataviewer.example.test/api";

export const mockCohorts = ["Study A", "Study B"];

export const mockMetadata = {
  "Study A": {
    participants: 100,
    controlParticipants: 30,
    prodromalParticipants: 10,
    pdParticipants: 60,
    longitudinalParticipants: 80,
    longitudinalDataAvailable: true,
    followUpInterval: "12 months",
    location: "Germany",
    doi: "10.0000/study-a",
    link: "https://example.test/study-a",
    color: "#2563eb",
  },
  "Study B": {
    participants: 50,
    controlParticipants: 20,
    prodromalParticipants: 0,
    pdParticipants: 30,
    longitudinalParticipants: 40,
    longitudinalDataAvailable: true,
    followUpInterval: "6 months",
    location: "United Kingdom",
    doi: null,
    link: null,
    color: "#059669",
  },
} satisfies Metadata;

export const mockVariables = ["Age", "Motor score"];
export const mockModalities = ["Clinical", "Demographics"];
export const mockBiomarkers = ["Age", "Motor score"];

const biomarkerGroups = [
  {
    biomarker: "Age",
    cohort: "Study A",
    diagnosis: "HC",
    values: [50, 55, 60],
  },
  {
    biomarker: "Age",
    cohort: "Study A",
    diagnosis: "PD",
    values: [65, 70, 75],
  },
  {
    biomarker: "Age",
    cohort: "Study B",
    diagnosis: "PD",
    values: [60, 65, 70],
  },
  {
    biomarker: "Motor score",
    cohort: "Study A",
    diagnosis: "PD",
    values: [10, 20, 30],
  },
];

export const mockLongitudinalVariables = ["Age", "Study Visit"];

export const mockLongitudinalData = [
  {
    months: 0,
    cohort: "Study A",
    patientCount: 80,
    totalPatientCount: 100,
  },
  {
    months: 12,
    cohort: "Study A",
    patientCount: 60,
    totalPatientCount: 100,
  },
  {
    months: 0,
    cohort: "Study B",
    patientCount: 40,
    totalPatientCount: 50,
  },
  {
    months: 6,
    cohort: "Study B",
    patientCount: 30,
    totalPatientCount: 50,
  },
] satisfies LongitudinalData[];

export const mockChordData = {
  nodes: [
    { name: "Age", group: "Study A" },
    { name: "Enrollment age", group: "Study B" },
  ],
  links: [
    {
      source: { name: "Age", group: "Study A" },
      target: { name: "Enrollment age", group: "Study B" },
    },
  ],
} satisfies ChordDiagramData;

export const mockRaceDistribution = [
  {
    name: "White",
    value: 95,
    validCount: 135,
    unknownCount: 8,
    missingCount: 7,
  },
  {
    name: "Asian",
    value: 30,
    validCount: 135,
    unknownCount: 8,
    missingCount: 7,
  },
] satisfies RaceDistributionData[];

const studyARaceDistribution = [
  {
    name: "White",
    value: 60,
    validCount: 90,
    unknownCount: 5,
    missingCount: 5,
  },
  {
    name: "Asian",
    value: 20,
    validCount: 90,
    unknownCount: 5,
    missingCount: 5,
  },
] satisfies RaceDistributionData[];

const studyBRaceDistribution = [
  {
    name: "White",
    value: 35,
    validCount: 45,
    unknownCount: 3,
    missingCount: 2,
  },
  {
    name: "Asian",
    value: 10,
    validCount: 45,
    unknownCount: 3,
    missingCount: 2,
  },
] satisfies RaceDistributionData[];

export const mockRankings = [
  {
    cohort: "Study A",
    found: "2/2 (100.0%)",
    missing: [],
  },
  {
    cohort: "Study B",
    found: "1/2 (50.0%)",
    missing: ["Motor score"],
  },
] satisfies RankedCohort[];

export const handlers = [
  // Cohorts

  http.get(`${TEST_API_URL}/cohorts/`, () => {
    return HttpResponse.json(mockCohorts);
  }),

  http.get(`${TEST_API_URL}/cohorts/metadata`, () => {
    return HttpResponse.json(mockMetadata);
  }),

  // Common data model

  http.get(`${TEST_API_URL}/cdm/variables`, () => {
    return HttpResponse.json(mockVariables);
  }),

  http.get(`${TEST_API_URL}/cdm/modalities`, () => {
    return HttpResponse.json(mockModalities);
  }),

  // Biomarkers

  http.get(`${TEST_API_URL}/biomarkers/`, () => {
    return HttpResponse.json(mockBiomarkers);
  }),

  http.get(`${TEST_API_URL}/biomarkers/cohorts`, ({ request }) => {
    const biomarker = new URL(request.url).searchParams.get("biomarker");

    const cohorts = [
      ...new Set(
        biomarkerGroups
          .filter((group) => group.biomarker === biomarker)
          .map((group) => group.cohort),
      ),
    ];

    return HttpResponse.json(cohorts);
  }),

  http.get(`${TEST_API_URL}/biomarkers/diagnoses`, ({ request }) => {
    const biomarker = new URL(request.url).searchParams.get("biomarker");

    const options = mockCohorts.flatMap((cohort) => {
      const groups = biomarkerGroups.filter(
        (group) => group.biomarker === biomarker && group.cohort === cohort,
      );

      const labels = groups.map(
        (group) => `${cohort} (${group.diagnosis} Group)`,
      );

      if (groups.length > 1) {
        labels.push(`${cohort} (Complete)`);
      }

      return labels;
    });

    return HttpResponse.json(options);
  }),

  http.get(
    `${TEST_API_URL}/biomarkers/cohorts/:cohort/diagnoses/:diagnosis`,
    ({ request, params }) => {
      const biomarker = new URL(request.url).searchParams.get("biomarker");

      const values = biomarkerGroups
        .filter(
          (group) =>
            group.biomarker === biomarker &&
            group.cohort === params.cohort &&
            (params.diagnosis === "Complete" ||
              group.diagnosis === params.diagnosis),
        )
        .flatMap((group) => group.values);

      return HttpResponse.json(values);
    },
  ),

  // Longitudinal

  http.get(`${TEST_API_URL}/longitudinal/`, () => {
    return HttpResponse.json(mockLongitudinalVariables);
  }),

  http.get(`${TEST_API_URL}/longitudinal/:variable`, ({ params }) => {
    const available =
      typeof params.variable === "string" &&
      mockLongitudinalVariables.includes(params.variable);

    return HttpResponse.json(available ? mockLongitudinalData : []);
  }),

  http.get(`${TEST_API_URL}/longitudinal/:variable/:cohort`, ({ params }) => {
    const available =
      typeof params.variable === "string" &&
      mockLongitudinalVariables.includes(params.variable);

    const data = available
      ? mockLongitudinalData.filter((row) => row.cohort === params.cohort)
      : [];

    return HttpResponse.json(data);
  }),

  // Mappings

  http.get(`${TEST_API_URL}/visualization/chords/`, ({ request }) => {
    const modality = new URL(request.url).searchParams.get("modality");

    return HttpResponse.json(
      modality === "Demographics" ? mockChordData : { nodes: [], links: [] },
    );
  }),

  // Race distribution

  http.get(`${TEST_API_URL}/races/cohorts`, () => {
    return HttpResponse.json(mockCohorts);
  }),

  http.get(`${TEST_API_URL}/races/distribution`, ({ request }) => {
    const cohorts = new URL(request.url).searchParams.getAll("cohorts");

    const includesStudyA = cohorts.includes("Study A");
    const includesStudyB = cohorts.includes("Study B");

    if (cohorts.length === 0 || (includesStudyA && includesStudyB)) {
      return HttpResponse.json(mockRaceDistribution);
    }

    if (includesStudyA) {
      return HttpResponse.json(studyARaceDistribution);
    }

    if (includesStudyB) {
      return HttpResponse.json(studyBRaceDistribution);
    }

    return HttpResponse.json([]);
  }),

  // Study Picker

  http.get(`${TEST_API_URL}/study-picker/variables`, () => {
    return HttpResponse.json(mockVariables);
  }),

  http.post(`${TEST_API_URL}/study-picker/rank`, async ({ request }) => {
    const body: unknown = await request.json();

    switch (JSON.stringify(body)) {
      case '["Age","Motor score"]':
      case '["Motor score","Age"]':
        return HttpResponse.json(mockRankings);

      case '["Age"]':
        return HttpResponse.json([
          {
            cohort: "Study A",
            found: "1/1 (100.0%)",
            missing: [],
          },
          {
            cohort: "Study B",
            found: "1/1 (100.0%)",
            missing: [],
          },
        ] satisfies RankedCohort[]);

      case '["Motor score"]':
        return HttpResponse.json([
          {
            cohort: "Study A",
            found: "1/1 (100.0%)",
            missing: [],
          },
        ] satisfies RankedCohort[]);

      default:
        return HttpResponse.json(
          { detail: "Unsupported variable selection in test fixture." },
          { status: 422 },
        );
    }
  }),
];
