"""Contract checks for Akela's AskNarelle adapter; no cloud resources required."""
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.endpoints import chatbot_management as management
from app.dependencies import get_current_user
from app.models.user import User, UserRole


@pytest.fixture
def client(monkeypatch):
    app = FastAPI()
    app.include_router(management.router)
    user = User(id=1, email="staff@example.com", role=UserRole.STAFF, is_active=1)
    app.dependency_overrides[get_current_user] = lambda: user
    monkeypatch.setattr(management.settings, "ASKNARELLE_API_URL", "http://asknarelle.test")
    calls = []

    def respond(request):
        calls.append(request)
        path = request.url.path
        if path == "/api/collections/staff@example.com":
            return httpx.Response(201, json=[{"course_name": "sc2207"}])
        if path.endswith('/domains'):
            return httpx.Response(201, json=[{"domain": "lecture01"}])
        if path.endswith('/lecture01'):
            return httpx.Response(200, json=[])
        if path == '/api/chat/sc2207':
            return httpx.Response(200, json={"answer": "A join combines rows.", "conversation_id": "test"})
        return httpx.Response(201, json={"message": "OK"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(management.httpx, "AsyncClient", lambda **kwargs: real_client(transport=httpx.MockTransport(respond), **kwargs))
    with TestClient(app) as test_client:
        yield test_client, calls, user


def test_student_cannot_manage(client):
    api, calls, user = client
    user.role = UserRole.STUDENT
    assert api.get('/chatbot-management/courses').status_code == 403
    assert calls == []


def test_unconfigured_service(client, monkeypatch):
    api, calls, _ = client
    monkeypatch.setattr(management.settings, 'ASKNARELLE_API_URL', '')
    assert api.get('/chatbot-management/courses').status_code == 503
    assert calls == []


def test_course_access_and_categories(client):
    api, calls, _ = client
    assert api.get('/chatbot-management/courses/sc2207/categories').json() == [{"domain": "lecture01"}]
    assert api.post('/chatbot-management/courses/other/categories', json={"name": "lecture01"}).status_code == 403
    assert not any(r.url.path == '/api/createdomain' for r in calls)


def test_create_course_uses_authenticated_identity(client):
    api, calls, _ = client
    response = api.post('/chatbot-management/courses', json={"code": "sc2207", "name": "Databases", "username": "other@example.com"})
    assert response.status_code == 201
    import json
    assert json.loads(calls[0].content)['username'] == 'staff@example.com'
    assert [r.url.path for r in calls] == ['/vi/courses', '/createindex']


def test_upload_and_index_contract(client):
    api, calls, _ = client
    response = api.post('/chatbot-management/courses/sc2207/categories/lecture01/files', files=[('files', ('notes.txt', b'SQL joins', 'text/plain'))])
    assert response.status_code == 200
    assert [r.url.path for r in calls][-3:] == [
        '/api/sc2207/lecture01/staff@example.com/createblob',
        '/api/sc2207/lecture01/staff@example.com/createdocument', '/vectorstore',
    ]
    for r in calls[-3:-1]:
        assert b'SQL joins' in r.content


def test_invalid_upload_never_reaches_storage(client):
    api, calls, _ = client
    response = api.post('/chatbot-management/courses/sc2207/categories/lecture01/files', files=[('files', ('script.exe', b'bad'))])
    assert response.status_code == 422
    assert len(calls) == 1  # Only membership lookup


def test_preview_contract(client):
    api, calls, _ = client
    response = api.post('/chatbot-management/courses/sc2207/chat', json={"message": "What is a join?", "user_id": "other@example.com"})
    assert response.json()['conversation_id'] == 'test'
    import json
    body = json.loads(calls[-1].content)
    assert body['user_id'] == 'staff@example.com'
    assert body['previous_messages'] == []


def test_upstream_failure_is_actionable(client, monkeypatch):
    api, _, _ = client
    class UnavailableClient:
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        request = AsyncMock(side_effect=httpx.ConnectError("unavailable"))
    monkeypatch.setattr(management.httpx, "AsyncClient", lambda **kwargs: UnavailableClient())
    response = api.get('/chatbot-management/courses')
    assert response.status_code == 502
    assert 'Cannot reach AskNarelle' in response.json()['detail']


def test_failed_index_reports_partial_course_creation(client, monkeypatch):
    api, _, _ = client
    from fastapi import HTTPException
    upstream = AsyncMock(side_effect=[{"message": "Created"}, HTTPException(502, 'Index failed')])
    monkeypatch.setattr(management, 'upstream', upstream)
    response = api.post('/chatbot-management/courses', json={"code": "sc2207", "name": "Databases"})
    assert response.status_code == 502
    assert 'Course created' in response.json()['detail']
    assert 'Repair search index' in response.json()['detail']


def test_failed_processing_reports_partial_upload(client, monkeypatch):
    api, _, _ = client
    from fastapi import HTTPException
    upstream = AsyncMock(side_effect=[[{"course_name": "sc2207"}], {"message": "Uploaded"}, HTTPException(502, 'Registration failed')])
    monkeypatch.setattr(management, 'upstream', upstream)
    response = api.post('/chatbot-management/courses/sc2207/categories/lecture01/files', files=[('files', ('notes.txt', b'SQL joins', 'text/plain'))])
    assert response.status_code == 502
    assert 'Files uploaded' in response.json()['detail']
    assert upstream.call_count == 3  # Never index after document registration fails


def test_overview_uses_authenticated_email(client, monkeypatch):
    api, _, _ = client
    upstream = AsyncMock(side_effect=[[{"course_name": "sc2207"}], 3, 8])
    monkeypatch.setattr(management, 'upstream', upstream)
    response = api.get('/chatbot-management/overview')
    assert response.json() == {"courses": 1, "users": 3, "conversations": 8}
    assert [call.args[1] for call in upstream.call_args_list] == [
        '/api/collections/staff%40example.com', '/chats/totalUsers/staff%40example.com',
        '/chats/totalQueries/staff%40example.com',
    ]


def test_activities_and_student_restriction(client, monkeypatch):
    api, _, user = client
    upstream = AsyncMock(return_value=[{"action": "Domain Creation", "course_name": "sc2207"}])
    monkeypatch.setattr(management, 'upstream', upstream)
    assert api.get('/chatbot-management/activities').json()[0]['action'] == 'Domain Creation'
    upstream.assert_awaited_once_with('GET', '/activities/staff%40example.com/viewactivities')
    user.role = UserRole.STUDENT
    assert api.get('/chatbot-management/activities').status_code == 403
    assert api.get('/chatbot-management/overview').status_code == 403
    assert upstream.call_count == 1


def test_dashboard_counts_messages_and_includes_unused_courses(client, monkeypatch):
    api, _, _ = client
    async def response(method, path, **kwargs):
        if '/collections/' in path:
            return [{'course_name': 'sc2207'}, {'course_name': 'sc1000'}]
        if '/totalUsers/' in path:
            return 4
        if '/queriesByMonth/' in path:
            return {'months': ['October 2026'], 'counts': [12]}
        if '/queriesByCourse/' in path:
            return {'courses': ['sc2207'], 'counts': [12]}
        raise AssertionError(path)
    monkeypatch.setattr(management, 'upstream', response)
    result = api.get('/chatbot-management/dashboard')
    assert result.status_code == 200
    assert result.json() == {
        'courses': 2, 'users': 4, 'queries': 12,
        'usage': [{'label': 'October 2026', 'count': 12}],
        'by_course': [{'label': 'sc2207', 'count': 12}, {'label': 'sc1000', 'count': 0}],
    }


def test_dashboard_rejects_student(client):
    api, calls, user = client
    user.role = UserRole.STUDENT
    assert api.get('/chatbot-management/dashboard').status_code == 403
    assert calls == []


def test_delete_course_owner_contract(client, monkeypatch):
    api, _, _ = client
    upstream = AsyncMock(side_effect=[
        [{'course_name': 'sc2207', 'user_type': 'root_user'}],
        {'message': 'Deleted'},
    ])
    monkeypatch.setattr(management, 'upstream', upstream)
    assert api.delete('/chatbot-management/courses/sc2207').status_code == 200
    upstream.assert_awaited_with('DELETE', '/api/deletecourse', json={'collectionName': 'sc2207'})


@pytest.mark.parametrize('courses', [[], [{'course_name': 'sc2207', 'user_type': 'user'}]])
def test_delete_requires_ownership(client, monkeypatch, courses):
    api, _, _ = client
    upstream = AsyncMock(return_value=courses)
    monkeypatch.setattr(management, 'upstream', upstream)
    assert api.delete('/chatbot-management/courses/sc2207').status_code == 403
    assert upstream.await_count == 1


def test_student_cannot_delete(client):
    api, calls, user = client
    user.role = UserRole.STUDENT
    assert api.delete('/chatbot-management/courses/sc2207').status_code == 403
    assert calls == []


def test_delete_failure_reports_possible_partial_deletion(client, monkeypatch):
    from fastapi import HTTPException
    api, _, _ = client
    upstream = AsyncMock(side_effect=[
        [{'course_name': 'sc2207', 'user_type': 'root_user'}],
        HTTPException(502, 'Failed to delete container'),
    ])
    monkeypatch.setattr(management, 'upstream', upstream)
    response = api.delete('/chatbot-management/courses/sc2207')
    assert response.status_code == 502
    assert 'some course resources may already have been deleted' in response.json()['detail']


def test_admin_all_courses_and_owner_reads(client, monkeypatch):
    api, _, user = client
    user.role = UserRole.ADMIN
    course = {'course_name': 'sc2207a', 'owner': 'other@example.com'}
    upstream = AsyncMock(return_value=[course])
    monkeypatch.setattr(management, 'upstream', upstream)
    assert api.get('/chatbot-management/courses?scope=all').json() == [course]
    upstream.assert_awaited_with('GET', '/api/management/courses')
    upstream.side_effect = [[course], []]
    assert api.get('/chatbot-management/courses/sc2207a/categories').status_code == 200
    upstream.assert_awaited_with('GET', '/api/collections/other%40example.com/sc2207a/domains')
    upstream.side_effect = [[course], {'message': 'Deleted'}]
    assert api.delete('/chatbot-management/courses/sc2207a').status_code == 200
    upstream.assert_awaited_with('DELETE', '/api/deletecourse', json={'collectionName': 'sc2207a'})


def test_staff_cannot_list_all_courses(client):
    api, calls, _ = client
    assert api.get('/chatbot-management/courses?scope=all').status_code == 403
    assert calls == []
    assert api.get('/chatbot-management/courses?scope=invalid').status_code == 422
