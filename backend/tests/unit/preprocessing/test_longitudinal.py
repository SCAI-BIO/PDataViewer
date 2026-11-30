import pandas as pd
import pytest

from pdataviewer.preprocessing import longitudinal


def test_load_longitudinal_variable_mappings_excludes_ignored_ranks(tmp_path):
    (tmp_path / "Clinical.csv").write_text(
        "Feature,Rank,Study A\nAge,2,age\nSex,1,sex\nParticipant ID,0,ID\nUnknown,invalid,unknown\nMissing,,missing\n",
        encoding="utf-8",
    )

    result = longitudinal.load_longitudinal_variable_mappings(tmp_path)

    assert result["Feature"].tolist() == ["Age", "Sex"]
    assert result["Study A"].tolist() == ["age", "sex"]


def test_load_participant_data_retains_all_visits(tmp_path):
    (tmp_path / "Study A.csv").write_text("ID,Months,age,empty_column\nA,0,60,\nA,12,61,\nB,0,70,\n", encoding="utf-8")
    (tmp_path / "Study B.csv").write_text("ID,Months,age\nC,0,50\n", encoding="utf-8")
    result = longitudinal.load_participant_data(tmp_path)

    assert set(result) == {"Study A", "Study B"}
    assert result["Study A"]["Months"].tolist() == [0, 12, 0]
    assert result["Study A"]["ID"].tolist() == ["A", "A", "B"]
    assert "empty_column" not in result["Study A"].columns
    assert result["Study B"]["age"].tolist() == [50]


def test_load_participant_data_rejects_empty_directory(tmp_path):
    with pytest.raises(FileNotFoundError, match="No patient-level CSV files"):
        longitudinal.load_participant_data(tmp_path)


@pytest.mark.parametrize(("contents", "missing_column"), [("Months,age\n0,60\n", "ID"), ("ID,age\nA,60\n", "Months")])
def test_load_participant_data_requires_columns(tmp_path, contents, missing_column):
    (tmp_path / "Study A.csv").write_text(contents, encoding="utf-8")

    with pytest.raises(ValueError, match=missing_column):
        longitudinal.load_participant_data(tmp_path)


def test_extract_longitudinal_variables_counts_unique_participants_per_visit():
    participant_data = {
        "Study A": pd.DataFrame(
            {
                "ID": ["A", "B", "C", "A", "A", "B", None, "A"],
                "Months": [0, 0, 0, 12, 12, 12, 12, "invalid"],
                "score": [15, 20, None, 17, 17, None, 40, 50],
            }
        )
    }

    cdm = pd.DataFrame({"Feature": ["Score"], "Study A": ["score"]})
    result = longitudinal.extract_longitudinal_variables(cdm, participant_data)["Score"]

    assert result.to_dict(orient="records") == [
        {"months": 0, "patientCount": 2, "totalPatientCount": 3, "cohort": "Study A"},
        {"months": 12, "patientCount": 1, "totalPatientCount": 3, "cohort": "Study A"},
    ]


def test_extract_longitudinal_variables_combines_multiple_mapped_columns():
    participant_data = {
        "Study A": pd.DataFrame(
            {
                "ID": ["A", "B", "C", "D"],
                "Months": [0, 0, 0, 0],
                "score_a": [10, None, 30, None],
                "score_b": [None, 20, 35, None],
                "ignored_score": [None, None, None, 40],
            }
        )
    }

    cdm = pd.DataFrame(
        {
            "Feature": ["Score", "Score", "Score", "Score", "Score", None, " "],
            "Study A": ["score_a, ignored_score", "score_b", "score_a", "missing_column", None, "score_a", "score_b"],
        }
    )

    result = longitudinal.extract_longitudinal_variables(cdm, participant_data)

    assert set(result) == {"Score"}

    assert result["Score"].to_dict(orient="records") == [
        {"months": 0, "patientCount": 3, "totalPatientCount": 4, "cohort": "Study A"}
    ]


