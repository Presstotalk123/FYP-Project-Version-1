"""Check sample SQL locally; optionally assess the same answers with real Azure.

From the repository root:
    .venv/Scripts/python.exe backend/competition_tests/check_explanation_cases.py
    .venv/Scripts/python.exe backend/competition_tests/check_explanation_cases.py --case E1 --show
    .venv/Scripts/python.exe backend/competition_tests/check_explanation_cases.py --case E1 --live

No serving API or application data is changed. --live makes one billable grading
request per selected case; proposed score bands are for instructor calibration.
"""
import argparse
import json
import os
from pathlib import Path
import sys
import tempfile

BACKEND = Path(__file__).resolve().parents[1]
CASES_PATH = Path(__file__).with_name("explanation_cases.json")


def load_cases():
    return json.loads(CASES_PATH.read_text(encoding="utf-8"))["cases"]


def main(argv=None):
    cases = load_cases()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--case", action="append", choices=[c["id"] for c in cases], help="Select a case; repeat for several. Defaults to all.")
    parser.add_argument("--show", action="store_true", help="Print the SQL and explanation to paste into the student UI.")
    parser.add_argument("--live", action="store_true", help="Call real Azure OpenAI and compare scores with proposed bands.")
    args = parser.parse_args(argv)
    selected = [c for c in cases if not args.case or c["id"] in args.case]
    documents = {row["document"]["title"]: row["document"] for row in json.loads(
        (BACKEND / "app/data/database_rescue_slides.json").read_text(encoding="utf-8"))}

    # These overrides affect only this process. Even if the caller has an
    # application DATABASE_URL, the checker never connects to that database.
    with tempfile.TemporaryDirectory(prefix="rescue-case-check-") as scratch:
        os.environ["DATABASE_URL"] = "sqlite://"
        os.environ["COMPETITION_DB_PATH"] = scratch
        os.environ.setdefault("SECRET_KEY", "sample-case-check-only-not-production")
        sys.path.insert(0, str(BACKEND))
        from app.services.competition import judge
        from app.services import competition_explanation_grading as grading

        if args.live:
            try:
                grading.azure_configuration()
            except grading.GradingConfigurationError:
                print("Azure is not configured. Set all three COMPETITION_AZURE_OPENAI_* variables or the existing ERD Azure settings.")
                return 2
            print(f"LIVE: {len(selected)} Azure request(s); no application submissions are created.")
        else:
            print("OFFLINE: SQL checks only. No Azure requests; proposed score bands are not actual grades.")

        failures = 0
        for case in selected:
            report, expected = case["report"], case["expected"]
            document = documents[case["incident"]]
            print(f"\n{case['id']} | {case['incident']} | {case['purpose']}")
            if args.show:
                print(f"Verdict: {report['verdict']}\nSQL:\n{report['repair_sql']}\nShort explanation:\n{report['explanation']}")
            result = judge(document, report["component_id"], report["repair_sql"])
            sql_ok = result["restored"] == expected["repair_correct"]
            failures += not sql_ok
            print(f"  {'PASS' if sql_ok else 'FAIL'} SQL: repair_correct={result['restored']} (expected {expected['repair_correct']}); {result['passed_checks']}/{result['total_checks']} checks passed")
            print(f"  Proposed score bands: diagnosis {expected['diagnosis_score']}, effect {expected['explanation_score']} (each /5)")
            if args.live:
                try:
                    assessment, deployment, response_id = grading._request_grade(document, report, grading.rubric())
                    assessment = grading.ExplanationAssessment.model_validate(assessment).model_dump()
                    in_band = all(expected[key][0] <= assessment[key] <= expected[key][1]
                                  for key in ("diagnosis_score", "explanation_score"))
                    failures += not in_band
                    print(f"  {'PASS' if in_band else 'REVIEW'} Azure: diagnosis={assessment['diagnosis_score']}/5, effect={assessment['explanation_score']}/5; model={deployment}; response={response_id}")
                    print(f"  Diagnosis feedback: {assessment['diagnosis_feedback']}")
                    print(f"  Effect feedback: {assessment['explanation_feedback']}")
                except Exception as exc:
                    failures += 1
                    # Provider exception text may contain secrets or request data.
                    print(f"  ERROR Azure: {type(exc).__name__}; check configuration, deployment and connectivity.")
        print(f"\nChecked {len(selected)} case(s); {failures} failure(s)/review flag(s).")
        if args.live:
            print("REVIEW flags identify differences from proposed labels for instructor inspection; they do not prove a software defect.")
        return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
