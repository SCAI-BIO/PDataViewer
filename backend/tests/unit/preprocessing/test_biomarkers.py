import pandas as pd
import pytest

from pdataviewer.preprocessing import biomarkers


def test_load_numeric_variable_mappings_retains_rank_two(tmp_path):
    (tmp_path / "Clinical.csv").write_text(
        "Feature,Rank,Study A\nAge,2,age\nSex,1,sex\nParticipant ID,0,ID\nUnknown,invalid,unknown\n",
        encoding="utf-8",
    )

    result = biomarkers.load_numeric_variable_mappings(tmp_path)

    assert result["Feature"].tolist() == ["Age"]
    assert result["Study A"].tolist() == ["age"]


def test_load_baseline_cohorts_retains_baseline_visits(tmp_path):
    (tmp_path / "Study A.csv").write_text(
        "ID,Months,Diagnosis,age,empty_column\nA,0,PD,60,\nA,12,PD,61,\nB,0,HC,70,\nC,invalid,PD,65,\n",
        encoding="utf-8",
    )

    result = biomarkers.load_baseline_cohorts(tmp_path)

    assert set(result) == {"Study A"}

    cohort = result["Study A"]

    assert cohort.index.tolist() == ["A", "B"]
    assert cohort["age"].tolist() == [60, 70]
    assert "empty_column" not in cohort.columns


def test_load_baseline_cohorts_rejects_empty_directory(tmp_path):
    with pytest.raises(FileNotFoundError, match="No patient-level CSV files"):
        biomarkers.load_baseline_cohorts(tmp_path)


@pytest.mark.parametrize(
    ("contents", "missing_column"),
    [("ID,Months,age\nA,0,60\n", "Diagnosis"), ("ID,Diagnosis,age\nA,PD,60\n", "Months")],
)
def test_load_baseline_cohorts_requires_columns(tmp_path, contents, missing_column):
    (tmp_path / "Study A.csv").write_text(contents, encoding="utf-8")

    with pytest.raises(ValueError, match=missing_column):
        biomarkers.load_baseline_cohorts(tmp_path)


def test_extract_variables_excludes_missing_measurements_and_diagnoses():
    cohort_data = {
        "Study A": pd.DataFrame(
            {
                "ID": ["A", "B", "C", "D"],
                "Diagnosis": ["PD", "HC", None, "PD"],
                "age": [60, None, 70, 0],
                "alternate_age": [61, 65, 71, 50],
            }
        ),
        "Unmapped Study": pd.DataFrame({"Diagnosis": ["PD"], "age": [80]}),
    }

    mappings = pd.DataFrame(
        {
            "Feature": ["Age", "Unmapped variable", None, " "],
            "Study A": ["age, alternate_age", "missing_column", "age", "age"],
        }
    )

    result = biomarkers.extract_variables(cohort_data, mappings)

    assert result == {
        "Age": {"Study A": [{"measurement": 60, "diagnosis": "PD"}, {"measurement": 0, "diagnosis": "PD"}]}
    }


def test_extract_variables_requires_feature_column():
    mappings = pd.DataFrame({"Study A": ["age"]})

    with pytest.raises(ValueError, match="Feature"):
        biomarkers.extract_variables({}, mappings)