def test_extract_longitudinal_variables_calculates_cohort_specific_denominators():
    participant_data = {
        "Study A": pd.DataFrame({"ID": ["A", "B"], "Months": [0, 0], "age": [60, None]}),
        "Study B": pd.DataFrame({"ID": ["A", "B", "C"], "Months": [0, 0, 0], "age": [50, 70, 80]}),
        "Unmapped Study": pd.DataFrame({"ID": ["A"], "Months": [0], "age": [90]}),
    }

    cdm = pd.DataFrame({"Feature": ["Age"], "Study A": ["age"], "Study B": ["age"]})
    result = longitudinal.extract_longitudinal_variables(cdm, participant_data)["Age"]

    assert result.to_dict(orient="records") == [
        {"months": 0, "patientCount": 1, "totalPatientCount": 2, "cohort": "Study A"},
        {"months": 0, "patientCount": 3, "totalPatientCount": 3, "cohort": "Study B"},
    ]


def test_extract_longitudinal_variables_handles_empty_results():
    participant_data = {"Study A": pd.DataFrame({"ID": ["A", "B"], "Months": [0, 12], "age": [None, None]})}
    cdm = pd.DataFrame({"Feature": ["Age", "Score"], "Study A": ["age", "missing_column"]})
    result = longitudinal.extract_longitudinal_variables(cdm, participant_data)

    assert set(result) == {"Age", "Score"}
    assert result["Age"].empty
    assert result["Score"].empty
    assert result["Age"].columns.tolist() == longitudinal.LONGITUDINAL_COLUMNS
    assert result["Score"].columns.tolist() == longitudinal.LONGITUDINAL_COLUMNS


def test_extract_longitudinal_variables_requires_feature_column():
    cdm = pd.DataFrame({"Study A": ["age"]})

    with pytest.raises(ValueError, match="Feature"):
        longitudinal.extract_longitudinal_variables(cdm, {})


@pytest.mark.parametrize("missing_column", ["ID", "Months"])
def test_extract_longitudinal_variables_requires_participant_columns(missing_column):
    cohort = pd.DataFrame({"ID": ["A"], "Months": [0], "age": [60]}).drop(columns=[missing_column])
    cdm = pd.DataFrame({"Feature": ["Age"], "Study A": ["age"]})

    with pytest.raises(ValueError, match=missing_column):
        longitudinal.extract_longitudinal_variables(cdm, {"Study A": cohort})


def test_write_longitudinal_files_skips_empty_variables(tmp_path):
    variables: longitudinal.LongitudinalVariables = {"Age": pd.DataFrame(columns=longitudinal.LONGITUDINAL_COLUMNS)}
    longitudinal.write_longitudinal_files(variables, tmp_path)

    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(("first_variable", "second_variable"), [("A/B", "A:B"), ("Age", "age")])
def test_write_longitudinal_files_rejects_filename_collisions(tmp_path, first_variable, second_variable):
    dataframe = pd.DataFrame({"months": [0], "patientCount": [2], "totalPatientCount": [3], "cohort": ["Study A"]})
    variables: longitudinal.LongitudinalVariables = {first_variable: dataframe, second_variable: dataframe}

    with pytest.raises(ValueError, match="same output filename"):
        longitudinal.write_longitudinal_files(variables, tmp_path)


def test_main_generates_processed_longitudinal_files(tmp_path):
    cdm_directory = tmp_path / "cdm"
    patient_level_directory = tmp_path / "patient_level"
    cdm_directory.mkdir()
    patient_level_directory.mkdir()

    (cdm_directory / "Clinical.csv").write_text(
        "Feature,Rank,Study A\nMotor/Score,2,score\nParticipant ID,0,ID\n", encoding="utf-8"
    )

    (patient_level_directory / "Study A.csv").write_text(
        "ID,Months,score\nA,0,10\nB,0,20\nC,0,\nA,12,15\nA,12,15\nB,12,\n", encoding="utf-8"
    )

    longitudinal.main(tmp_path)
    output_directory = tmp_path / "processed" / "longitudinal"

    assert output_directory.is_dir()
    assert {file.name for file in output_directory.iterdir()} == {"Motor-Score.csv"}

    result = pd.read_csv(output_directory / "Motor-Score.csv")

    assert result.columns.tolist() == ["months", "cohort", "patientCount", "totalPatientCount"]

    assert result.to_dict(orient="records") == [
        {"months": 0, "cohort": "Study A", "patientCount": 2, "totalPatientCount": 3},
        {"months": 12, "cohort": "Study A", "patientCount": 1, "totalPatientCount": 3},
    ]
