/**
 * Automated accessibility checks (axe, WCAG 2.1 A/AA): the main pages, open dialogs, the task
 * drawer and the mobile menu, in light and dark themes. Fails on serious or critical violations.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const USER = { email: 'e2e@example.com', password: 'e2e password 1234' };
const HEADERS = { Origin: 'http://localhost:4173', 'X-Requested-With': 'trackmate' };
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

/** Collects serious/critical axe violations across a test; the test fails at the end with all of them. */
const NL = String.fromCharCode(10);
const problems: string[] = [];
async function expectAccessible(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  for (const v of violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
    const nodes = v.nodes
      .slice(0, 3)
      .map((n) => {
        const why = (n.failureSummary ?? '').split(NL).slice(1).join(' ').trim();
        return `      ${n.target.join(' ')} | ${why}`;
      })
      .join(NL);
    problems.push(`${what}: ${v.impact} ${v.id} (${v.nodes.length}x) ${v.help}${NL}${nodes}`);
  }
}
test.beforeEach(() => {
  problems.length = 0;
});
test.afterEach(() => {
  expect(problems.join(NL), 'accessibility violations (serious/critical)').toBe('');
});

/** Settled page: no skeletons left and nothing animating. */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-hidden].animate-pulse')).toHaveCount(0, { timeout: 10_000 });
}

async function login(page: Page, theme: Theme) {
  const res = await page.request.post('/api/auth/login', { data: USER, headers: HEADERS });
  expect(res.ok()).toBe(true);
  // The account's theme wins once signed in, so set it there.
  await page.request.patch('/api/users/me', { data: { preferences: { theme } }, headers: HEADERS });
}

