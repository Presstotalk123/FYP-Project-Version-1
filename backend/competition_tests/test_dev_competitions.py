"""Exact synthetic teaching fixtures and the real browser importer, without Azure writes."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from threading import Thread

import pytest

from app.core.competition_executor import digest
from app.models.competition import Competition, CompetitionIncident, CompetitionIncidentVersion, CompetitionSubmission
from app.services.competition import judge
from app.services.incident_authoring import validate_document


ROOT = Path(__file__).resolve().parents[2]
PACK_PATH = ROOT / "backend/app/data/database_rescue_dev_competitions.json"
IMPORTER = ROOT / "backend/scripts/import_competition_dev_pack.js"
PACK = json.loads(PACK_PATH.read_text(encoding="utf-8"))


def maximum_points(definition):
    documents = {entry["key"]: entry["document"] for entry in PACK["incidents"]}
    return sum(definition["config"]["points"][documents[key]["difficulty"]] for key in definition["incident_keys"])


@pytest.mark.parametrize("entry", PACK["incidents"], ids=lambda entry: entry["key"])
def test_independent_oracles_and_exact_student_answers(environment, entry):
    document = entry["document"]
    validation = validate_document(document)
    assert validation["valid"], validation["errors"]
    assert len(document["scenarios"]) == 4 and sum(s["visible"] for s in document["scenarios"]) == 1
    for sample in entry["sample_answers"]:
        answer = sample["report"]
        result = judge(document, answer["component_id"], answer["repair_sql"])
        assert result["restored"] == sample["expected"]["sql_restored"]
    if document["report_style"] == "investigation":
        assert len(document["components"]) > 1
        healthy = next(c for c in document["components"] if c["id"] != document["culprit_component"])
        # Repairing a healthy component leaves the actual fault unresolved.
        assert not judge(document, healthy["id"], healthy["reference_query"])["restored"]


def test_local_preview_loads_published_competitions_and_approved_incidents():
    # Import the preview in a separate process: its temporary DB/environment must
    # never replace another test's engine or connect to the user's application DB.
    script = r"""
import json
from pathlib import Path
import sys
sys.path.insert(0, sys.argv[1])
from fastapi.testclient import TestClient
from browser_server import app
pack = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))
with TestClient(app) as client:
    staff = {'Authorization': 'Bearer ' + client.get('/test-token/staff').json()['token']}
    student = {'Authorization': 'Bearer ' + client.get('/test-token/student').json()['token']}
    incidents = client.get('/api/v1/admin/competition-incidents', headers=staff).json()
    assert len(incidents) == len(pack['incidents']) + 2 and all(row['status'] == 'approved' for row in incidents)
    available = client.get('/api/v1/competitions', headers=student).json()
    assert len(available) == len(pack['competitions']) + 1
    assert next(c for c in available if c['title'] == 'Database Rescue: Joins')['id'] == 1
    for definition in pack['competitions']:
        comp = next(c for c in available if c['title'] == definition['title'])
        assert comp['open'] and comp['mission_count'] == len(definition['incident_keys'])
        part = client.post(f"/api/v1/competitions/{comp['id']}/join", headers=student).json()['participation_id']
        detail = client.get(f"/api/v1/competitions/{comp['id']}", headers=student).json()['participation']
        documents = {entry['key']: entry['document'] for entry in pack['incidents']}
        maximum = sum(definition['config']['points'][documents[key]['difficulty']] for key in definition['incident_keys'])
        assert sum(item['points'] for item in detail['items']) == maximum
        for index, key in enumerate(definition['incident_keys']):
            expected = next(entry['document'] for entry in pack['incidents'] if entry['key'] == key)
            response = client.get(f'/api/v1/competition-sessions/{part}/items/gameplay:{index}', headers=student)
            assert response.status_code == 200
            item = response.json()
            assert item['title'] == expected['title'] and item['difficulty'] == expected['difficulty']
            assert item['report_style'] == expected['report_style']
            assert len(item['components']) == len(expected['components'])
            assert not item['read_only'] and not item['draft']['submitted']
            assert item['components'][0]['query'] == expected['components'][0]['query']
            assert 'scenarios' not in item and 'reference_query' not in item['components'][0]
    print(json.dumps({'competitions': len(available), 'approved_incidents': len(incidents)}))
