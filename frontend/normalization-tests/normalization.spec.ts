import { expect, test, type Page } from '@playwright/test';

const api = 'http://127.0.0.1:8019';

async function login(page: Page, role: 'student' | 'staff') {
  const { token } = await (await page.request.get(`${api}/test-token/${role}`)).json();
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
}

async function choose(page: Page, label: string, values: readonly string[]) {
  const control = page.getByRole('textbox', { name: label, exact: true });
  for (const value of values) {
    // Searchable pickers accept typing. The FD controls use Mantine's keyboard
    // shortcut to open their non-searchable list.
    if (label.startsWith('Table ')) {
      await control.fill(value);
    } else {
      await control.press('Space');
    }
    await page.getByRole('option', { name: value, exact: true }).click();
    await page.keyboard.press('Escape');
  }
}

async function submit(page: Page) {
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Evaluate both sections', exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  // The production bundle uses its configured API origin. Route only the test
  // browser's requests to the disposable real backend, preserving JWT headers.
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
});

test('normalization outage leaves existing SQL and ERD problems available', async ({ page }) => {
  await login(page, 'student');
  const { token } = await (await page.request.get(`${api}/test-token/staff`)).json();
  const headers = { Authorization: `Bearer ${token}` };
  const sql = await page.request.post(`${api}/api/v1/questions`, { headers, data: {
    title: 'SQL outage regression', description: 'Select one', difficulty: 'easy',
    schema_sql: 'CREATE TABLE t (id INTEGER);', sample_data_sql: 'INSERT INTO t VALUES (1);', correct_answer_query: 'SELECT id FROM t',
  } });
  expect(sql.ok()).toBeTruthy();
  expect((await page.request.post(`${api}/api/v1/questions/${(await sql.json()).id}/publish`, { headers })).ok()).toBeTruthy();
  const erd = await page.request.post(`${api}/api/v1/er-diagram/questions`, { headers, multipart: {
    title: 'ERD outage regression', problem_statement: 'An entity', notation: 'Chen', difficulty_label: 'Easy',
    difficulty_rationale: 'One entity', rubric_md: 'Entity 1 mark', rubric_json: '{}', instruction_history: '[]',
  } });
  expect(erd.ok()).toBeTruthy();
  expect((await page.request.post(`${api}/api/v1/er-diagram/questions/${(await erd.json()).id}/publish`, { headers })).ok()).toBeTruthy();
  await page.route('**/api/v1/normalization/**', route => route.fulfill({ status: 503, json: { detail: 'Simulated normalization outage' } }));
  await page.goto('/student');
  await expect(page.getByText('Normalization questions are temporarily unavailable. You can still use the other question types.', { exact: true })).toBeVisible();
  await expect(page.getByText('SQL outage regression', { exact: true })).toBeVisible();
  await expect(page.getByText('ERD outage regression', { exact: true })).toBeVisible();
  await login(page, 'staff');
  await page.goto('/admin/problems');
  await expect(page.getByText('Normalization questions are temporarily unavailable. You can still use the other problem types.', { exact: true })).toBeVisible();
  await expect(page.getByText('SQL outage regression', { exact: true })).toBeVisible();
  await expect(page.getByText('ERD outage regression', { exact: true })).toBeVisible();
});