async function trackerIds(page: Page) {
  const res = await page.request.get('/api/trackers?limit=100');
  const { data } = (await res.json()) as { data: { id: string; title: string }[] };
  return {
    manual: data.find((t) => t.title === 'Learn Linux')!.id,
    planned: data.find((t) => t.title !== 'Learn Linux')!.id,
  };
}

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => window.localStorage.setItem('tm-theme', t), theme);
    });

    test('public pages', async ({ page }) => {
      for (const [path, name] of [
        ['/', 'landing'],
        ['/login', 'login'],
        ['/register', 'register'],
        ['/status', 'status'],
        ['/no-such-page', '404'],
        ['/forgot-password', 'forgot password'],
        ['/reset-password', 'reset password, link incomplete'],
        [`/reset-password#${'a'.repeat(43)}`, 'reset password form'],
      ] as const) {
        await page.goto(path);
        await settle(page);
        await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        await expectAccessible(page, `${name} (${theme})`);
      }
    });

    test('password forms showing errors', async ({ page }) => {
      await page.goto('/forgot-password');
      await page.getByRole('button', { name: 'Send reset link' }).click();
      await page.getByText('Enter a valid email address').waitFor();
      await expectAccessible(page, `forgot password with an error (${theme})`);
      await page.goto(`/reset-password#${'a'.repeat(43)}`);
      await page.getByLabel(/New password/).fill('short');
      await page.getByRole('button', { name: 'Set new password' }).click();
      await page.getByText(/At least 10 characters/).waitFor();
      await expectAccessible(page, `reset password with errors (${theme})`);
    });

    test('app pages', async ({ page }) => {
      await login(page, theme);
      const { manual, planned } = await trackerIds(page);
      const drafts = (await (await page.request.get('/api/ai/proposals')).json()) as {
        data: { id: string }[];
      };
      const paths = [
        '/app',
        '/app/trackers',
        '/app/new',
        `/app/new/${drafts.data[0]!.id}`,
        `/app/trackers/${manual}`,
        `/app/trackers/${manual}/tasks`,
        `/app/trackers/${manual}/milestones`,
        `/app/trackers/${manual}/habits`,
        `/app/trackers/${manual}/calendar`,
        `/app/trackers/${manual}/notes`,
        `/app/trackers/${manual}/activity`,
        `/app/trackers/${manual}/settings`,
        `/app/trackers/${manual}/analytics`,
        `/app/trackers/${manual}/members`,
        '/app/shared',
        `/app/trackers/${manual}/analytics?range=90d`,
        '/app/analytics',
        `/app/trackers/${planned}`,
        '/app/calendar',
        '/app/notes',
        '/app/activity',
        '/app/settings/profile',
        '/app/settings/preferences',
        '/app/settings/security',
        '/app/settings/ai',
        '/app/nowhere',
      ];
      for (const path of paths) {
        await page.goto(path);
        await settle(page);
        await expectAccessible(page, `${path} (${theme})`);
      }
      // List layout of the trackers page.
      await page.goto('/app/trackers');
      await page.getByRole('radio', { name: 'List view' }).click();
      await settle(page);
      await expectAccessible(page, `trackers list view (${theme})`);
    });

    test('dialogs and the task drawer', async ({ page }) => {
      await login(page, theme);
      const { manual } = await trackerIds(page);

      await page.goto('/app/trackers?create=manual');
      await page.getByRole('dialog', { name: 'Create a tracker' }).waitFor();
      await settle(page);
      await expectAccessible(page, `create-tracker dialog (${theme})`);
      // Validation errors inside the dialog.
      await page.getByRole('dialog').getByRole('button', { name: 'Create tracker' }).click();
      await page
        .getByRole('dialog')
        .getByText(/required|at least/i)
        .first()
        .waitFor();
      await expectAccessible(page, `create-tracker dialog with errors (${theme})`);
      await page.keyboard.press('Escape');

      await page.goto(`/app/trackers/${manual}/tasks`);
      await settle(page);
      await page.getByRole('link', { name: 'Practise grep' }).click();
      await page.getByRole('dialog', { name: 'Practise grep' }).waitFor();
      await settle(page);
      await expectAccessible(page, `task drawer (${theme})`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Delete Practise grep' }).click();
      await page.getByRole('dialog', { name: 'Delete "Practise grep"?' }).waitFor();
      await expectAccessible(page, `confirm dialog (${theme})`);
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      // A toast is visible; the task is reopened afterwards so the other theme starts the same.
      await page.getByRole('checkbox', { name: 'Complete Learn cd and ls' }).click();
      await page.getByText('Task completed', { exact: true }).waitFor();
      await expectAccessible(page, `toast (${theme})`);
      const tasks = (await (await page.request.get(`/api/trackers/${manual}/tasks`)).json()) as {
        data: { id: string; title: string }[];
      };
      const done = tasks.data.find((t) => t.title === 'Learn cd and ls')!;
      await page.request.post(`/api/tasks/${done.id}/reopen`, { data: {}, headers: HEADERS });
    });

    test('AI assistant: answer and side-by-side review', async ({ page }) => {
      await login(page, theme);
      const { manual } = await trackerIds(page);
      await page.goto(`/app/trackers/${manual}/assistant`);
      await settle(page);
      await expectAccessible(page, `assistant tab (${theme})`);
      await page.getByRole('button', { name: 'Ask', exact: true }).click();
      await page.getByRole('region', { name: /^AI answer:/ }).waitFor();
      await page.getByRole('button', { name: /make it harder/i }).click();
      await page.getByRole('region', { name: 'Proposed changes' }).waitFor();
      await expectAccessible(page, `assist answer and change review (${theme})`);
      await page.getByRole('button', { name: 'Discard' }).click();
    });

    test('invitation link page, signed out and in', async ({ page }) => {
      await login(page, theme);
      const { manual } = await trackerIds(page);
      const res = await page.request.post(`/api/trackers/${manual}/invitations`, {
        data: { role: 'viewer' },
        headers: HEADERS,
      });
      const url = ((await res.json()) as { data: { url: string } }).data.url;
      const path = new URL(url).pathname;
      await page.goto(path);
      await page.getByRole('heading', { name: 'Learn Linux' }).waitFor();
      await expectAccessible(page, `invite page, owner (${theme})`);
      await page.request.post('/api/auth/logout', { headers: HEADERS });
      await page.goto(path);
      await page.getByRole('link', { name: 'Log in to accept' }).waitFor();
      await expectAccessible(page, `invite page, signed out (${theme})`);
    });

    test('mobile layout and menu', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, theme);
      const { manual } = await trackerIds(page);
      for (const path of ['/app', `/app/trackers/${manual}/tasks`, '/app/calendar']) {
        await page.goto(path);
        await settle(page);
        await expectAccessible(page, `mobile ${path} (${theme})`);
      }
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('dialog').waitFor();
      await expectAccessible(page, `mobile menu (${theme})`);
    });
  });
}