"""
    result = subprocess.run([sys.executable, "-c", script, str(ROOT / "backend/competition_tests"), str(PACK_PATH)],
                            cwd=ROOT, env={**os.environ, "RESCUE_TEST_MOCK_EXPLANATION_GRADING": "1"},
                            capture_output=True, text=True, encoding="utf-8", timeout=90)
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads(result.stdout) == {"competitions": 4, "approved_incidents": 18}


NODE_HARNESS = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const [importer, packPath, localBase, mode] = process.argv.slice(1);
globalThis.location = { origin: 'https://proud-stone-0ec93a000.2.azurestaticapps.net' };
globalThis.localStorage = { getItem: () => 'test-only-staff-token' };
class Element {
  constructor(tag) { this.tag = tag; this.style = {}; this.children = []; this.attributes = {}; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...children) { this.children.push(...children); }
  remove() { this.removed = true; }
}
globalThis.document = {
  createElement: tag => new Element(tag),
  body: { append(panel) {
    globalThis.importPanel = panel;
    const input = panel.children.find(child => child.tag === 'input');
    input.files = [{ text: async () => fs.readFileSync(packPath, 'utf8') }];
    queueMicrotask(() => {
      input.oncancel();
      const status = panel.children.find(child => child.attributes['aria-live']);
      if (!status.textContent.includes('No file selected') || panel.removed) throw new Error('Closing the picker must allow another selection');
      if (mode === 'cancel') panel.children.find(child => child.tag === 'button').onclick();
      else input.onchange();
    });
  } },
};
const realFetch = globalThis.fetch;
let requests = 0;
globalThis.fetch = (url, options) => {
  requests++;
  const remoteBase = 'https://aidb-backend.azurewebsites.net/api/v1';
  if (!url.startsWith(remoteBase + '/')) throw new Error('Unexpected API destination');
  // Every request goes to the isolated local test fixture, never Azure.
  return realFetch(localBase + url.slice(remoteBase.length), options);
};
Promise.resolve(vm.runInThisContext(fs.readFileSync(importer, 'utf8'))).then(result => {
  if (mode === 'cancel' && (requests !== 0 || result.length !== 0 || globalThis.__rescueDevImportRunning || !importPanel.removed)) {
    throw new Error('Cancelling must close the panel, release the running flag, and make no requests');
  }
}).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
"""


def run_importer(client, pack_path=PACK_PATH, *, cancel=False):
    node = shutil.which("node")
    if not node:
        pytest.skip("Node.js is required to exercise the browser importer")
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def proxy(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            response = client.request(self.command, "/api/v1" + self.path, content=body,
                                      headers={"Content-Type": "application/json"})
            self.send_response(response.status_code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response.content)))
            self.end_headers()
            self.wfile.write(response.content)

        do_GET = proxy
        do_POST = proxy

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            return subprocess.run([node, "-e", NODE_HARNESS, str(IMPORTER), str(pack_path),
                                   f"http://127.0.0.1:{server.server_port}", "cancel" if cancel else "select"],
                                  capture_output=True, text=True, encoding="utf-8", timeout=180)
        finally:
            server.shutdown()
            thread.join(timeout=5)


