from typing import TypedDict


class ChordNode(TypedDict):
    name: str
    group: str


class ChordLink(TypedDict):
    source: ChordNode
    target: ChordNode


class ChordDiagramData(TypedDict):
    nodes: list[ChordNode]
    links: list[ChordLink]


class LongitudinalMeasurementRecord(TypedDict):
    id: int
    months: float
    variable: str
    patientCount: int
    totalPatientCount: int
    cohort: str


class CohortRanking(TypedDict):
    cohort: str
    found: str
    missing: list[str]
