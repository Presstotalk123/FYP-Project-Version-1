import { expect, test, type Page } from '@playwright/test';

const api = `http://127.0.0.1:${process.env.RESCUE_TEST_API_PORT || '8017'}`;

async function editQuery(page: Page, sql: string) {
  const editor = page.locator('.monaco-editor');
  await expect(editor).toHaveCount(1, { timeout: 30000 });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(sql);
}

test('presentation missions open directly, autosave, judge repairs and complete participation', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/student/competitions');
  await expect(page.getByRole('heading', { name: 'Find the fault. Restore the feature.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Competition', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'View competition' }).click();
  await page.getByRole('button', { name: 'Join competition' }).click();
  await expect(page.getByRole('tab', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Your dashboard', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Leaderboard', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rescue missions', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Missions', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Rescue missions', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Leaderboard', exact: true })).toHaveCount(0);
  await expect(page.getByText(/unaided|pre-test|post-test/i)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Search missions', exact: true }).fill('residents');
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search missions', exact: true }).fill('no matching mission');
  await expect(page.getByRole('heading', { name: 'No missions match your filters', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Mission status', exact: true }).selectOption('restored');
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Missions', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('combobox', { name: 'Mission status', exact: true })).toHaveValue('restored');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  const assistance = await request.post(`${api}/api/v1/chatbot/course-chat`, { headers, data: {} });
  expect(assistance.status()).toBe(200);

  await page.getByRole('link', { name: 'Open mission', exact: true }).first().click();
  await expect(page).toHaveURL(/\/incidents\//);
  await expect(page.getByRole('heading', { name: 'Empty student directory', exact: true })).toBeVisible();
  await expect(page.getByText('Alice', { exact: true })).toBeVisible();
  await expect(page.getByText('Business', { exact: true })).toBeVisible();
  await expect(page.getByText('No rows returned.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Checkpoint assistance' })).toBeVisible();
  await page.getByLabel('Incorrect', { exact: true }).check();
  const explanation = 'Student IDs identify people. The directory needs the department foreign key to find each department.';
  await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill(explanation);
  await page.getByRole('link', { name: 'Missions', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Missions', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'Open mission', exact: true }).first().click();
  await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toHaveValue(explanation);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toHaveValue(explanation);
  await expect(page.getByLabel('Incorrect', { exact: true })).toBeChecked();

  await editQuery(page, 'SELECT 42 AS attempted_repair');
  await page.getByRole('button', { name: 'Preview query output', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'attempted_repair', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByText('Answer submitted. Open Dashboard to view your progress or Missions to continue.')).toBeVisible();
  let detail = await (await request.get(`${api}/api/v1/competitions/1`, { headers })).json();
  expect(detail.participation.points).toBe(0);
  expect(detail.participation.items[0].submitted).toBe(true);
  expect(detail.participation.participation_complete).toBe(false);

  const easyRepair = 'SELECT s.student_name, d.department_name FROM Students s JOIN Departments d ON s.department_id=d.department_id ORDER BY s.student_id';
  await editQuery(page, easyRepair);
  await page.getByRole('button', { name: 'Check repair across scenarios', exact: true }).click();
  await expect(page.getByText('The repair passes all required checks. Points are awarded when you submit your answer.')).toBeVisible();
  await page.getByLabel('Correct', { exact: true }).check();
  await expect(page.getByText('The repair passes all required checks. Points are awarded when you submit your answer.')).toHaveCount(0);
  await page.getByLabel('Incorrect', { exact: true }).check();
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByText('Answer submitted. Open Dashboard to view your progress or Missions to continue.')).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByText('1 / 2 answers submitted', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Answers submitted', exact: true })).toHaveAttribute('value', '1');
  detail = await (await request.get(`${api}/api/v1/competitions/1`, { headers })).json();
  expect(detail.participation.points).toBe(10);

  await page.getByRole('button', { name: 'Continue missions', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Mission status', exact: true })).toHaveValue('required');
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(1);
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Missing residents', exact: true }) }).getByRole('link', { name: 'Open mission', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Missing residents', exact: true })).toBeVisible();
  await page.getByLabel('Incorrect', { exact: true }).check();
  await editQuery(page, "SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM Residents r LEFT JOIN Tickets t ON r.resident_id=t.resident_id AND t.status='OPEN' GROUP BY r.resident_id,r.resident_name ORDER BY r.resident_id");
  await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill('WHERE excludes residents without open tickets. Filter in ON and count actual ticket IDs to preserve zero counts.');
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByText('Answer submitted. Open Dashboard to view your progress or Missions to continue.')).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Complete', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Optional feedback', exact: true })).toBeVisible();
  await expect(page.getByText('Joins Rescuer', { exact: true })).toBeVisible();
  detail = await (await request.get(`${api}/api/v1/competitions/1`, { headers })).json();
  expect(detail.participation.points).toBe(30);
  expect(detail.participation.participation_complete).toBe(true);
  expect(detail.participation.items).toHaveLength(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-presentation-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'View restored missions', exact: false }).click();
  await expect(page.getByRole('combobox', { name: 'Mission status', exact: true })).toHaveValue('restored');
  await expect(page.getByRole('link', { name: 'Review mission', exact: true })).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-missions-mobile.png', fullPage: true });
});