def test_browser_importer_creates_three_drafts_reuses_content_and_grades_all_competitions(environment, tmp_path):
    client, session, identity, _engine = environment
    cancelled = run_importer(client, cancel=True)
    assert cancelled.returncode == 0, cancelled.stdout + cancelled.stderr
    assert session.query(CompetitionIncident).count() == 0
    assert session.query(Competition).count() == 0
    imported = run_importer(client)
    assert imported.returncode == 0, imported.stdout + imported.stderr
    assert session.query(CompetitionIncident).count() == 16
    assert session.query(CompetitionIncidentVersion).count() == 16
    assert session.query(CompetitionSubmission).count() == 0
    competitions = client.get("/api/v1/admin/competitions").json()
    assert len(competitions) == 3 and all(not c["published"] for c in competitions)
    assert sorted(len(c["config"]["missions"]) for c in competitions) == [1, 5, 10]
    for comp in competitions:
        definition = next(d for d in PACK["competitions"] if d["title"] == comp["title"])
        documents = [client.get(f"/api/v1/admin/competition-incident-versions/{vid}").json()["document"] for vid in comp["config"]["missions"]]
        expected = [next(entry["document"] for entry in PACK["incidents"] if entry["key"] == key) for key in definition["incident_keys"]]
        assert documents == expected
        assert len({digest(d["schema_sql"]) for d in documents}) == len(documents)
        # Repeated imports preserve staff-selected dates/groups and publication.
        edit = {k: comp[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
        edit["config"] = {**comp["config"], "class_groups": ["G1"]}
        assert client.put(f"/api/v1/admin/competitions/{comp['id']}", json=edit).status_code == 200
        published = client.post(f"/api/v1/admin/competitions/{comp['id']}/publish")
        assert published.status_code == 200, published.text
    repeated = run_importer(client)
    assert repeated.returncode == 0, repeated.stdout + repeated.stderr
    assert session.query(CompetitionIncident).count() == 16
    assert session.query(CompetitionIncidentVersion).count() == 16
    assert session.query(Competition).count() == 3
    assert all(c["published"] and c["config"]["class_groups"] == ["G1"] for c in client.get("/api/v1/admin/competitions").json())
    # Deliberate title/content collisions stop before changing stored definitions.
    altered = json.loads(json.dumps(PACK))
    altered["incidents"][0]["document"]["fault_cause"] += " Changed reference."
    changed = tmp_path / "conflicting-pack.json"
    changed.write_text(json.dumps(altered), encoding="utf-8")
    conflict = run_importer(client, changed)
    assert conflict.returncode != 0 and "Existing incident differs" in conflict.stderr
    assert session.query(CompetitionIncidentVersion).count() == 16
    assert session.query(Competition).count() == 3
    identity["id"] = 3
    forbidden = run_importer(client)
    assert forbidden.returncode != 0 and "Staff access required (403)" in forbidden.stderr
    assert session.query(CompetitionIncident).count() == 16
    # Mock Azure scores 4+5/10: verify both response formats across all 16 items.
    identity["id"] = 2
    student_list = client.get("/api/v1/competitions").json()
    assert len(student_list) == 3
    for comp in competitions:
        definition = next(d for d in PACK["competitions"] if d["title"] == comp["title"])
        joined = client.post(f"/api/v1/competitions/{comp['id']}/join")
        assert joined.status_code == 200, joined.text
        part = joined.json()["participation_id"]
        for index, key in enumerate(definition["incident_keys"]):
            entry = next(row for row in PACK["incidents"] if row["key"] == key)
            base = f"/api/v1/competition-sessions/{part}/items/gameplay:{index}"
            public = client.get(base).json()
            assert public["draft"]["revision"] == 0 and public["report_style"] == entry["document"]["report_style"]
            assert "reference_query" not in public["components"][0] and "scenarios" not in public
            report = dict(entry["sample_answers"][0]["report"])
            revision = public["draft"]["revision"]
            if public["report_style"] == "investigation":
                assert [c["label"] for c in public["components"]] == ["Reader directory", "Reader summary"]
                assert public["features"][0]["output"]["rows"] == [[2, "Bo", "East"]]
                assert public["features"][1]["output"]["rows"] == [[2]]
                assert "culprit_component" not in public and "fault_cause" not in public
                run = client.post(base + "/runs", json={"query": report["investigation_sql"]})
                assert run.status_code == 200 and run.json()["rows"] == [[1, "Ari"]]
                report["run_id"] = run.json()["run_id"]
                for missing in ("evidence", "diagnosis", "repair_sql", "explanation", "run_id"):
                    incomplete = {field: value for field, value in report.items() if field != missing}
                    draft = client.put(base + "/draft", json={"revision": revision, "report": incomplete})
                    assert draft.status_code == 200, draft.text
                    revision = draft.json()["revision"]
                    rejected = client.post(base + "/submissions", json={"revision": revision, "request_key": f"missing-{key}-{missing}"})
                    assert rejected.status_code == 400, rejected.text
                    assert not client.get(base).json()["draft"]["submitted"]
                checked = client.post(base + "/checks", json={"component_id": report["component_id"], "query": report["repair_sql"]})
                assert checked.json()["restored"] and checked.json()["total_checks"] == 8
            saved = client.put(base + "/draft", json={"revision": revision, "report": report})
            assert saved.status_code == 200, saved.text
            answer = client.post(base + "/submissions", json={"revision": saved.json()["revision"], "request_key": f"dev-pack-{key}"})
            assert answer.status_code == 200, answer.text
            assert answer.json()["feedback"]["restored"] and answer.json()["explanation_grade"]["total_score"] == 9
            if public["report_style"] == "investigation":
                assert answer.json()["answer_score"] == {"submission_id": answer.json()["id"], "max_score": 20,
                    "sql_points": 15, "explanation_points": 4.5, "total_score": 19.5, "explanation_pending": False}
            assert client.put(base + "/draft", json={"revision": saved.json()["revision"], "report": {"explanation": "Late change"}}).status_code == 409
        completed = client.get(f"/api/v1/competitions/{comp['id']}").json()["participation"]
        assert completed["participation_complete"]
        assert completed["points"] == maximum_points(definition) * 0.975
        assert completed["badges"] == (["Joins Rescuer"] if definition["key"] == "medium" else [])
    assert session.query(CompetitionSubmission).count() == 16