test('shared Problems, composite submission, immutable reopen, and draft restoration', async ({ page }, testInfo) => {
  await login(page, 'student');
  await page.goto('/student');
  await page.getByRole('button', { name: /^Normalization\s/ }).click();
  await page.getByText('Normalization browser exercise', { exact: true }).click();
  await expect(page).toHaveURL(/student\/workspace\/1\?type=normalization/);
  await choose(page, 'FD 1 determinant', ['A']);
  await choose(page, 'FD 1 dependent', ['B']);
  await page.getByRole('button', { name: 'Propose A as key', exact: true }).click();
  await expect(page.getByLabel('Assumptions', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Propose A as key', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await submit(page);
  await expect(page.getByLabel('Overall score: 50%', { exact: true })).toBeVisible();
  await page.getByText('Request staff review', { exact: true }).click();
  await page.getByLabel('Request staff review of FD interpretation').fill('Please explain the accepted interpretation.');
  await page.getByRole('button', { name: 'Request review', exact: true }).click();
  await expect(page.getByText(/Review requested —/)).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Reopen copy', exact: true }).first().click();
  const confirmation = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Replace current draft?' }) });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Reopen copy' }).click();
  await expect(page.getByRole('button', { name: 'Propose A as key', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('normalization-workspace.png'), fullPage: true });
});

test('student workspace tools and deterministic grade', async ({ page }, testInfo) => {
  await login(page, 'student');
  await page.goto('/student/workspace/2?type=normalization');
  const results = page.getByRole('tab', { name: 'Results' });
  const history = page.getByRole('tab', { name: 'History' });
  await expect(results).toHaveAttribute('aria-selected', 'true');
  await history.hover();
  await expect(history).toHaveCSS('background-color', 'rgb(245, 245, 245)');
  await expect(history).toHaveCSS('font-size', '14px');
  await expect(results).toHaveCSS('background-color', 'rgb(247, 244, 252)');
  await expect(results).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tablist', { name: 'Workspace tools' }).screenshot({
    path: testInfo.outputPath('normalization-tab-hover.png'), animations: 'disabled',
  });
  await results.press('ArrowRight');
  await expect(history).toHaveAttribute('aria-selected', 'true');
  await history.press('ArrowRight');
  await expect(page.getByText('Ask Bagheera is not configured on this server.')).toBeVisible();
  const divider = page.getByRole('separator', { name: 'Resize workspace tools panel' });
  for (let i = 0; i < 6; i++) await divider.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '240');
  const tablist = page.getByRole('tablist', { name: 'Workspace tools' });
  await expect.poll(() => tablist.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await divider.dblclick();
  await expect(divider).toHaveAttribute('aria-valuenow', '360');
  await choose(page, 'FD 1 determinant', ['A']); await choose(page, 'FD 1 dependent', ['B']);
  await page.getByRole('button', { name: 'Add functional dependency', exact: true }).click();
  await choose(page, 'FD 2 determinant', ['C']); await choose(page, 'FD 2 dependent', ['A']);
  await page.locator('.react-flow__node').first().locator('strong').click();
  await page.getByRole('button', { name: 'Decompose', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Build', exact: true })).toHaveCount(0);
  const canvas = page.getByRole('region', { name: 'Normalization canvas' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(canvas.getByRole('group', { name: 'Table 1', exact: true })).toBeVisible();
  const firstPicker = canvas.getByRole('textbox', { name: 'Table 1 attributes', exact: true });
  await firstPicker.fill('A');
  await expect(page.getByRole('option', { name: 'A', exact: true })).toBeVisible();
  await firstPicker.press('ArrowDown');
  await firstPicker.press('Enter');
  await firstPicker.press('Escape');
  await expect(canvas.getByRole('group', { name: 'Table 1', exact: true }).getByText('A', { exact: true })).toBeVisible();
  await choose(page, 'Table 1 attributes', ['B']);
  await choose(page, 'Table 2 attributes', ['A', 'C']);
  await page.getByRole('button', { name: 'Save step', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('button', { name: 'Auto-layout' }).click();
  await page.locator('.react-flow__node').nth(1).getByRole('button', { name: 'Propose A as key' }).click();
  await page.locator('.react-flow__node').nth(2).getByRole('button', { name: 'Propose C as key' }).click();
  await expect(page.getByText(/candidate keys/)).toHaveCount(0);
  await submit(page);
  await expect(page.getByLabel('Overall score: 100%', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('normalization-result.png'), fullPage: true, animations: 'disabled' });
  const normalizationDetails = page.locator('summary').filter({ hasText: /^Normalization\s*100%$/ });
  await expect(normalizationDetails).toBeVisible();
  await normalizationDetails.click();
  await expect(page.getByLabel('Lossless join: Met')).toBeVisible();
  await normalizationDetails.click();
  await expect(page.getByLabel('Lossless join: Met')).toBeHidden();
  await history.click();
  await expect(page.getByRole('button', { name: 'View submission result' }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('normalization-history.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'View submission result' }).first().click();
  await expect(results).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Overall score: 100%', { exact: true })).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('normalization-narrow.png'), fullPage: true, animations: 'disabled' });
});

test('one 3NF canvas step can branch into three final tables', async ({ page }, testInfo) => {
  const { token } = await (await page.request.get(`${api}/test-token/staff`)).json();
  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post(`${api}/api/v1/normalization/questions`, { headers, data: {
    title: 'Three tables in one step', difficulty: 'easy', scenario: 'Normalize R.',
    relation_name: 'R', attributes: ['A', 'B', 'C', 'D'], target_normal_form: '3NF',
    statements: [{ id: 'S1', text: 'A determines B.' }, { id: 'S2', text: 'C determines B.' }],
    approved_fds: [{ lhs: ['A'], rhs: ['B'] }, { lhs: ['C'], rhs: ['B'] }],
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  expect((await page.request.post(`${api}/api/v1/normalization/questions/${id}/publish`, { headers })).ok()).toBeTruthy();
  await login(page, 'student');
  await page.goto(`/student/workspace/${id}?type=normalization`);
  await choose(page, 'FD 1 determinant', ['A']); await choose(page, 'FD 1 dependent', ['B']);
  await page.getByRole('button', { name: 'Add functional dependency', exact: true }).click();
  await choose(page, 'FD 2 determinant', ['C']); await choose(page, 'FD 2 dependent', ['B']);
  await page.locator('.react-flow__node').first().locator('strong').click();
  await page.getByRole('button', { name: 'Decompose', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Decompose', exact: true }).click();
  await page.getByRole('button', { name: 'Add table', exact: true }).click();
  await page.getByRole('button', { name: 'Remove table 3', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('button', { name: 'Add table', exact: true }).click();
  await page.getByRole('region', { name: 'Normalization canvas' }).screenshot({ path: testInfo.outputPath('draft-cards.png'), animations: 'disabled' });
  await page.getByRole('textbox', { name: 'Table 1 attributes', exact: true }).click();
  await expect(page.getByRole('option', { name: 'A', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('attribute-menu.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  for (const [name, attributes] of [['Table 1', 'AB'], ['Table 2', 'BC'], ['Table 3', 'ACD']]) {
    await choose(page, `${name} attributes`, Array.from(attributes));
  }
  await page.getByRole('region', { name: 'Normalization canvas' }).screenshot({ path: testInfo.outputPath('selected-attributes.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Save step', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  await page.getByRole('button', { name: 'Auto-layout' }).click();
  for (const [index, key] of [[1, 'A'], [2, 'C'], [3, 'ACD']] as const) {
    for (const attribute of key) {
      await page.locator('.react-flow__node').nth(index).getByRole('button', { name: `Propose ${attribute} as key`, exact: true }).click();
    }
  }
  await submit(page);
  await expect(page.getByLabel('Overall score: 100%', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  await page.setViewportSize({ width: 390, height: 844 });
  const canvas = page.getByRole('region', { name: 'Normalization canvas' });
  const selectedTable = canvas.locator('.react-flow__node').nth(1);
  await selectedTable.locator('strong').click();
  await expect(canvas.getByRole('toolbar', { name: 'Canvas tools' })
    .getByRole('button', { name: 'Decompose', exact: true })).toBeEnabled();
  const split = selectedTable.getByRole('button', { name: 'Decompose R1', exact: true });
  const tableBounds = (await selectedTable.boundingBox())!;
  const splitBounds = (await split.boundingBox())!;
  expect(splitBounds.y).toBeGreaterThan(tableBounds.y + tableBounds.height);
  await split.click();
  await choose(page, 'Table 1 attributes', ['A']);
  await expect(canvas.getByRole('group', { name: 'Table 1', exact: true }).getByText('A', { exact: true })).toBeVisible();
  await canvas.screenshot({ path: testInfo.outputPath('narrow-canvas.png'), animations: 'disabled' });
  await canvas.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(canvas.locator('.react-flow__node')).toHaveCount(4);
});

test('bank question checks the 3NF prime-attribute exception and the original key', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/student');
  await page.getByText('Coaching Assignments · 3NF', { exact: true }).click();
  await expect(page).toHaveURL(/type=normalization/);
  await choose(page, 'FD 1 determinant', ['LearnerID', 'TopicID']);
  await choose(page, 'FD 1 dependent', ['CoachID']);
  await page.getByRole('button', { name: 'Add functional dependency', exact: true }).click();
  await choose(page, 'FD 2 determinant', ['CoachID']);
  await choose(page, 'FD 2 dependent', ['TopicID']);
  const canvas = page.getByRole('region', { name: 'Normalization canvas' });
  await canvas.getByRole('button', { name: 'Propose LearnerID as key' }).click();
  await canvas.getByRole('button', { name: 'Propose CoachID as key' }).click();
  await canvas.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Keep the original table' }).check();
  await page.getByRole('button', { name: 'Evaluate both sections', exact: true }).click();
  await expect(page.getByLabel('Overall score: 100%', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Reopen copy', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen copy', exact: true }).click();
  await expect(canvas.getByRole('button', { name: 'Propose CoachID as key' })).toHaveAttribute('aria-pressed', 'true');
});

test('bank clinic question keeps tall table cards clear through two splits', async ({ page }, testInfo) => {
  await login(page, 'student');
  await page.goto('/student');
  await page.getByText('Clinic Room and Doctor Scheduling', { exact: true }).click();
  await expect(page).toHaveURL(/type=normalization/);
  const clauses = [
    [['AppointmentID'], ['PatientID', 'DoctorID', 'VisitDate', 'VisitTime', 'RoomNo']],
    [['PatientID'], ['PatientName']],
    [['DoctorID'], ['DoctorName']],
    [['DoctorID', 'VisitDate', 'VisitTime'], ['AppointmentID']],
    [['RoomNo', 'VisitDate', 'VisitTime'], ['AppointmentID']],
  ];
  for (const [i, [lhs, rhs]] of clauses.entries()) {
    if (i) await page.getByRole('button', { name: 'Add functional dependency', exact: true }).click();
    await choose(page, `FD ${i + 1} determinant`, lhs);
    await choose(page, `FD ${i + 1} dependent`, rhs);
  }
  const canvas = page.getByRole('region', { name: 'Normalization canvas' });
  const nodes = canvas.locator('.react-flow__node');
  const visit = ['AppointmentID', 'PatientID', 'DoctorID', 'DoctorName', 'VisitDate', 'VisitTime', 'RoomNo'];
  for (const [parent, children] of [[0, [['PatientID', 'PatientName'], visit]], [2, [['DoctorID', 'DoctorName'], visit.filter(a => a !== 'DoctorName')]]] as const) {
    await nodes.nth(parent).locator('strong').click();
    await canvas.getByRole('button', { name: 'Decompose', exact: true }).click();
    for (const [i, attrs] of children.entries()) {
      await choose(page, `Table ${i + 1} attributes`, attrs);
    }
    await canvas.getByRole('button', { name: 'Save step' }).click();
  }
  await expect(nodes).toHaveCount(5);
  await canvas.getByRole('button', { name: 'Auto-layout' }).click();
  // The layout must reserve space for the measured eight-column root.
  await expect.poll(async () => {
    const root = await nodes.first().boundingBox();
    const child = await nodes.nth(2).boundingBox();
    return root && child ? child.y - (root.y + root.height) : -1;
  }).toBeGreaterThan(0);
  for (const [index, key] of [[1, 'PatientID'], [3, 'DoctorID'], [4, 'AppointmentID']] as const) {
    await nodes.nth(index).getByRole('button', { name: `Propose ${key} as key`, exact: true }).click();
  }
  await canvas.screenshot({ path: testInfo.outputPath('clinic-canvas.png'), animations: 'disabled' });
  await submit(page);
  await expect(page.getByLabel('Overall score: 100%', { exact: true })).toBeVisible();
});

test('students can inspect the sample rows used to reject an FD', async ({ page }) => {
  const { token } = await (await page.request.get(`${api}/test-token/staff`)).json();
  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post(`${api}/api/v1/normalization/questions`, { headers, data: {
    title: 'Dispatch examples', difficulty: 'easy', scenario: 'Each route has one depot.',
    relation_name: 'ROUTE', attributes: ['Route', 'Depot'], target_normal_form: 'BCNF',
    statements: [{ id: 'S1', text: 'A route determines its depot. A depot can serve several routes.' }],
    approved_fds: [{ lhs: ['Route'], rhs: ['Depot'] }],
    sample_rows: [{ Route: 'R1', Depot: 'D1' }, { Route: 'R2', Depot: 'D1' }],
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  expect((await page.request.post(`${api}/api/v1/normalization/questions/${id}/publish`, { headers })).ok()).toBeTruthy();
  await login(page, 'student');
  await page.goto(`/student/workspace/${id}?type=normalization`);
  await page.getByText('Sample data used in grading').click();
  await expect(page.getByRole('table').getByRole('cell', { name: 'R2', exact: true })).toBeVisible();
  await choose(page, 'FD 1 determinant', ['Depot']);
  await choose(page, 'FD 1 dependent', ['Route']);
  await submit(page);
  await expect(page.getByText(/contradicts sample rows 1 and 2/)).toBeAttached();
});

test('correct saved model FDs display full FD marks before decomposition is finished', async ({ page }) => {
  await login(page, 'student');
  const { token } = await (await page.request.get(`${api}/test-token/staff`)).json();
  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post(`${api}/api/v1/normalization/questions`, { headers, data: {
    title: 'Tutorial 4 Q1: Medical Clinic Appointments', difficulty: 'medium', scenario: 'A medical clinic stores appointment, patient, doctor, and room information in one relation.',
    relation_name: 'CLINIC_APPOINTMENT', attributes: ['AppointmentID', 'PatientID', 'PatientName', 'DoctorID', 'DoctorName', 'AppointmentDate', 'AppointmentTime', 'RoomNo'],
    statements: [{ id: 'S1', text: 'Every appointment has one patient, one doctor, one date, one time, and one room.' },
      { id: 'S2', text: 'A patient ID identifies one patient name.' }, { id: 'S3', text: 'A doctor ID identifies one doctor name.' },
      { id: 'S4', text: 'A doctor cannot attend more than one appointment at the same date and time.' },
      { id: 'S5', text: 'A room cannot hold more than one appointment at the same date and time.' }],
    sample_rows: [], target_normal_form: '3NF', approved_fds: [
      { lhs: ['AppointmentID'], rhs: ['PatientID', 'DoctorID', 'AppointmentDate', 'AppointmentTime', 'RoomNo'] },
      { lhs: ['PatientID'], rhs: ['PatientName'] },
      { lhs: ['DoctorID'], rhs: ['DoctorName'] },
      { lhs: ['DoctorID', 'AppointmentDate', 'AppointmentTime'], rhs: ['AppointmentID'] },
      { lhs: ['RoomNo', 'AppointmentDate', 'AppointmentTime'], rhs: ['AppointmentID'] },
    ], semantic_judge_enabled: false,
  } });
  expect(created.ok()).toBeTruthy();
  const id = (await created.json()).id;
  expect((await page.request.post(`${api}/api/v1/normalization/questions/${id}/publish`, { headers })).ok()).toBeTruthy();
  const saved = await (await page.request.get(`${api}/api/v1/normalization/questions/${id}/authoring`, { headers })).json();
  await page.goto(`/student/workspace/${id}?type=normalization`);
  for (const [index, fd] of saved.approved_fds.entries()) {
    if (index) await page.getByRole('button', { name: 'Add functional dependency', exact: true }).click();
    await choose(page, `FD ${index + 1} determinant`, fd.lhs);
    await choose(page, `FD ${index + 1} dependent`, fd.rhs);
  }
  const response = page.waitForResponse(r => r.url().endsWith(`/normalization/questions/${id}/submissions`) && r.request().method() === 'POST');
  await submit(page);
  const reply = await response;
  expect(reply.request().postDataJSON().functional_dependencies).toEqual(saved.approved_fds);
  const result = (await reply.json()).result;
  expect(result.fd_evaluation.formal_evidence.logically_equivalent).toBe(true);
  expect(result.score.fd_percent).toBe(100);
  const scoreCard = page.getByRole('tabpanel', { name: 'Results' }).locator('summary').filter({ hasText: /^Functional dependencies\s*100%$/ });
  await expect(scoreCard.getByText('100%', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'View submission result', exact: true }).click();
  await expect(scoreCard.getByText('100%', { exact: true })).toBeVisible();
});

test('Bagheera starter, keyboard composer, retry, and tab memory', async ({ page }, testInfo) => {
  await login(page, 'student');
  let sent = 0;
  const hint = 'Pick a rule that says one value identifies another. What must stay the same across rows?';
  await page.route('**/api/v1/normalization/questions/2/bagheera', route => route.fulfill({
    json: { available: true, reason: null },
  }));
  // Exercise the browser states with a controlled provider response.
  await page.route('**/api/v1/normalization/questions/2/bagheera/chat', route => {
    sent++;
    return sent === 1
      ? route.fulfill({ status: 503, json: { detail: 'Ask Bagheera is temporarily unavailable.' } })
      : route.fulfill({ json: { reply: hint } });
  });
  await page.goto('/student/workspace/2?type=normalization');
  const tutor = page.getByRole('tab', { name: 'Ask Bagheera' });
  await tutor.click();
  await expect(page.getByRole('heading', { name: 'Where are you stuck?' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('bagheera-start.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Start from a business rule' }).click();
  const message = page.getByRole('textbox', { name: 'Message to Bagheera' });
  const prompt = 'How do I identify a determinant from a business rule?';
  await expect(message).toBeFocused();
  await expect(message).toHaveValue(prompt);
  await message.press('Shift+Enter');
  await expect(message).toHaveValue(prompt + '\n');
  expect(sent).toBe(0);
  await message.press('Enter');
  await expect(page.getByText('Ask Bagheera is temporarily unavailable.')).toBeVisible();
  await expect(message).toHaveValue(prompt + '\n');
  await page.getByRole('button', { name: 'Retry message' }).click();
  await expect(page.getByRole('log')).toContainText(hint);
  await expect(message).toHaveValue('');
  await page.getByRole('tab', { name: 'History' }).click();
  await tutor.click();
  await expect(page.getByRole('log')).toContainText(hint);
  await page.screenshot({ path: testInfo.outputPath('bagheera-conversation.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(message).toBeVisible();
  const panel = page.getByRole('tabpanel', { name: 'Ask Bagheera' });
  const bounds = await panel.boundingBox();
  expect(bounds?.width).toBeLessThanOrEqual(390);
  await panel.screenshot({ path: testInfo.outputPath('bagheera-narrow.png'), animations: 'disabled' });
});

test('assumptions appear only at submission when semantic interpretation is enabled', async ({ page }) => {
  await login(page, 'student');
  let enabled = false;
  await page.route('**/api/v1/normalization/questions/1', async route => {
    const response = await route.fetch({ url: `${api}/api/v1/normalization/questions/1` });
    await route.fulfill({ response, json: { ...await response.json(), semantic_judge_enabled: enabled } });
  });
  await page.goto('/student/workspace/1?type=normalization');
  await expect(page.getByLabel('Assumptions', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Assumptions', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue editing', exact: true }).click();
  enabled = true;
  await page.reload();
  await expect(page.getByLabel('Assumptions', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  const assumptions = page.getByRole('dialog').getByLabel('Assumptions', { exact: true });
  await expect(assumptions).toBeVisible();
  await assumptions.fill('A business-rule interpretation.');
  await page.getByRole('button', { name: 'Continue editing', exact: true }).click();
  await expect(page.getByLabel('Assumptions', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(assumptions).toHaveValue('A business-rule interpretation.');
});

test('staff authors in shared Problems and resolves an FD interpretation', async ({ page }) => {
  const { token } = await (await page.request.get(`${api}/test-token/student`)).json();
  const relation = { name: 'R', attributes: ['A', 'B'], primary_key: ['A'] };
  const seeded = await page.request.post(`${api}/api/v1/normalization/questions/1/submissions`, {
    headers: { Authorization: `Bearer ${token}` }, data: {
      exercise_id: '1', exercise_version: '1', target_normal_form: 'BCNF', request_key: crypto.randomUUID(),
      functional_dependencies: [{ lhs: ['A'], rhs: ['B'] }], assumption: '', relations: [relation],
      process: { workflow: 'recursive_decomposition', root: { node_id: 'root', ...relation }, steps: [] }, canvas_positions: [],
    },
  });
  expect(seeded.ok()).toBeTruthy();
  await login(page, 'staff');
  await page.goto('/admin/problems');
  await page.getByRole('button', { name: 'Create Question' }).click();
  await page.getByRole('menuitem', { name: 'Normalization question', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Staff authored normalization');
  await page.getByRole('textbox', { name: /^Scenario/ }).fill('Each A determines one B.');
  const attributes = page.getByRole('textbox', { name: 'Attributes', exact: true });
  await attributes.fill('A'); await attributes.press('Enter'); await attributes.fill('B'); await attributes.press('Enter');
  await page.getByLabel('Rule', { exact: true }).fill('Each A determines B.');
  await choose(page, 'Approved FD 1 determinant', ['A']); await choose(page, 'Approved FD 1 dependent', ['B']);
  await expect(page.getByLabel('Enable AI semantic interpretation for this question')).not.toBeChecked();
  await page.getByRole('button', { name: 'Save question', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: 'Staff authored normalization' });
  await expect(row).toBeVisible();
  await row.getByTitle('Publish (show to students)', { exact: true }).click();
  await expect(row.getByText('Published', { exact: true })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'Normalization browser exercise' }).getByTitle('Normalization analytics').click();
  await page.getByRole('button', { name: 'View submission', exact: true }).first().click();
  await page.getByLabel('Reason (required, visible in review history)').fill('FD interpretation confirmed by staff.');
  await page.getByRole('button', { name: 'Record staff decision' }).click();
  await expect(page.getByText(/Staff decision: accepted — FD interpretation confirmed/)).toBeVisible();
});

test('staff normalization dashboard shows class outcomes, questions, and students together', async ({ page }, testInfo) => {
  const { token } = await (await page.request.get(`${api}/test-token/student`)).json();
  const root = { name: 'R', attributes: ['A', 'B'], primary_key: ['A'] };
  const submitted = await page.request.post(`${api}/api/v1/normalization/questions/1/submissions`, {
    headers: { Authorization: `Bearer ${token}` }, data: {
      exercise_id: '1', exercise_version: '1', target_normal_form: 'BCNF', request_key: crypto.randomUUID(),
      functional_dependencies: [{ lhs: ['A'], rhs: ['B'] }], assumption: '', relations: [root],
      process: { workflow: 'recursive_decomposition', root: { node_id: 'root', ...root }, steps: [] }, canvas_positions: [],
    },
  });
  expect(submitted.ok()).toBeTruthy();

  await login(page, 'staff');
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Normalization', exact: true }).click();
  const questions = page.getByRole('region', { name: 'Questions', exact: true });
  const students = page.getByRole('region', { name: 'Students', exact: true });
  const outcomes = page.getByRole('region', { name: 'Submission outcomes' });
  await expect(outcomes.getByText('Other submissions')).toBeVisible();
  await expect(questions).toBeVisible();
  await expect(students).toBeVisible();

  const filtered = page.waitForResponse(response =>
    response.url().includes('/normalization/analytics/class?class_group=G1') && response.ok());
  await page.getByLabel('Class group', { exact: true }).selectOption('G1');
  await filtered;
  await expect(students.getByRole('row')).toHaveCount(2);
  await students.getByRole('button', { name: 'Student', exact: true }).press('Enter');
  await expect(students.getByRole('columnheader', { name: 'Student', exact: true })).toHaveAttribute('aria-sort', 'ascending');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe('normalization-analytics-G1.csv');
  await page.screenshot({ path: testInfo.outputPath('normalization-dashboard.png'), fullPage: true });

  await questions.getByRole('button', { name: 'View submissions for Normalization browser exercise' }).press('Enter');
  const detail = page.getByRole('dialog', { name: 'Submissions · Normalization browser exercise' });
  await expect(detail.getByLabel('Class group', { exact: true })).toHaveValue('G1');
  await expect(detail.getByRole('button', { name: 'View submission', exact: true }).first()).toBeVisible();
});

test('assessment wrapper hides all correctness feedback', async ({ page }) => {
  await login(page, 'student');
  const { token, clone_id } = await (await page.request.get(`${api}/test-token/student`)).json();
  const joined = await page.request.post(`${api}/api/v1/student-assessments/1/join`, { headers: { Authorization: `Bearer ${token}` }, data: {} });
  expect(joined.ok()).toBeTruthy();
  const tutor = `${api}/api/v1/normalization/questions/${clone_id}/bagheera`;
  const access = await page.request.get(tutor, { headers: { Authorization: `Bearer ${token}` } });
  expect(access.ok()).toBeTruthy();
  expect((await access.json()).available).toBe(false);
  const chat = await page.request.post(`${tutor}/chat`, {
    headers: { Authorization: `Bearer ${token}` }, data: { question_version: 1, message: 'Give me a hint.' },
  });
  expect(chat.status()).toBe(403);
  await page.goto(`/student/assessments/1/items/1/normalization-question?resourceId=${clone_id}&weight=100`);
  await expect(page.getByRole('tab', { name: 'Ask Bagheera' })).toHaveCount(0);
  await choose(page, 'FD 1 determinant', ['A']); await choose(page, 'FD 1 dependent', ['B']); await page.getByRole('button', { name: 'Propose A as key', exact: true }).click();
  await submit(page);
  await expect(page.getByText('Submitted successfully. Feedback is hidden for this question.')).toBeVisible();
  await expect(page.getByText(/Overall \d/)).toHaveCount(0);
  await expect(page.getByText(/candidate keys/)).toHaveCount(0);
});

test('student can resize the reading panel and highlight multiple passages in a business rule', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/student/workspace/2?type=normalization');
  const divider = page.getByRole('separator', { name: 'Resize question and FD sections' });
  await divider.press('ArrowDown');
  await expect(divider).toHaveAttribute('aria-valuenow', '53');
  await expect(page.getByRole('button', { name: 'Large text', exact: true })).toHaveCount(0);
  const firstRule = page.locator('li[data-rule="S1"]');
  async function highlight(rule: typeof firstRule, text: string) {
    await rule.evaluate((el, text) => {
      const start = el.textContent!.indexOf(text);
      if (start < 0) throw new Error(`Rule does not contain ${text}`);
      const end = start + text.length;
      const range = document.createRange();
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let offset = 0;
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        const next = offset + node.textContent!.length;
        if (start >= offset && start < next) range.setStart(node, start - offset);
        if (end <= next) {
          range.setEnd(node, end - offset);
          break;
        }
        offset = next;
      }
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, text);
    await page.getByRole('button', { name: 'Highlight selection' }).click();
  }

  await highlight(firstRule, 'one B');
  await highlight(firstRule, 'Each A');
  await expect(firstRule.locator('mark')).toHaveText(['Each A', 'one B']);
  await highlight(firstRule, 'A identifies');
  await expect(firstRule.locator('mark')).toHaveText(['Each A identifies', 'one B']);
  await highlight(page.locator('li[data-rule="S2"]'), 'Each C');
  await expect(page.locator('mark')).toHaveText(['Each A identifies', 'one B', 'Each C']);
  await expect(firstRule).toHaveText('Each A identifies one B.');
  await page.getByRole('button', { name: 'Clear highlights' }).click();
  await expect(page.locator('mark')).toHaveCount(0);
});