def test_write_variable_files_regenerates_identifiers_independently(tmp_path, monkeypatch):
    cohort_data = {
        "Study A": pd.DataFrame(
            {"ID": ["original-A", "original-B"], "Diagnosis": ["PD", "HC"], "age": [60, 70], "score": [10, 20]}
        ),
        "Study B": pd.DataFrame(
            {"ID": ["original-C", "original-D"], "Diagnosis": ["HC", "PD"], "age": [50, 80], "score": [30, 40]}
        ),
    }

    mappings = pd.DataFrame(
        {"Feature": ["Age", "Motor/Score"], "Study A": ["age", "score"], "Study B": ["age", "score"]}
    )
    extracted = biomarkers.extract_variables(cohort_data, mappings)
    shuffle_calls = 0

    def controlled_shuffle(_random, rows):
        nonlocal shuffle_calls
        shuffle_calls += 1

        if shuffle_calls == 2:
            rows.reverse()

    monkeypatch.setattr(biomarkers.secrets.SystemRandom, "shuffle", controlled_shuffle)
    biomarkers.write_variable_files(extracted, tmp_path)

    assert shuffle_calls == 2

    age = pd.read_csv(tmp_path / "Age.csv")
    score = pd.read_csv(tmp_path / "Motor-Score.csv")
    expected_columns = ["participantNumber", "cohort", "measurement", "diagnosis"]

    assert age.columns.tolist() == expected_columns
    assert score.columns.tolist() == expected_columns

    assert age.to_dict(orient="records") == [
        {"participantNumber": 0, "cohort": "Study A", "measurement": 60, "diagnosis": "PD"},
        {"participantNumber": 1, "cohort": "Study A", "measurement": 70, "diagnosis": "HC"},
        {"participantNumber": 0, "cohort": "Study B", "measurement": 50, "diagnosis": "HC"},
        {"participantNumber": 1, "cohort": "Study B", "measurement": 80, "diagnosis": "PD"},
    ]

    assert score.to_dict(orient="records") == [
        {"participantNumber": 0, "cohort": "Study B", "measurement": 40, "diagnosis": "PD"},
        {"participantNumber": 1, "cohort": "Study B", "measurement": 30, "diagnosis": "HC"},
        {"participantNumber": 0, "cohort": "Study A", "measurement": 20, "diagnosis": "HC"},
        {"participantNumber": 1, "cohort": "Study A", "measurement": 10, "diagnosis": "PD"},
    ]


def test_write_variable_files_skips_empty_variables(tmp_path):
    biomarkers.write_variable_files({"Age": {}, "Score": {"Study A": []}}, tmp_path)

    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(("first_variable", "second_variable"), [("A/B", "A:B"), ("Age", "age")])
def test_write_variable_files_rejects_filename_collisions(tmp_path, first_variable, second_variable):
    data: dict[str, list[biomarkers.MeasurementRecord]] = {"Study A": [{"measurement": 10, "diagnosis": "PD"}]}
    extracted: biomarkers.ExtractedVariables = {first_variable: data, second_variable: data}

    with pytest.raises(ValueError, match="same output filename"):
        biomarkers.write_variable_files(extracted, tmp_path)


@pytest.mark.parametrize(
    ("measurements", "diagnoses"), [([None, None], ["PD", "HC"]), ([60, 70], [None, None]), ([60, None], [None, "HC"])]
)
def test_extract_variables_skips_variables_without_valid_rows(measurements, diagnoses):
    cohort_data = {"Study A": pd.DataFrame({"age": measurements, "Diagnosis": diagnoses})}
    mappings = pd.DataFrame({"Feature": ["Age"], "Study A": ["age"]})

    assert biomarkers.extract_variables(cohort_data, mappings) == {}


def test_main_generates_processed_biomarker_files(tmp_path):
    cdm_directory = tmp_path / "cdm"
    patient_level_directory = tmp_path / "patient_level"
    cdm_directory.mkdir()
    patient_level_directory.mkdir()
    (cdm_directory / "Demographics.csv").write_text("Feature,Rank,Study A\nAge,2,age\nSex,1,sex\n", encoding="utf-8")

    (patient_level_directory / "Study A.csv").write_text(
        "ID,Months,Diagnosis,age,sex\nA,0,PD,60,1\nA,12,PD,61,1\nB,0,HC,70,0\n", encoding="utf-8"
    )

    biomarkers.main(tmp_path)
    output_directory = tmp_path / "processed" / "biomarker"

    assert output_directory.is_dir()
    assert {file.name for file in output_directory.iterdir()} == {"Age.csv"}

    result = pd.read_csv(output_directory / "Age.csv")

    assert sorted(result["participantNumber"].tolist()) == [0, 1]
    assert result["cohort"].tolist() == ["Study A", "Study A"]

    assert result.sort_values("measurement")[["measurement", "diagnosis"]].to_dict(orient="records") == [
        {"measurement": 60, "diagnosis": "PD"},
        {"measurement": 70, "diagnosis": "HC"},
    ]
