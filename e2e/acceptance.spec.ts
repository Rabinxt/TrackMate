/**
 * PROJECT_PLAN §20 acceptance criteria, as a real user in a real browser, on desktop and on a
 * phone viewport (criterion 19: the whole file runs in both projects). Each criterion is a
 * `test.step` named after it. The app runs with recorded AI fixtures; a separate live run checks
 * real Gemini (PROJECT_STATUS, Phase 10).
 *
 * Criterion 20 ("all important controls work") is the sum of the steps, plus: no page errors and
 * no console errors other than the expected failed requests (401/403/404/503) during any test.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

const CONTROL = 'http://127.0.0.1:4174'; // e2eServer test control (AI outage switch, mail)
/**
 * Where the app runs. Default: the local e2e server. Set E2E_BASE_URL to run the §20 flow against
 * a deployed app (Phase 11 production smoke test); tests that need the e2e server's control port
 * (simulated AI outage, reading sent mail) are skipped there, with the reason.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const EXTERNAL = !!process.env.E2E_BASE_URL;
const PASSWORD = 'acceptance pass 1234';
const PROMPT =
  'I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks.';

const consoleProblems: string[] = [];
function watch(page: Page) {
  page.on('pageerror', (e) => consoleProblems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Chrome logs every failed request; these statuses are expected answers (signed out, 404 for
    // a stranger, 503 while the AI is down). Anything else is a real problem.
    if (
      /Failed to load resource: the server responded with a status of (401|403|404|503)/.test(
        m.text(),
      )
    )
      return;
    consoleProblems.push(`console error: ${m.text()}`);
  });
}
test.beforeEach(({ page }) => {
  consoleProblems.length = 0;
  watch(page);
});
test.afterEach(async ({ request }) => {
  if (!EXTERNAL) await request.post(`${CONTROL}/ai/up`);
  expect(consoleProblems, 'page or console errors').toEqual([]);
});

let seq = 0;
function newUser(project: string) {
  seq += 1;
  const id = `${project.slice(0, 3)}${Date.now().toString(36)}${seq}`;
  return { name: `Accept ${id}`, username: `acc_${id}`, email: `${id}@example.com` };
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;

/** Uses the sidebar on desktop and the menu on a phone, like a person would. */
async function go(page: Page, link: string) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('dialog').getByRole('link', { name: link, exact: true }).click();
  } else {
    // The sidebar: its navigation plus the "New tracker" button above it.
    await page.getByRole('link', { name: link, exact: true }).first().click();
  }
}
async function logOut(page: Page) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Log out' }).click();
  } else {
    await page.getByRole('button', { name: 'Log out' }).click();
  }
  await expect(page).toHaveURL(/\/login$|\/$/);
}
async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}
async function register(page: Page, u: ReturnType<typeof newUser>) {
  await page.goto('/register');
  await page.getByLabel('Name', { exact: true }).fill(u.name);
  await page.getByLabel('Username').fill(u.username);
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: /create account|sign up/i }).click();
  await expect(page).toHaveURL(/\/app$/);
}
const percentOf = async (page: Page) =>
  Number(/([\d.]+)%/.exec(await page.getByTestId('tracker-progress').innerText())![1]);
async function showDone(page: Page) {
  await page
    .getByRole('radiogroup', { name: 'Show tasks' })
    .getByRole('radio', { name: 'Done' })
    .click();
}
/** Opens a tracker tab (tabs scroll sideways on a phone). */
async function tab(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: /tracker/i })
    .getByRole('link', { name, exact: true })
    .click();
}

