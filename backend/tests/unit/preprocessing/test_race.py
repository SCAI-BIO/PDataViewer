import pandas as pd
import pytest

from pdataviewer.preprocessing import race


@pytest.fixture
def race_cdm_directory(tmp_path):
    cdm_directory = tmp_path / "cdm"
    cdm_directory.mkdir()

    dataframe = pd.DataFrame(
        {
            "Feature": [f"{race.RACE_FEATURE_PREFIX}{category}" for category in race.RACE_CATEGORIES],
            "Rank": [1] * len(race.RACE_CATEGORIES),
            **{
                cohort: [f"race_{index}" for index in range(len(race.RACE_CATEGORIES))] for cohort in race.RACE_COHORTS
            },
        }
    )

    dataframe.to_csv(cdm_directory / "Demographics.csv", index=False)
    return cdm_directory


@pytest.fixture
def race_data_directory(race_cdm_directory):
    data_directory = race_cdm_directory.parent
    patient_level_directory = data_directory / "patient_level"
    patient_level_directory.mkdir()

    for cohort in race.RACE_COHORTS:
        (patient_level_directory / f"{cohort}.csv").write_text(
            "ID,Months,race_0,race_1,race_2,race_3,race_4\n001,0,1,1,0,0,0\n002,0,0,1,0,0,0\n001,12,0,0,1,0,0\n",
            encoding="utf-8",
        )

    return data_directory


def test_load_race_mappings_resolves_all_cohorts_and_categories(race_cdm_directory):
    result = race.load_race_mappings(race_cdm_directory)

    assert set(result) == set(race.RACE_COHORTS)

    for cohort in race.RACE_COHORTS:
        assert result[cohort] == {category: f"race_{index}" for index, category in enumerate(race.RACE_CATEGORIES)}


def test_load_race_mappings_rejects_duplicate_features(race_cdm_directory):
    path = race_cdm_directory / "Demographics.csv"
    dataframe = pd.read_csv(path)
    dataframe = pd.concat([dataframe, dataframe.iloc[[0]]], ignore_index=True)
    dataframe.to_csv(path, index=False)

    with pytest.raises(ValueError, match="duplicate race features"):
        race.load_race_mappings(race_cdm_directory)


def test_load_race_mappings_rejects_missing_features(race_cdm_directory):
    path = race_cdm_directory / "Demographics.csv"
    dataframe = pd.read_csv(path)
    dataframe = dataframe.iloc[1:]
    dataframe.to_csv(path, index=False)

    with pytest.raises(ValueError, match="missing race features"):
        race.load_race_mappings(race_cdm_directory)


def test_load_race_mappings_requires_all_cohort_columns(race_cdm_directory):
    path = race_cdm_directory / "Demographics.csv"
    dataframe = pd.read_csv(path)
    dataframe = dataframe.drop(columns=["PPMI"])
    dataframe.to_csv(path, index=False)

    with pytest.raises(ValueError, match="missing required columns: PPMI"):
        race.load_race_mappings(race_cdm_directory)


@pytest.mark.parametrize("value", ["", "No total score."])
def test_load_race_mappings_rejects_missing_source_columns(race_cdm_directory, value):
    path = race_cdm_directory / "Demographics.csv"
    dataframe = pd.read_csv(path)
    dataframe.loc[0, "PPMI"] = value
    dataframe.to_csv(path, index=False)

    with pytest.raises(ValueError, match="Missing CDM race mappings for PPMI"):
        race.load_race_mappings(race_cdm_directory)


@pytest.mark.parametrize("index", [1, len(race.RACE_CATEGORIES) - 1])
def test_load_race_mappings_rejects_duplicate_source_columns(race_cdm_directory, index):
    path = race_cdm_directory / "Demographics.csv"
    dataframe = pd.read_csv(path)
    dataframe.loc[index, "PPMI"] = "race_0"
    dataframe.to_csv(path, index=False)

    with pytest.raises(ValueError, match="Duplicate source race columns mapped for PPMI"):
        race.load_race_mappings(race_cdm_directory)


def test_load_race_cohorts_retains_unique_baseline_participants(race_data_directory):
    patient_level_directory = race_data_directory / "patient_level"

    (patient_level_directory / "PPMI.csv").write_text(
        "ID,Months,race_0\n 001 ,0,1\n001,0,0\n002,0,0\n001,12,0\n,0,1\n   ,0,1\n003,invalid,1\n", encoding="utf-8"
    )

    result = race.load_race_cohorts(patient_level_directory)

    assert set(result) == set(race.RACE_COHORTS)

    ppmi = result["PPMI"]

    assert ppmi["ID"].tolist() == ["001", "002"]
    assert ppmi["race_0"].tolist() == [1, 0]

    for cohort in race.RACE_COHORTS:
        assert result[cohort]["ID"].tolist() == ["001", "002"]


