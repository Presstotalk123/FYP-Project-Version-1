import { expect, test, type Page } from '@playwright/test';
import { resolve, sep } from 'node:path';
import { readFileSync } from 'node:fs';
import type { IncidentDocument } from '../src/types/competition.types';

const api = `http://127.0.0.1:${process.env.RESCUE_TEST_API_PORT || '8017'}`;

// Use the installed editor in browser tests, including its workers and styles.
// Production continues to use the configured Monaco loader.
test.beforeEach(async ({ context }) => {
  const root = resolve(__dirname, '../node_modules/monaco-editor/min/vs');
  await context.route(/^https:\/\/cdn\.jsdelivr\.net\/npm\/monaco-editor@[^/]+\/min\/vs\//, async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/min/vs/')[1]);
    const asset = resolve(root, relative);
    if (!asset.startsWith(root + sep)) return route.abort();
    await route.fulfill({ path: asset, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
});

async function editQuery(page: Page, sql: string) {
  const editor = page.locator('.monaco-editor');
  await expect(editor).toHaveCount(1, { timeout: 30000 });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(sql);
}

test('multi-stage story requires successful repairs and supports retrying unsolved stages', async ({ page, request }) => {
  test.setTimeout(120000);
  const pack = JSON.parse(readFileSync(resolve(__dirname, '../../backend/app/data/database_rescue_dev_competitions.json'), 'utf8')) as { incidents: { key: string; document: IncidentDocument }[] };
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const competitions = await (await request.get(`${api}/api/v1/competitions`, { headers })).json();
  const comp = competitions.find((row: { multi_stage: boolean }) => row.multi_stage);
  expect(comp).toBeTruthy();
  await page.goto('/login');
  await page.evaluate(value => localStorage.setItem('access_token', value), token);
  await page.goto(`/student/competitions/${comp.id}`);
  await page.getByRole('button', { name: 'Join competition', exact: true }).click();
  await page.getByRole('tab', { name: 'Stages', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open stage', exact: true })).toHaveCount(1);
  for (const stage of [2, 3]) await expect(page.getByRole('article', { name: `Stage ${stage}`, exact: true }).getByText('Locked', { exact: true })).toBeVisible();
  await page.goto(`/student/competitions/${comp.id}/incidents/gameplay%3A1`);
  await expect(page.getByText('Solve the previous stages before opening this stage.', { exact: true })).toBeVisible();
  await expect(page.locator('.monaco-editor')).toHaveCount(0);
  await page.getByRole('link', { name: 'Return to stages', exact: true }).click();
  await page.getByRole('link', { name: 'Open stage', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Competition story', exact: true })).toBeVisible();
  await page.getByLabel('Correct', { exact: true }).check();
  await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill('The original query lists pending donations, so it still needs to be fixed.');
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry stage 1', exact: true })).toBeVisible();
  let detail = await (await request.get(`${api}/api/v1/competitions/${comp.id}`, { headers })).json();
  expect(detail.participation.items.map((item: { locked: boolean }) => item.locked)).toEqual([false, true, true]);
  expect(detail.participation.participation_complete).toBe(false);
  await page.getByRole('button', { name: 'Retry stage 1', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toHaveValue('The original query lists pending donations, so it still needs to be fixed.');
  for (let stage = 1; stage <= 3; stage++) {
    const doc = pack.incidents.find(entry => entry.key === `S0${stage}`)!.document;
    await expect(page.getByRole('heading', { name: doc.title, exact: true })).toBeVisible();
    await page.getByLabel('Incorrect', { exact: true }).check();
    await editQuery(page, doc.components[0].reference_query);
    await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill(doc.fault_cause);
    await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
    await expect(page.getByText(`${Math.round(stage / 3 * 100)}% solved`, { exact: true })).toBeVisible();
    detail = await (await request.get(`${api}/api/v1/competitions/${comp.id}`, { headers })).json();
    expect(detail.participation.items[stage - 1].restored).toBe(true);
    if (stage < 3) {
      await page.getByRole('tab', { name: 'Stages', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Open stage', exact: true })).toHaveCount(1);
      await page.getByRole('link', { name: 'Open stage', exact: true }).click();
    }
  }
  await expect(page.getByRole('heading', { name: 'Complete', exact: true })).toBeVisible();
  expect(detail.participation.points).toBe(48.75);
  expect(detail.participation.participation_complete).toBe(true);
});

test('admins can reorder published stages before students join and create editable copies afterwards', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const competitions = await (await request.get(`${api}/api/v1/admin/competitions`, { headers })).json();
  const starter = competitions.find((row: { config: { multi_stage: boolean } }) => row.config.multi_stage);
  const ids = starter.config.missions as number[];
  await page.goto('/login');
  await page.evaluate(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('link', { name: 'Create multi-stage competition', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create a multi-stage competition', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Competition type', exact: true })).toHaveValue('multi-stage');
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Browser test: food-drive stages');
  await page.getByRole('textbox', { name: 'Shared story', exact: true }).fill(starter.description);
  await page.getByRole('textbox', { name: 'Topic', exact: true }).fill(starter.topic);
  const questions = page.getByRole('listbox', { name: 'Stage questions', exact: true });
  for (let count = 1; count <= 3; count++) await questions.selectOption(ids.slice(0, count).map(String));
  await page.getByRole('button', { name: 'Move stage 3 up', exact: true }).click();
  const order = page.getByRole('list', { name: 'Stage order', exact: true });
  await expect(order.getByRole('listitem').nth(1)).toContainText('S03 - Food drive: schedule bulk pickups');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/competitions\/\d+$/);
  const id = Number(new URL(page.url()).pathname.split('/').pop());
  const saved = await (await request.get(`${api}/api/v1/admin/competitions/${id}`, { headers })).json();
  expect(saved.config.multi_stage).toBe(true);
  expect(saved.config.missions).toEqual([ids[0], ids[2], ids[1]]);
  await page.getByRole('button', { name: 'Publish multi-stage competition', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Multi-stage competition published.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move stage 2 down', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Move stage 2 down', exact: true }).click();
  await expect(order.getByRole('listitem').nth(1)).toContainText('S02 - Food drive: keep every collection centre');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Competition changes saved.' })).toBeVisible();
  await page.reload();
  await expect(order.getByRole('listitem').nth(1)).toContainText('S02 - Food drive: keep every collection centre');
  const studentToken = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const studentHeaders = { Authorization: `Bearer ${studentToken}` };
  const joined = await (await request.post(`${api}/api/v1/competitions/${id}/join`, { headers: studentHeaders })).json();
  const firstStage = await (await request.get(`${api}/api/v1/competition-sessions/${joined.participation_id}/items/gameplay:0`, { headers: studentHeaders })).json();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Move stage 2 up', exact: true })).toBeDisabled();
  await expect(page.getByText('Students have joined this competition.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Create editable copy', exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(`/admin/competitions/${id}$`));
  await expect(page.getByRole('heading', { name: 'Browser test: food-drive stages (copy)', exact: true })).toBeVisible();
  const copyId = Number(new URL(page.url()).pathname.split('/').pop());
  await page.getByRole('button', { name: 'Move stage 3 up', exact: true }).click();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Competition draft saved.' })).toBeVisible();
  await page.reload();
  await expect(order.getByRole('listitem').nth(1)).toContainText('S03 - Food drive: schedule bulk pickups');
  const copy = await (await request.get(`${api}/api/v1/admin/competitions/${copyId}`, { headers })).json();
  expect(copy.published).toBe(false);
  expect(copy.config.missions).toEqual([ids[0], ids[2], ids[1]]);
  const original = await (await request.get(`${api}/api/v1/admin/competitions/${id}`, { headers })).json();
  expect(original.config.missions).toEqual(ids);
  const originalStage = await (await request.get(`${api}/api/v1/competition-sessions/${joined.participation_id}/items/gameplay:0`, { headers: studentHeaders })).json();
  expect(originalStage.title).toBe(firstStage.title);
});

test('practice is prominent, repeatable and editable by admins', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.goto('/login');
  await page.evaluate(value => localStorage.setItem('access_token', value), token);
  await page.goto('/student/competitions');
  const card = page.getByRole('article', { name: 'Practice competition', exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByText(/3 Easy questions.*Unlimited attempts/)).toBeVisible();
  await card.getByRole('link', { name: 'Enter practice', exact: true }).click();
  await page.getByRole('button', { name: 'Start practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Keep practising', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start your first mission', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(3);
  await page.getByRole('link', { name: 'Open mission', exact: true }).first().click();
  await page.getByLabel('Incorrect', { exact: true }).check();
  await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill('The pass list needs scores greater than or equal to 50. The current less-than comparison shows failing students.');
  await editQuery(page, 'SELECT name, score FROM PracticeScores WHERE score >= 50');
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByText('1 / 3 answers submitted', { exact: true })).toBeVisible();
  const detailUrl = page.url().split('?')[0];
  const compId = Number(new URL(detailUrl).pathname.split('/').pop());
  const first = await (await request.get(`${api}/api/v1/competitions/${compId}`, { headers })).json();
  expect(first.participation.points).toBe(9.75);
  await page.getByRole('button', { name: 'Start new attempt', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Keep practising', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(3);
  await page.getByRole('link', { name: 'Open mission', exact: true }).first().click();
  await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toHaveValue('');
  const fresh = await (await request.get(`${api}/api/v1/competitions/${compId}`, { headers })).json();
  expect(fresh.participation.points).toBe(0);
  expect(fresh.participation.items[0].key).not.toBe(first.participation.items[0].key);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/student/competitions');
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  const staffToken = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.evaluate(value => localStorage.setItem('access_token', value), staffToken);
  await page.goto('/admin/competitions');
  await page.getByRole('link', { name: 'Edit practice competition', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeEditable();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Practice competition - edited');
  await expect(page.getByRole('link', { name: 'Edit The wrong pass list', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save practice competition', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Practice competition saved.' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Practice competition - edited');
  await page.evaluate(value => localStorage.setItem('access_token', value), token);
  await page.goto('/student/competitions');
  await expect(card.getByRole('heading', { name: 'Practice competition - edited', exact: true })).toBeVisible();
});

test('admins can create and publish a replacement practice competition after deletion', async ({ page, request }) => {
  const staffToken = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const staffHeaders = { Authorization: `Bearer ${staffToken}` };
  await page.goto('/login');
  await page.evaluate(value => localStorage.setItem('access_token', value), staffToken);
  await page.goto('/admin/competitions');
  await expect(page.getByRole('link', { name: 'Create practice competition', exact: true })).toBeVisible();
  const competitions = await (await request.get(`${api}/api/v1/admin/competitions`, { headers: staffHeaders })).json();
  const starter = competitions.find((comp: { config: { practice: boolean } }) => comp.config.practice);
  expect(starter).toBeTruthy();
  expect((await request.delete(`${api}/api/v1/admin/competitions/${starter.id}`, { headers: staffHeaders })).ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Edit practice competition', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Create practice competition', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create a practice competition', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Competition type', exact: true })).toHaveValue('practice');
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Replacement practice competition');
  await page.getByRole('textbox', { name: 'Topic', exact: true }).fill(starter.topic);
  await page.getByRole('listbox', { name: 'Easy questions (select exactly three)', exact: true }).selectOption(starter.config.missions.map(String));
  await page.getByRole('button', { name: 'Save practice competition', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/competitions\/\d+$/);
  const replacementId = Number(new URL(page.url()).pathname.split('/').pop());
  expect(replacementId).not.toBe(starter.id);
  await page.getByRole('button', { name: 'Publish practice competition', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Practice competition published for all students.' })).toBeVisible();

  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const prominent = await (await request.get(`${api}/api/v1/competitions/practice`, { headers })).json();
  expect(prominent.id).toBe(replacementId);
  await page.evaluate(value => localStorage.setItem('access_token', value), token);
  await page.goto('/student/competitions');
  const card = page.getByRole('article', { name: 'Practice competition', exact: true });
  await expect(card.getByRole('heading', { name: 'Replacement practice competition', exact: true })).toBeVisible();
  await card.getByRole('link', { name: 'Enter practice', exact: true }).click();
  await page.getByRole('button', { name: 'Start practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Keep practising', exact: true })).toBeVisible();
  await expect(page.getByText(/Practice attempt \d+/)).toHaveCount(0);
  const detail = await (await request.get(`${api}/api/v1/competitions/${replacementId}`, { headers })).json();
  expect(detail.participation).not.toHaveProperty('practice_attempt');
});

test('presentation missions open directly, autosave, judge repairs and complete participation', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/student/competitions');
  await expect(page.getByRole('heading', { name: 'Find the fault. Restore the feature.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Competition', exact: true })).toBeVisible();
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Database Rescue: Joins', exact: true }) }).getByRole('link', { name: 'View competition' }).click();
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
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByText('Submit a component and short explanation.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/incidents\//);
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
  const easyRepair = 'SELECT s.student_name, d.department_name FROM Students s JOIN Departments d ON s.department_id=d.department_id ORDER BY s.student_id';
  await editQuery(page, easyRepair);
  await page.getByRole('button', { name: 'Check repair across scenarios', exact: true }).click();
  await expect(page.getByText('The repair passes all required checks. Points are awarded when you submit your answer.')).toBeVisible();
  await page.getByLabel('Correct', { exact: true }).check();
  await expect(page.getByText('The repair passes all required checks. Points are awarded when you submit your answer.')).toHaveCount(0);
  await page.getByLabel('Incorrect', { exact: true }).check();
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page).toHaveURL('/student/competitions/1?tab=dashboard');
  await expect(page.getByRole('tab', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('1 / 2 answers submitted', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Answers submitted', exact: true })).toHaveAttribute('value', '1');
  let detail = await (await request.get(`${api}/api/v1/competitions/1`, { headers })).json();
  expect(detail.participation.points).toBe(9.75);
  expect(detail.participation.items[0].submitted).toBe(true);
  expect(detail.participation.participation_complete).toBe(false);
  await expect(page.getByRole('heading', { name: 'Explanation grade: 9/10', exact: true })).toBeVisible();
  await expect(page.getByText('Answer points: 9.75/10', { exact: true })).toBeVisible();
  await expect(page.getByText('Fault diagnosis: 4/5', { exact: true })).toBeVisible();
  await expect(page.getByText('Effect on application results: 5/5', { exact: true })).toBeVisible();
  await expect(page.getByText('Diagnosis feedback:', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Answer points: 9.75/10', { exact: true })).toBeVisible();
  await page.goto('/student/competitions/1/incidents/gameplay%3A0');
  await expect(page).toHaveURL('/student/competitions/1?tab=dashboard');
  await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toHaveCount(0);
  const base = `${api}/api/v1/competition-sessions/${detail.participation.id}/items/gameplay:0`;
  expect((await request.put(`${base}/draft`, { headers, data: { revision: 1, report: { explanation: 'changed after submission' } } })).status()).toBe(409);
  expect((await request.post(`${base}/submissions`, { headers, data: { revision: 1, request_key: 'second-browser-attempt' } })).status()).toBe(409);
  await page.getByRole('tab', { name: 'Missions', exact: true }).click();
  const locked = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Empty student directory', exact: true }) });
  await expect(locked.getByRole('link')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();


  await page.getByRole('button', { name: 'Continue missions', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Mission status', exact: true })).toHaveValue('required');
  await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(1);
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Missing residents', exact: true }) }).getByRole('link', { name: 'Open mission', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Missing residents', exact: true })).toBeVisible();
  await page.getByLabel('Incorrect', { exact: true }).check();
  await editQuery(page, "SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM Residents r LEFT JOIN Tickets t ON r.resident_id=t.resident_id AND t.status='OPEN' GROUP BY r.resident_id,r.resident_name ORDER BY r.resident_id");
  await page.getByRole('textbox', { name: 'Short explanation', exact: true }).fill('WHERE excludes residents without open tickets. Filter in ON and count actual ticket IDs to preserve zero counts.');
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page).toHaveURL('/student/competitions/1?tab=dashboard');
  await expect(page.getByRole('heading', { name: 'Complete', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Optional feedback', exact: true })).toBeVisible();
  await expect(page.getByText('Joins Rescuer', { exact: true })).toBeVisible();
  detail = await (await request.get(`${api}/api/v1/competitions/1`, { headers })).json();
  expect(detail.participation.points).toBe(29.25);
  expect(detail.participation.participation_complete).toBe(true);
  expect(detail.participation.items).toHaveLength(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-presentation-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'View restored missions', exact: false }).click();
  await expect(page.getByRole('combobox', { name: 'Mission status', exact: true })).toHaveValue('restored');
  await expect(page.getByRole('link', { name: /^(Open|Review|Continue|View) mission$/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-missions-mobile.png', fullPage: true });
});

test('local preview includes published Easy and Medium competitions with all imported missions', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  for (const example of [
    { title: 'DEV - Database Rescue - Easy', count: 5, first: 'E01 - Student departments are mismatched' },
    { title: 'DEV - Database Rescue - Medium', count: 10, first: 'M01 - Residents with no open ticket vanish' },
  ]) {
    await page.goto('/student/competitions');
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: example.title, exact: true }) });
    await expect(card.getByText(`${example.count} missions`, { exact: true })).toBeVisible();
    await card.getByRole('link', { name: 'View competition', exact: true }).click();
    await page.getByRole('button', { name: 'Join competition', exact: true }).click();
    await expect(page.getByText(`0 / ${example.count} answers submitted`, { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Missions', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open mission', exact: true })).toHaveCount(example.count);
    await page.getByRole('link', { name: 'Open mission', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: example.first, exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Short explanation', exact: true })).toBeEnabled();
    const lines = () => page.locator('.monaco-editor .view-lines .view-line').allTextContents().then(rows => rows.map(row => row.replace(/\u00a0/g, ' ')));
    await expect.poll(lines).toEqual(expect.arrayContaining([expect.stringMatching(/^SELECT\b/), expect.stringMatching(/^FROM\b/), expect.stringMatching(/^\s+ON\b/)]));
    await page.getByLabel('Incorrect', { exact: true }).check();
    await editQuery(page, 'SELECT 42 AS retained_draft');
    await page.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(page.getByText('Your draft is saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect.poll(lines).toEqual(['SELECT 42 AS retained_draft']);
  }
});

test('students retry unavailable explanation grading without creating another submission', async ({ page, request }) => {
  const staffToken = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const staffHeaders = { Authorization: `Bearer ${staffToken}` };
  const created = await (await request.post(`${api}/api/v1/admin/competitions`, { headers: staffHeaders, data: {
    title: 'Grading recovery', description: 'Retained answer recovery.', topic: 'joins', config: { missions: [1] },
  } })).json();
  expect((await request.post(`${api}/api/v1/admin/competitions/${created.id}/publish`, { headers: staffHeaders })).ok()).toBeTruthy();
  const token = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const joined = await (await request.post(`${api}/api/v1/competitions/${created.id}/join`, { headers })).json();
  const base = `${api}/api/v1/competition-sessions/${joined.participation_id}/items/gameplay:0`;
  const saved = await (await request.put(`${base}/draft`, { headers, data: { revision: 0, report: {
    verdict: 'incorrect', component_id: 'directory', explanation: 'im not too sure',
    repair_sql: 'SELECT s.student_name, d.department_name FROM Students s JOIN Departments d ON s.department_id=d.department_id ORDER BY s.student_id',
  } } })).json();
  const accepted = await (await request.post(`${base}/submissions`, { headers, data: { revision: saved.revision, request_key: 'browser-retained-grade' } })).json();
  expect(accepted.answer_score.total_score).toBe(9.75);
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.route(`**/api/v1/competitions/${created.id}`, async route => {
    const response = await route.fetch();
    const body = await response.json();
    const item = body.participation.items[0];
    item.explanation_grade = { ...item.explanation_grade, status: 'error', error_code: 'configuration' };
    item.answer_score = { ...item.answer_score, total_score: 7.5, explanation_points: null, explanation_pending: true };
    await route.fulfill({ response, json: body });
  }, { times: 1 });
  await page.goto(`/student/competitions/${created.id}?tab=dashboard`);
  const panel = page.getByRole('region', { name: 'Explanation grade', exact: true });
  await expect(panel.getByText('Answer points: 7.5/10', { exact: true })).toBeVisible();
  await expect(panel.getByText('Automatic explanation grading is not configured.', { exact: false })).toBeVisible();
  const retry = page.waitForResponse(response => response.url().endsWith(`/submissions/${accepted.id}/explanation-grade/retry`) && response.request().method() === 'POST');
  await panel.getByRole('button', { name: 'Retry explanation grading', exact: true }).click();
  expect((await retry).status()).toBe(200);
  await expect(panel.getByRole('heading', { name: 'Explanation grade: 9/10', exact: true })).toBeVisible();
  await expect(panel.getByText('Answer points: 9.75/10', { exact: true })).toBeVisible();
  const submissions = await (await request.get(`${api}/api/v1/admin/competitions/${created.id}/submissions`, { headers: staffHeaders })).json();
  expect(submissions).toHaveLength(1);
});

test('instructors inspect automatic grades and record a five-point rubric review', async ({ page, request }) => {
  const studentToken = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const studentHeaders = { Authorization: `Bearer ${studentToken}` };
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const staffHeaders = { Authorization: `Bearer ${token}` };
  const created = await (await request.post(`${api}/api/v1/admin/competitions`, { headers: staffHeaders, data: {
    title: 'Instructor grade review', description: 'Final answer rubric review.', topic: 'joins', config: { missions: [1] },
  } })).json();
  expect((await request.post(`${api}/api/v1/admin/competitions/${created.id}/publish`, { headers: staffHeaders })).ok()).toBeTruthy();
  const joined = await (await request.post(`${api}/api/v1/competitions/${created.id}/join`, { headers: studentHeaders })).json();
  const base = `${api}/api/v1/competition-sessions/${joined.participation_id}/items/gameplay:0`;
  const incident = await (await request.get(base, { headers: studentHeaders })).json();
  const draft = await (await request.put(`${base}/draft`, { headers: studentHeaders, data: {
    revision: incident.draft.revision,
    report: { verdict: 'incorrect', component_id: incident.components[0].id, repair_sql: 'SELECT 42 AS attempted_repair', explanation: 'The wrong join key compares student IDs with department IDs and removes the required directory rows.' },
  } })).json();
  const submitted = await (await request.post(`${base}/submissions`, { headers: studentHeaders, data: { revision: draft.revision, request_key: `browser-grade-${Date.now()}` } })).json();
  expect(submitted.explanation_grade.total_score).toBe(9);
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto(`/admin/competitions/${created.id}`);
  const card = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: 'Automatically graded' }) }).first();
  await card.locator('summary').first().click();
  await expect(card.getByRole('heading', { name: 'Explanation grade: 9/10', exact: true })).toBeVisible();
  await expect(card.getByText('Identifies the SQL mechanism with a minor omission.', { exact: false })).toBeVisible();
  await card.getByText('Explanation rubric (rescue-explanation-v1)', { exact: true }).click();
  await expect(card.getByRole('heading', { name: 'Fault diagnosis (0–5)', exact: true })).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Effect on application results (0–5)', exact: true })).toBeVisible();
  await expect(card.getByRole('spinbutton', { name: 'Diagnosis (0–5)', exact: true })).toHaveValue('4');
  await expect(card.getByRole('spinbutton', { name: 'Explanation (0–5)', exact: true })).toHaveValue('5');
  await card.getByRole('spinbutton', { name: 'Diagnosis (0–5)', exact: true }).fill('5');
  await card.getByRole('textbox', { name: 'Marking rationale', exact: true }).fill('The explanation precisely identifies the join mechanism and affected output.');
  await card.getByRole('button', { name: 'Record rubric review', exact: true }).click();
  await expect(page.locator('summary').filter({ hasText: 'Reviewed' }).first()).toBeVisible();
  const rows = await (await request.get(`${api}/api/v1/admin/competitions/${created.id}/submissions`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const reviewed = rows.find((row: { id: number }) => row.id === submitted.id);
  expect(reviewed.reviews[0].diagnosis_score).toBe(5);
  expect(reviewed.reviews[0].explanation_score).toBe(5);
});

test('staff sees the two slide examples and mission-only configuration', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await expect(page.getByRole('button', { name: 'Prepare starter drafts', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Competitions', exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Competitions', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Manage Database Rescue: Joins', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'easy answer points', exact: true })).toHaveValue('10');
  await expect(page.getByRole('spinbutton', { name: 'medium answer points', exact: true })).toHaveValue('20');
  await expect(page.getByText(/test form|pre-test|post-test/i)).toHaveCount(0);
  await page.getByRole('link', { name: 'Competition management', exact: false }).click();
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  const incidents = page.getByRole('table', { name: 'Incidents', exact: true });
  const incidentCount = (await (await request.get(`${api}/api/v1/admin/competition-incidents`, { headers: { Authorization: `Bearer ${token}` } })).json()).length;
  await expect(incidents.getByRole('row')).toHaveCount(incidentCount + 1);
  await page.getByRole('searchbox', { name: 'Search incidents', exact: true }).fill('Missing residents');
  await expect(incidents.getByRole('row')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Difficulty', exact: true }).selectOption('easy');
  await expect(page.getByText('No results found matching the selected filters.', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search incidents', exact: true }).clear();
  await page.getByRole('combobox', { name: 'Difficulty', exact: true }).selectOption('all');
  await page.screenshot({ path: 'test-results/incident-management-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  expect(await incidents.getByRole('cell', { name: 'Missing residents', exact: true }).evaluate(cell => cell.clientWidth)).toBeGreaterThan(100);
  await page.screenshot({ path: 'test-results/incident-management-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  await incidents.getByRole('link', { name: /^Review / }).first().click();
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
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  await page.getByRole('link', { name: `Review ${doc.title}`, exact: true }).click();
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

test('an incident created from scratch through incident management can be reviewed and approved', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  await page.getByRole('button', { name: 'Create Incident', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Create from scratch', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Fault to introduce', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I confirm permission to use the selected exercise.', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/competitions\/incidents\/new$/);
  await expect(page.getByRole('region', { name: 'Expected output review', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I have reviewed the expected outputs and business rules.', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve immutable version', exact: true }).click();
  await expect(page.getByText(/Incident approved as version v\d+\./)).toBeVisible({ timeout: 30000 });
  await page.getByRole('link', { name: 'Create a competition using approved incidents', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true }).getByRole('option', { name: /Directory records have disappeared/ })).toHaveCount(1);
});

test('source drafts offer manual faults and optional templates in the editor', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  await page.getByRole('button', { name: 'Create Incident', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Uploaded or previously imported sources', exact: true }).click();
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
  await expect(page.getByRole('combobox', { name: 'Fault to introduce', exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Application complaint', exact: true }).fill('A registered person has disappeared from the directory.');
  await page.getByRole('textbox', { name: 'Required application behaviour', exact: true }).fill('Display every person with their address or NULL for an unmatched address.');
  await page.getByRole('checkbox', { name: 'I confirm permission to use the selected exercise.', exact: true }).check();
  await page.getByRole('button', { name: 'Create incident draft', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit incident: Uploaded directory exercise', exact: true })).toBeVisible();
  await expect(page.getByText('Source permission is confirmed', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'SQL & fault', exact: true }).click();
  const query = page.getByRole('region', { name: 'Query 1', exact: true });
  const initial = query.getByRole('textbox', { name: 'Initial application SQL', exact: true });
  const reference = query.getByRole('textbox', { name: 'Correct reference SQL', exact: true });
  const originalReference = await reference.inputValue();
  const faults = page.getByRole('combobox', { name: 'Fault to introduce', exact: true });
  const cause = page.getByRole('textbox', { name: 'Why the SQL produces the wrong result', exact: true });
  await expect(faults).toHaveValue('manual');
  await expect(initial).toHaveValue(originalReference);
  const manualSQL = 'SELECT p.name, a.city FROM Person p INNER JOIN Address a ON p.id=a.personId';
  const manualCause = 'The INNER JOIN drops people who have no matching address record.';
  await initial.fill(manualSQL);
  await cause.fill(manualCause);
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Incident draft saved. Published versions remain unchanged.', { exact: true })).toBeVisible();
  const incidentId = Number(page.url().split('/').pop());
  const saved = await (await request.get(`${api}/api/v1/admin/competition-incidents/${incidentId}`, { headers })).json();
  expect(saved.document.fault_template).toBe('manual:v1');
  expect(saved.document.components[0].query).toBe(manualSQL);
  expect(saved.document.fault_cause).toBe(manualCause);
  await faults.selectOption('remove_distinct');
  await expect(page.getByRole('alert').filter({ hasText: 'requires SELECT DISTINCT' })).toBeVisible();
  await expect(initial).toHaveValue(manualSQL);
  await expect(cause).toHaveValue(manualCause);
  await expect(faults).toHaveValue('manual');
  await faults.selectOption('left_to_inner');
  await expect(initial).toHaveValue(/INNER JOIN/);
  await expect(page.getByRole('combobox', { name: 'Fault type', exact: true })).toHaveValue('left_to_inner:v1');
  await expect(cause).toHaveValue(/dropping rows without a matching record/);
  await expect(reference).toHaveValue(originalReference);
  const generatedSQL = await initial.inputValue();
  await faults.selectOption('manual');
  await expect(initial).toHaveValue(generatedSQL);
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
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  await page.getByRole('button', { name: 'Create Incident', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Create from scratch', exact: true }).click();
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

test('management tables validate before approval and preserve publication restrictions', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  const version = await (await request.get(`${api}/api/v1/admin/competition-incident-versions/1`, { headers })).json();
  const document: IncidentDocument = { ...version.document, title: 'Incident approved from the table' };
  const incidentResponse = await request.post(`${api}/api/v1/admin/competition-incidents`, { headers, data: { document, source_id: null } });
  expect(incidentResponse.ok()).toBeTruthy();
  const incident = await incidentResponse.json();
  const invalidDocument = { ...document, title: 'Incident with duplicate test records', scenarios: document.scenarios.map(scenario => ({ ...scenario, seed_sql: document.scenarios[0].seed_sql })) };
  const invalidResponse = await request.post(`${api}/api/v1/admin/competition-incidents`, { headers, data: { document: invalidDocument, source_id: null } });
  expect(invalidResponse.ok()).toBeTruthy();

  await page.goto('/admin/competitions');
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  const invalidRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: invalidDocument.title, exact: true }) });
  await invalidRow.getByRole('button', { name: `Approve ${invalidDocument.title}`, exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Scenario seeds must be distinct' })).toBeVisible();
  await expect(invalidRow.getByRole('cell', { name: 'Needs review', exact: true })).toBeVisible();
  await expect(invalidRow.getByRole('button', { name: `Approve ${invalidDocument.title}`, exact: true })).toBeEnabled();

  const incidentRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: document.title, exact: true }) });
  await incidentRow.getByRole('button', { name: `Approve ${document.title}`, exact: true }).click();
  await expect(incidentRow.getByRole('cell', { name: 'Approved', exact: true })).toBeVisible();
  await expect(incidentRow.getByRole('button', { name: `Unapprove ${document.title}`, exact: true })).toBeEnabled();
  const savedIncident = await (await request.get(`${api}/api/v1/admin/competition-incidents/${incident.id}`, { headers })).json();
  expect(savedIncident.status).toBe('approved');
  const versions = await (await request.get(`${api}/api/v1/admin/competition-incident-versions`, { headers })).json();
  const approvedVersion = versions.find((item: { incident_id: number }) => item.incident_id === incident.id);
  expect(approvedVersion).toBeTruthy();
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('approved');
  await expect(invalidRow).toHaveCount(0);
  await expect(incidentRow).toBeVisible();

  const body = { title: 'Competition published from the table', description: 'Exercises publication from the management list.', topic: 'different topic', config: { missions: [approvedVersion.id], class_groups: [], leaderboard: true, time_tiebreak: true, points: { easy: 10, medium: 20, hard: 30 } }, opens_at: null, closes_at: null };
  const competitionResponse = await request.post(`${api}/api/v1/admin/competitions`, { headers, data: body });
  expect(competitionResponse.ok()).toBeTruthy();
  const competition = await competitionResponse.json();
  await page.getByRole('button', { name: 'Competitions', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search competitions', exact: true }).fill(body.title);
  const competitionRow = page.getByRole('row').filter({ hasText: body.title });
  await competitionRow.getByRole('button', { name: `Publish ${body.title}`, exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'All incidents must match the competition topic.' })).toBeVisible();
  await expect(competitionRow.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  await expect(competitionRow.getByRole('button', { name: `Publish ${body.title}`, exact: true })).toBeEnabled();
  const corrected = await request.put(`${api}/api/v1/admin/competitions/${competition.id}`, { headers, data: { ...body, topic: document.topic } });
  expect(corrected.ok()).toBeTruthy();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await competitionRow.getByRole('button', { name: `Publish ${body.title}`, exact: true }).click();
  await expect(competitionRow.getByRole('cell', { name: 'Published', exact: true })).toBeVisible();
  await expect(competitionRow.getByRole('button', { name: `Unpublish ${body.title}`, exact: true })).toBeEnabled();
  await expect(page.getByRole('status')).toContainText('Competition published with frozen incident versions.');
  const published = await (await request.get(`${api}/api/v1/admin/competitions/${competition.id}`, { headers })).json();
  expect(published.published).toBe(true);
  expect(published.content_hash).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-management-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth + 2)).toBeTruthy();
  await page.screenshot({ path: 'test-results/competition-management-mobile.png', fullPage: true });
  await competitionRow.getByRole('link', { name: `Manage ${body.title}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Participation roster', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update window', exact: true })).toBeVisible();
});

test('staff can unpublish, unapprove and delete items with confirmation and retained history', async ({ page, request }) => {
  test.setTimeout(120000);
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const studentToken = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  const studentHeaders = { Authorization: `Bearer ${studentToken}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  const original = await (await request.get(`${api}/api/v1/admin/competition-incident-versions/1`, { headers })).json();
  const document: IncidentDocument = { ...original.document, title: 'Incident lifecycle controls' };
  const created = await request.post(`${api}/api/v1/admin/competition-incidents`, { headers, data: { document } });
  expect(created.ok()).toBeTruthy();
  const incident = await created.json();
  expect((await request.post(`${api}/api/v1/admin/competition-incidents/${incident.id}/validate`, { headers })).ok()).toBeTruthy();
  const approved = await (await request.post(`${api}/api/v1/admin/competition-incidents/${incident.id}/approve`, { headers })).json();
  const title = 'Competition lifecycle controls';
  const competition = await (await request.post(`${api}/api/v1/admin/competitions`, { headers, data: { title, description: 'A competition with saved work.', topic: document.topic, config: { missions: [approved.version_id] } } })).json();
  expect((await request.post(`${api}/api/v1/admin/competitions/${competition.id}/publish`, { headers })).ok()).toBeTruthy();
  const participation = await (await request.post(`${api}/api/v1/competitions/${competition.id}/join`, { headers: studentHeaders })).json();
  const itemPath = `${api}/api/v1/competition-sessions/${participation.participation_id}/items/gameplay:0`;
  const explanation = 'A saved explanation before the competition is hidden.';
  expect((await request.put(`${itemPath}/draft`, { headers: studentHeaders, data: { revision: 0, report: { verdict: 'incorrect', repair_sql: 'SELECT 42 AS pending_repair', explanation } } })).ok()).toBeTruthy();

  await page.goto('/admin/competitions');
  const competitionRow = page.getByRole('row').filter({ hasText: title });
  await competitionRow.getByRole('button', { name: `Unpublish ${title}`, exact: true }).click();
  await expect(competitionRow.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  expect((await request.get(itemPath, { headers: studentHeaders })).status()).toBe(404);
  await competitionRow.getByRole('link', { name: `Manage ${title}`, exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Participation roster', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Competition management', exact: false }).click();
  await competitionRow.getByRole('button', { name: `Publish ${title}`, exact: true }).click();
  await expect(competitionRow.getByRole('button', { name: `Unpublish ${title}`, exact: true })).toBeEnabled();
  expect((await (await request.get(itemPath, { headers: studentHeaders })).json()).draft.report.explanation).toBe(explanation);
  await competitionRow.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
  const deleteCompetition = page.getByRole('dialog', { name: 'Delete Competition', exact: true });
  await expect(deleteCompetition).toContainText(title);
  await deleteCompetition.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(deleteCompetition).toHaveCount(0);
  await expect(competitionRow).toBeVisible();
  const deletePath = `**/api/v1/admin/competitions/${competition.id}`;
  await page.route(deletePath, route => route.request().method() === 'DELETE' ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Deletion is temporarily unavailable.' }) }) : route.continue());
  await competitionRow.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
  await deleteCompetition.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Deletion is temporarily unavailable.' })).toBeVisible();
  await expect(competitionRow).toBeVisible();
  await page.unroute(deletePath);
  await competitionRow.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
  await deleteCompetition.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(competitionRow).toHaveCount(0);
  expect((await request.get(`${api}/api/v1/admin/competitions/${competition.id}`, { headers })).status()).toBe(404);
  expect((await request.get(itemPath, { headers: studentHeaders })).status()).toBe(404);

  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  const incidentRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: document.title, exact: true }) });
  await incidentRow.getByRole('button', { name: `Unapprove ${document.title}`, exact: true }).click();
  await expect(incidentRow.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  await page.goto('/admin/competitions/new');
  await expect(page.getByRole('listbox', { name: 'Required incidents', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: new RegExp(document.title) })).toHaveCount(0);
  await page.getByRole('link', { name: 'Competition management', exact: false }).click();
  await page.getByRole('button', { name: 'Incident Management', exact: true }).click();
  await incidentRow.getByRole('button', { name: `Approve ${document.title}`, exact: true }).click();
  await expect(incidentRow.getByRole('button', { name: `Unapprove ${document.title}`, exact: true })).toBeEnabled();
  await incidentRow.getByRole('button', { name: `Delete ${document.title}`, exact: true }).click();
  const deleteIncident = page.getByRole('dialog', { name: 'Delete Incident', exact: true });
  await expect(deleteIncident).toContainText(document.title);
  await deleteIncident.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(incidentRow).toBeVisible();
  await incidentRow.getByRole('button', { name: `Delete ${document.title}`, exact: true }).click();
  await deleteIncident.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(incidentRow).toHaveCount(0);
  expect((await request.get(`${api}/api/v1/admin/competition-incidents/${incident.id}`, { headers })).status()).toBe(404);
  expect((await request.get(`${api}/api/v1/admin/competition-incident-versions/${approved.version_id}`, { headers })).ok()).toBeTruthy();
});

test('staff can delete all incidents and competitions including filtered-out items, after confirmation', async ({ page, request }) => {
  const token = (await (await request.get(`${api}/test-token/staff`)).json()).token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await page.addInitScript(value => localStorage.setItem('access_token', value), token);
  await page.goto('/admin/competitions');
  const competitionsBefore = await (await request.get(`${api}/api/v1/admin/competitions`, { headers })).json();
  const incidentsBefore = await (await request.get(`${api}/api/v1/admin/competition-incidents`, { headers })).json();
  const initial = incidentsBefore.find((row: { id: number }) => row.id === 1);
  for (const resource of [
    { section: 'Incident Management', label: 'incidents', dialog: 'Incidents', path: 'competition-incidents', before: incidentsBefore },
    { section: 'Competitions', label: 'competitions', dialog: 'Competitions', path: 'competitions', before: competitionsBefore },
  ]) {
    await page.getByRole('button', { name: resource.section, exact: true }).click();
    await page.getByRole('searchbox', { name: `Search ${resource.label}`, exact: true }).fill('no matching item');
    const button = page.getByRole('button', { name: `Delete all ${resource.label}`, exact: true });
    const dialog = page.getByRole('dialog', { name: `Delete All ${resource.dialog}`, exact: true });
    await button.click();
    await expect(dialog).toContainText(`(${resource.before.length} items)`);
    await expect(dialog).toContainText('even those hidden by your current filters');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await (await request.get(`${api}/api/v1/admin/${resource.path}`, { headers })).json()).length).toBe(resource.before.length);

    const path = `**/api/v1/admin/${resource.path}`;
    await page.route(path, route => route.request().method() === 'DELETE' ? route.fulfill({ status: 503, json: { detail: 'Bulk deletion is temporarily unavailable.' } }) : route.continue());
    await button.click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Bulk deletion is temporarily unavailable.' })).toBeVisible();
    expect((await (await request.get(`${api}/api/v1/admin/${resource.path}`, { headers })).json()).length).toBe(resource.before.length);
    await page.unroute(path);

    await button.click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(`${resource.before.length} ${resource.label} deleted.`);
    await expect(button).toBeDisabled();
    expect((await (await request.get(`${api}/api/v1/admin/${resource.path}`, { headers })).json())).toEqual([]);
    if (resource.label === 'incidents') {
      expect((await (await request.get(`${api}/api/v1/admin/competitions`, { headers })).json()).length).toBe(competitionsBefore.length);
      expect((await request.get(`${api}/api/v1/admin/competition-incidents/${initial.id}`, { headers })).status()).toBe(404);
      expect((await request.get(`${api}/api/v1/admin/competition-incident-versions/1`, { headers })).ok()).toBeTruthy();
    }
  }
  const studentToken = (await (await request.get(`${api}/test-token/student`)).json()).token as string;
  expect((await (await request.get(`${api}/api/v1/competitions`, { headers: { Authorization: `Bearer ${studentToken}` } })).json())).toEqual([]);
});