test('§20: the real-world flow, criteria 1–17 and 20', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const u = newUser(info.project.name);
  let trackerId = '';
  let editedTitle = '';
  let trackerTitle = '';

  await test.step('1. a new user can register', async () => {
    await register(page, u);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  await test.step('2. the user can log in', async () => {
    await logOut(page);
    await logIn(page, u.email);
  });

  await test.step('3–5. create a tracker from a simple prompt; the AI understands it and builds a structured plan', async () => {
    await go(page, 'New tracker');
    await page.getByLabel('Your goal').fill(PROMPT);
    await page.getByRole('button', { name: /generate plan/i }).click();
    // Answer any clarifying questions with the first suggested option.
    const preview = page.getByText('Preview · not saved yet');
    const cont = page.getByRole('button', { name: 'Continue' });
    await expect(preview.or(cont)).toBeVisible({ timeout: 30_000 });
    if (await cont.isVisible()) {
      for (const group of await page.getByRole('group').all()) {
        const option = group.getByRole('button').first();
        if (await option.isVisible()) await option.click();
      }
      await cont.click();
    }
    await expect(preview).toBeVisible({ timeout: 60_000 });
    await expect(page).toHaveURL(/\/app\/new\/[a-f0-9]{24}/);
    await expect(page.getByTestId('draft-summary')).toContainText(/milestones/);
    expect(await page.getByRole('region', { name: /^Milestone / }).count()).toBeGreaterThan(0);
    expect(await page.getByLabel('Task title').count()).toBeGreaterThan(0);
  });

  await test.step('6. the backend-validated draft blocks saving while invalid', async () => {
    const title = page.getByLabel('Title', { exact: true });
    trackerTitle = await title.inputValue();
    await title.fill('');
    await expect(page.getByRole('button', { name: 'Save tracker' })).toBeDisabled();
    await title.fill(trackerTitle);
    await expect(page.getByRole('button', { name: 'Save tracker' })).toBeEnabled();
  });

  await test.step('7–8. the preview is editable: rename a task and remove another', async () => {
    const titles = page.getByLabel('Task title');
    const before = await titles.count();
    editedTitle = `${await titles.first().inputValue()} (my edit)`.slice(0, 200);
    await titles.first().fill(editedTitle);
    const second = await titles.nth(1).inputValue();
    await page.getByRole('button', { name: `Remove ${second}`, exact: true }).click();
    await expect(page.getByLabel('Task title')).toHaveCount(before - 1);
  });

  await test.step('9–10. save; the tracker is stored', async () => {
    await page.getByRole('button', { name: 'Save tracker' }).click();
    await expect(page).toHaveURL(/\/app\/trackers\/[a-f0-9]{24}$/, { timeout: 30_000 });
    trackerId = /trackers\/([a-f0-9]{24})/.exec(page.url())![1]!;
    const res = await page.request.get(`/api/trackers/${trackerId}`);
    expect(res.status()).toBe(200);
    const tasks = (await (
      await page.request.get(`/api/trackers/${trackerId}/tasks?limit=500`)
    ).json()) as {
      data: { title: string }[];
    };
    expect(tasks.data.map((t) => t.title)).toContain(editedTitle);
  });

  await test.step('11. the user can open the tracker later', async () => {
    await page.goto('/app');
    await go(page, 'Trackers');
    await page
      .getByRole('link', { name: new RegExp(trackerTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/app/trackers/${trackerId}`));
    await expect(page.getByRole('heading', { name: trackerTitle })).toBeVisible();
  });

  await test.step('12–13. complete a task; progress updates correctly', async () => {
    const before = await percentOf(page);
    await tab(page, 'Tasks');
    await page.getByRole('checkbox', { name: `Complete ${editedTitle}` }).click();
    await expect(page.getByText('Task completed')).toBeVisible();
    // "Open" (the default) hides it now; "Done" shows it ticked.
    await showDone(page);
    await expect(page.getByRole('checkbox', { name: `Reopen ${editedTitle}` })).toBeChecked();
    const api = (await (await page.request.get(`/api/trackers/${trackerId}`)).json()) as {
      data: { tracker: { progress: { percent: number; completed: number } } };
    };
    expect(api.data.tracker.progress.completed).toBe(1);
    await expect.poll(() => percentOf(page)).toBe(api.data.tracker.progress.percent);
    expect(api.data.tracker.progress.percent).toBeGreaterThan(before);
  });

  await test.step('14. the user can add notes', async () => {
    await tab(page, 'Notes');
    await page.getByLabel('Note', { exact: true }).fill('Set up a home lab VM this weekend.');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(
      page.getByRole('region', { name: 'Notes' }).getByText('Set up a home lab VM this weekend.'),
    ).toBeVisible();
  });

  await test.step('15. the user can see meaningful analytics', async () => {
    await tab(page, 'Analytics');
    const summary = page.getByRole('region', { name: 'Summary' });
    await expect(summary).toContainText('Tasks completed');
    await expect(summary).toContainText('1 in total');
    await expect(page.getByRole('img').first()).toBeVisible(); // a chart, from recorded data
  });

  await test.step('16. log out and back in: nothing is lost', async () => {
    await logOut(page);
    await logIn(page, u.email);
    await page.goto(`/app/trackers/${trackerId}/tasks`);
    await showDone(page);
    await expect(page.getByRole('checkbox', { name: `Reopen ${editedTitle}` })).toBeChecked();
    await tab(page, 'Notes');
    await expect(page.getByText('Set up a home lab VM this weekend.')).toBeVisible();
  });

  await test.step('17. another user cannot access the private tracker', async () => {
    await strangerCannotSee(browser, info.project.name, trackerId, trackerTitle);
  });
});

async function strangerCannotSee(
  browser: Browser,
  project: string,
  trackerId: string,
  title: string,
) {
  const ctx = await browser.newContext({ baseURL: BASE });
  const page = await ctx.newPage();
  watch(page);
  await register(page, newUser(project));
  await page.goto(`/app/trackers/${trackerId}`);
  await expect(page.getByRole('heading', { name: 'Tracker not found' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  for (const path of ['', '/tasks', '/notes', '/activity', '/analytics?range=7d', '/members'])
    expect((await page.request.get(`/api/trackers/${trackerId}${path}`)).status(), path).toBe(404);
  const list = (await (await page.request.get('/api/trackers')).json()) as { data: unknown[] };
  expect(list.data).toEqual([]);
  await ctx.close();
}

test('§20.18: the app stays usable while the AI is unavailable', async ({
  page,
  request,
}, info) => {
  test.skip(EXTERNAL, 'needs the e2e server control port (simulated outage / sent mail)');
  test.setTimeout(120_000);
  await register(page, newUser(info.project.name));
  await request.post(`${CONTROL}/ai/down`);

  await test.step('AI generation explains itself and points to manual creation', async () => {
    await go(page, 'New tracker');
    await page.getByLabel('Your goal').fill(PROMPT);
    await page.getByRole('button', { name: /generate plan/i }).click();
    await expect(page.getByText(/unavailable right now|busy right now/i)).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText(/create the tracker manually|create it manually/i).first(),
    ).toBeVisible();
  });

  await test.step('manual tracker, tasks and progress work without the AI', async () => {
    const res = await page.request.post('/api/trackers', {
      data: {
        title: 'Offline plan',
        category: 'learning',
        startDate: new Date().toISOString().slice(0, 10),
      },
      headers: { Origin: BASE, 'X-Requested-With': 'trackmate' },
    });
    expect(res.status()).toBe(201);
    const id = ((await res.json()) as { data: { id: string } }).data.id;
    await page.goto(`/app/trackers/${id}/tasks`);
    await page
      .getByLabel(/^(New task|Task title|Add a task)/)
      .first()
      .fill('Read the course outline');
    await page
      .getByRole('button', { name: /^Add( task)?$/ })
      .first()
      .click();
    await page.getByRole('checkbox', { name: 'Complete Read the course outline' }).click();
    await expect(page.getByText('Task completed')).toBeVisible();
    await expect.poll(() => percentOf(page)).toBe(100);
  });

  await test.step('the assistant says the AI is unavailable instead of failing silently', async () => {
    await tab(page, 'AI assistant');
    await page.getByLabel('What do you need?').selectOption({ label: 'What should I do next?' });
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText(/unavailable right now|busy right now/i)).toBeVisible({
      timeout: 30_000,
    });
  });
});

test('password reset by email (Phase 10)', async ({ page, request }, info) => {
  test.skip(EXTERNAL, 'needs the e2e server control port (simulated outage / sent mail)');
  const u = newUser(info.project.name);
  await register(page, u);
  await logOut(page);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(u.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account uses that email/)).toBeVisible();
  let text = '';
  await expect
    .poll(async () => {
      const mail = (await (
        await request.get(`${CONTROL}/mail?to=${encodeURIComponent(u.email)}`)
      ).json()) as {
        text: string;
      }[];
      text = mail[0]?.text ?? '';
      return text;
    })
    .toContain('/reset-password#');
  const link = /(http:\/\/\S+\/reset-password#[A-Za-z0-9_-]{43})/.exec(text)![1]!;
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password$/); // the token left the address bar
  await page.getByLabel(/New password/).fill('a fresh password 99');
  await page.getByLabel('Confirm new password').fill('a fresh password 99');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByText('Your password was changed. Log in with the new one.')).toBeVisible();
  await logIn(page, u.email, 'a fresh password 99');
});