def test_load_race_cohorts_rejects_missing_files(tmp_path):
    with pytest.raises(FileNotFoundError, match="Race source file not found"):
        race.load_race_cohorts(tmp_path)


@pytest.mark.parametrize(
    ("contents", "missing_column"), [("Months,race_0\n0,1\n", "ID"), ("ID,race_0\n001,1\n", "Months")]
)
def test_load_race_cohorts_requires_columns(race_data_directory, contents, missing_column):
    patient_level_directory = race_data_directory / "patient_level"
    (patient_level_directory / "PPMI.csv").write_text(contents, encoding="utf-8")

    with pytest.raises(ValueError, match=missing_column):
        race.load_race_cohorts(patient_level_directory)


@pytest.mark.parametrize("contents", ["ID,Months,race_0\n001,12,1\n", "ID,Months,race_0\n,0,1\n"])
def test_load_race_cohorts_rejects_empty_baseline(race_data_directory, contents):
    patient_level_directory = race_data_directory / "patient_level"
    (patient_level_directory / "PPMI.csv").write_text(contents, encoding="utf-8")

    with pytest.raises(ValueError, match="No valid baseline participants"):
        race.load_race_cohorts(patient_level_directory)


def test_extract_race_counts_preserves_multiple_selections():
    cohorts = {"PPMI": pd.DataFrame({"white": [1, 1, 0], "asian": [1, 0, 1]})}
    mappings = {"PPMI": {"White": "white", "Asian": "asian"}}
    result = race.extract_race_counts(cohorts, mappings)

    assert result.columns.tolist() == list(race.OUTPUT_COLUMNS)

    assert result.to_dict(orient="records") == [
        {
            "cohort": "PPMI",
            "race": "White",
            "selected_count": 2,
            "valid_count": 3,
            "unknown_count": 0,
            "missing_count": 0,
        },
        {
            "cohort": "PPMI",
            "race": "Asian",
            "selected_count": 2,
            "valid_count": 3,
            "unknown_count": 0,
            "missing_count": 0,
        },
    ]


@pytest.mark.parametrize("cohort", ["SPARX", "PostCEPT"])
def test_extract_race_counts_handles_unknown_and_missing_responses(cohort):
    cohorts = {cohort: pd.DataFrame({"white": ["1", "0", "2", None, " "]})}
    mappings = {cohort: {"White": "white"}}
    result = race.extract_race_counts(cohorts, mappings)

    assert result.to_dict(orient="records") == [
        {
            "cohort": cohort,
            "race": "White",
            "selected_count": 1,
            "valid_count": 4,
            "unknown_count": 1,
            "missing_count": 0,
        }
    ]


@pytest.mark.parametrize(
    ("cohort", "value"), [("PPMI", 2), ("BIOFIND", 2), ("Fox Insight", 2), ("SPARX", 3), ("PostCEPT", "invalid")]
)
def test_extract_race_counts_rejects_invalid_responses(cohort, value):
    cohorts = {cohort: pd.DataFrame({"white": [value]})}
    mappings = {cohort: {"White": "white"}}

    with pytest.raises(ValueError, match="invalid responses"):
        race.extract_race_counts(cohorts, mappings)


def test_extract_race_counts_requires_mapped_columns():
    cohorts = {"PPMI": pd.DataFrame({"other_column": [1]})}
    mappings = {"PPMI": {"White": "white"}}

    with pytest.raises(ValueError, match="missing required columns: white"):
        race.extract_race_counts(cohorts, mappings)


def test_extract_race_counts_handles_empty_mappings():
    result = race.extract_race_counts({}, {})

    assert result.empty
    assert result.columns.tolist() == list(race.OUTPUT_COLUMNS)


def test_main_generates_processed_race_counts(race_data_directory):
    race.main(race_data_directory)
    output_directory = race_data_directory / "processed" / "race"

    assert output_directory.is_dir()
    assert {file.name for file in output_directory.iterdir()} == {"race_counts.csv"}

    result = pd.read_csv(output_directory / "race_counts.csv")

    assert result.columns.tolist() == list(race.OUTPUT_COLUMNS)

    expected = [
        {
            "cohort": cohort,
            "race": category,
            "selected_count": selected_count,
            "valid_count": 2,
            "unknown_count": 0,
            "missing_count": 0,
        }
        for cohort in race.RACE_COHORTS
        for category, selected_count in zip(race.RACE_CATEGORIES, [1, 2, 0, 0, 0], strict=True)
    ]

    assert result.to_dict(orient="records") == expected