test('staff sees the two slide examples and mission-only configuration', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await expect(page.getByRole('button', { name: 'Prepare starter drafts', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Database Rescue', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Manage competition', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'easy answer points', exact: true })).toHaveValue('10');
  await expect(page.getByRole('spinbutton', { name: 'medium answer points', exact: true })).toHaveValue('20');
  await expect(page.getByText(/test form|pre-test|post-test/i)).toHaveCount(0);
  await page.getByRole('link', { name: 'Competition management', exact: false }).click();
  await page.getByRole('button', { name: 'Incident library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Create private incident', exact: true })).toHaveCount(0);
  await expect(page.locator('a[href="/admin/competitions/incidents/new"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Review incident', exact: true })).toHaveCount(2);
  await page.getByRole('link', { name: 'Review incident', exact: true }).first().click();
  await expect(page.getByRole('textbox', { name: 'Incident title', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Definition JSON', exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/incident-form-overview-desktop.png', fullPage: true });
  await expect(page.getByRole('button', { name: 'Validate all scenarios' })).toBeVisible();
});

test('source permission persists and approval needs no output review, then refreshes the incident picker', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  const approved = await (await request.get(`${api}/api/v1/admin/competition-incident-versions/1`, { headers })).json();
  const doc = { ...approved.document, title: 'Approval via review controls', oracle_confirmed: false };
  const sourceResponse = await request.post(`${api}/api/v1/admin/competition-sources/import`, { headers, data: { entries: [{
    id: 'browser-permission', title: 'Permission review exercise', schema_sql: doc.schema_sql,
    sample_data_sql: doc.scenarios.find((scenario: { visible: boolean }) => scenario.visible).seed_sql,
    correct_answer_query: doc.components[0].reference_query,
  }] } });
  expect(sourceResponse.ok()).toBeTruthy();
  const source = (await sourceResponse.json())[0];
  const created = await (await request.post(`${api}/api/v1/admin/competition-incidents`, { headers, data: { document: doc, source_id: source.id } })).json();

  await page.goto('/admin/competitions/new');
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: /Approval via review controls/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Competition management', exact: false }).click();
  await page.getByRole('button', { name: 'Incident library', exact: true }).click();
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: doc.title, exact: true }) }).getByRole('link', { name: 'Review incident', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Incident title', exact: true })).toHaveValue(doc.title);
  const permission = page.getByRole('region', { name: 'Source permission', exact: true });
  await permission.getByRole('button', { name: 'Save source permission', exact: true }).click();
  await expect(permission.getByRole('alert')).toContainText('Tick the source permission checkbox');
  await permission.getByRole('checkbox', { name: 'I confirm permission to use this source exercise.', exact: true }).check();

  const authorisePath = `**/api/v1/admin/competition-sources/${source.id}/authorise`;
  await page.route(authorisePath, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Source permission temporarily unavailable. Try again.' }) }));
  await permission.getByRole('button', { name: 'Save source permission', exact: true }).click();
  await expect(permission.getByRole('alert')).toContainText('Source permission temporarily unavailable');
  await expect(permission.getByRole('button', { name: 'Save source permission', exact: true })).toBeEnabled();
  await page.unroute(authorisePath);
  await permission.getByRole('button', { name: 'Save source permission', exact: true }).click();
  await expect(permission.getByText('Source permission is confirmed', { exact: false })).toBeVisible();
  await page.reload();
  await expect(permission.getByText('Source permission is confirmed', { exact: false })).toBeVisible();
  await expect(permission.getByRole('button', { name: 'Save source permission', exact: true })).toHaveCount(0);

  await expect(page.getByRole('region', { name: 'Expected output review', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I have reviewed the expected outputs and business rules.', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve immutable version', exact: true }).click();
  await expect(page.getByText(/Incident approved as version v\d+\./)).toBeVisible({ timeout: 30000 });
  const saved = await (await request.get(`${api}/api/v1/admin/competition-incidents/${created.id}`, { headers })).json();
  expect(saved.document.oracle_confirmed).toBe(false);
  expect(saved.status).toBe('approved');
  await page.getByRole('link', { name: 'Create a competition using approved incidents', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true }).getByRole('option', { name: /Approval via review controls/ })).toHaveCount(1);

  await page.goto(`/admin/competitions/incidents/${created.id}`);
  await expect(page.getByRole('region', { name: 'Expected output review', exact: true })).toHaveCount(0);
  const complaint = 'The directory still needs investigation after a newly reported complaint.';
  await page.getByRole('textbox', { name: 'Application complaint', exact: true }).fill(complaint);
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Incident draft saved. Published versions remain unchanged.', { exact: true })).toBeVisible();
  const edited = await (await request.get(`${api}/api/v1/admin/competition-incidents/${created.id}`, { headers })).json();
  expect(edited.document.complaint).toBe(complaint);
  expect(edited.document.oracle_confirmed).toBe(false);
  await page.getByRole('button', { name: 'Approve immutable version', exact: true }).click();
  await expect(page.getByText(/Incident approved as version v\d+\./)).toBeVisible({ timeout: 30000 });
});

test('an incident created from scratch through question sources can be reviewed and approved', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Question sources', exact: true }).click();
  await page.getByRole('radio', { name: 'Create from scratch', exact: true }).check();
  await expect(page.getByRole('combobox', { name: 'Fault to introduce', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I confirm permission to use the selected exercise.', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Create incident draft', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/competitions\/incidents\/new$/);
  await expect(page.getByRole('region', { name: 'Expected output review', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I have reviewed the expected outputs and business rules.', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve immutable version', exact: true }).click();
  await expect(page.getByText(/Incident approved as version v\d+\./)).toBeVisible({ timeout: 30000 });
  await page.getByRole('link', { name: 'Create a competition using approved incidents', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true }).getByRole('option', { name: /Directory records have disappeared/ })).toHaveCount(1);
});

test('question selection and fault adaptation share one form and surface validation blockers', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Question sources', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create an incident', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import a source snapshot', exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Uploaded or previously imported sources', exact: true }).check();
  await page.getByText('Upload extracted SQL questions (optional)', { exact: true }).click();
  const question = { id: 'browser-upload', title: 'Uploaded directory exercise',
    sql_schema: "CREATE TABLE Person(id INT, name VARCHAR(20)); CREATE TABLE Address(personId INT, city VARCHAR(20)); INSERT INTO Person VALUES (1,'Ari'),(2,'Bo'); INSERT INTO Address VALUES (2,'East');",
    answer: 'SELECT p.name, a.city FROM Person p LEFT JOIN Address a ON p.id=a.personId' };
  await page.getByLabel('Source JSON file', { exact: true }).setInputFiles({ name: 'questions.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([question])) });
  await expect(page.getByRole('radio', { name: 'Uploaded or previously imported sources', exact: true })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Imported source', exact: true })).not.toHaveValue('');
  await page.getByRole('combobox', { name: 'Fault to introduce', exact: true }).selectOption('left_to_inner');
  await page.getByRole('textbox', { name: 'Application complaint', exact: true }).fill('A registered person has disappeared from the directory.');
  await page.getByRole('textbox', { name: 'Required application behaviour', exact: true }).fill('Display every person with their address or NULL for an unmatched address.');
  await page.getByRole('checkbox', { name: 'I confirm permission to use the selected exercise.', exact: true }).check();
  await page.getByRole('button', { name: 'Create incident draft', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit incident: Uploaded directory exercise', exact: true })).toBeVisible();
  await expect(page.getByText('Source permission is confirmed', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'SQL & fault', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Query 1', exact: true }).getByRole('textbox', { name: 'Initial application SQL', exact: true })).toHaveValue(/INNER JOIN/);
  await expect(page.getByRole('textbox', { name: 'Definition JSON', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve immutable version', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review required', exact: true })).toBeVisible();
  await expect(page.getByText('Scenario seeds must be distinct; replace adaptation placeholders.', { exact: true })).toBeVisible();
  await expect(page.getByText(/Incident approved as version v\d+\./)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve immutable version', exact: true })).toBeEnabled();
});

test('structured incident fields and result tables persist through creation and editing', async ({ page, request }) => {
  test.setTimeout(180000);
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Question sources', exact: true }).click();
  await page.getByRole('radio', { name: 'Create from scratch', exact: true }).check();
  await page.getByRole('button', { name: 'Create incident draft', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Definition JSON', exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Incident title', exact: true }).fill('Structured editor authoring');
  const complaint = 'Readers without a saved location have disappeared from the directory.';
  await page.getByRole('textbox', { name: 'Application complaint', exact: true }).fill(complaint);
  await page.getByRole('combobox', { name: 'Difficulty', exact: true }).selectOption('medium');

  await page.getByRole('tab', { name: 'SQL & fault', exact: true }).click();
  await page.getByRole('button', { name: 'Add query', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Query 3', exact: true })).toBeVisible();
  // Required fields on another tab must be brought into view before saving.
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'SQL & fault', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert').filter({ hasText: 'Complete the highlighted field' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove query 3', exact: true }).click();
  const query = page.getByRole('region', { name: 'Query 1', exact: true });
  await query.getByRole('textbox', { name: 'Query name', exact: true }).fill('Reader directory updated');
  await query.getByText('Result comparison settings', { exact: true }).click();
  await query.getByRole('checkbox', { name: 'Require rows in the expected order', exact: true }).check();
  await query.getByRole('spinbutton', { name: 'Numeric tolerance', exact: true }).fill('0.005');
  await page.screenshot({ path: 'test-results/incident-form-queries-desktop.png', fullPage: true });

  await page.getByRole('tab', { name: 'Test datasets', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove selected dataset', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Add dataset', exact: true }).click();
  await page.getByRole('textbox', { name: 'Dataset name', exact: true }).fill('Extra boundaries');
  await page.getByRole('textbox', { name: 'Dataset records SQL', exact: true }).fill("INSERT INTO Readers VALUES (11, 'Kay');");
  await page.getByRole('radio', { name: 'Use as the student example', exact: true }).check();
  const output = page.getByRole('region', { name: 'Reader directory updated expected output', exact: true });
  await output.getByRole('button', { name: 'Add column', exact: true }).click();
  await output.getByRole('textbox', { name: 'Column 1 name', exact: true }).fill('name');
  await output.getByRole('button', { name: 'Add column', exact: true }).click();
  await output.getByRole('textbox', { name: 'Column 2 name', exact: true }).fill('amount');
  await output.getByRole('button', { name: 'Add row', exact: true }).click();
  await output.getByRole('combobox', { name: 'Row 1, name type', exact: true }).selectOption('string');
  await output.getByRole('textbox', { name: 'Row 1, name value', exact: true }).fill(' 001 ');
  await output.getByRole('combobox', { name: 'Row 1, amount type', exact: true }).selectOption('number');
  await output.getByRole('spinbutton', { name: 'Row 1, amount value', exact: true }).fill('3.5');
  await output.getByRole('button', { name: 'Add row', exact: true }).click();
  await output.getByRole('combobox', { name: 'Row 2, amount type', exact: true }).selectOption('boolean');
  await output.getByRole('combobox', { name: 'Row 2, amount value', exact: true }).selectOption('true');
  await output.getByRole('button', { name: 'Add row', exact: true }).click();
  await output.getByRole('combobox', { name: 'Row 3, name type', exact: true }).selectOption('string');
  await output.getByRole('combobox', { name: 'Row 3, amount type', exact: true }).selectOption('boolean');
  await output.getByRole('button', { name: 'Add column', exact: true }).click();
  await output.getByRole('button', { name: 'Remove column 3', exact: true }).click();
  await output.getByRole('button', { name: 'Add row', exact: true }).click();
  await output.getByRole('button', { name: 'Remove row 4', exact: true }).click();
  await page.getByRole('button', { name: 'Add dataset', exact: true }).click();
  await page.getByRole('button', { name: 'Remove selected dataset', exact: true }).click();

  await page.getByRole('tab', { name: 'Hints', exact: true }).click();
  await page.getByRole('button', { name: 'Add hint', exact: true }).click();
  await page.getByRole('textbox', { name: 'Hint 4', exact: true }).fill('Check the unmatched reader before choosing a join.');
  await page.getByRole('button', { name: 'Remove hint 2', exact: true }).click();
  await page.getByRole('button', { name: 'Add alternative repair', exact: true }).click();
  const repair = 'SELECT r.name, l.city FROM Readers r LEFT JOIN Locations l ON l.reader_id = r.id';
  await page.getByRole('textbox', { name: 'Alternative repair 1', exact: true }).fill(repair);
  await page.getByRole('button', { name: 'Add alternative repair', exact: true }).click();
  await page.getByRole('button', { name: 'Remove alternative repair 2', exact: true }).click();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/competitions\/incidents\/\d+$/);
  const incidentId = Number(page.url().split('/').pop());
  const saved = await (await request.get(`${api}/api/v1/admin/competition-incidents/${incidentId}`, { headers })).json();
  expect(saved.document.title).toBe('Structured editor authoring');
  expect(saved.document.complaint).toBe(complaint);
  expect(saved.document.difficulty).toBe('medium');
  expect(saved.document.components).toHaveLength(2);
  expect(saved.document.components[0]).toMatchObject({ id: 'directory', label: 'Reader directory updated', order_sensitive: true, numeric_tolerance: 0.005 });
  expect(saved.document.scenarios).toHaveLength(4);
  expect(saved.document.scenarios.filter((item: { visible: boolean }) => item.visible)).toHaveLength(1);
  const dataset = saved.document.scenarios.find((item: { label: string }) => item.label === 'Extra boundaries');
  expect(dataset.visible).toBe(true);
  expect(dataset.approved_outputs.directory).toEqual({ columns: ['name', 'amount'], rows: [[' 001 ', 3.5], [null, true], ['', false]] });
  for (const item of saved.document.scenarios) expect(Object.keys(item.approved_outputs).sort()).toEqual(['directory', 'summary']);
  expect(saved.document.checkpoints).toHaveLength(3);
  expect(saved.document.checkpoints[2]).toBe('Check the unmatched reader before choosing a join.');
  expect(saved.document.alternative_repairs).toEqual([repair]);
  expect(saved.document.oracle_confirmed).toBe(false);

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Incident title', exact: true })).toHaveValue('Structured editor authoring');
  await page.getByRole('tab', { name: 'Test datasets', exact: true }).click();
  await page.getByRole('navigation', { name: 'Test datasets', exact: true }).getByRole('button', { name: 'Extra boundaries Student example', exact: true }).click();
  await expect(output.getByRole('spinbutton', { name: 'Row 1, amount value', exact: true })).toHaveValue('3.5');
  await output.getByRole('spinbutton', { name: 'Row 1, amount value', exact: true }).fill('4.25');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Incident draft saved. Published versions remain unchanged.', { exact: true })).toBeVisible();
  const updated = await (await request.get(`${api}/api/v1/admin/competition-incidents/${incidentId}`, { headers })).json();
  expect(updated.document.scenarios.find((item: { id: string }) => item.id === dataset.id).approved_outputs.directory.rows[0][1]).toBe(4.25);
  await page.screenshot({ path: 'test-results/incident-form-datasets-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/incident-form-datasets-mobile.png', fullPage: true });
});
