# PROJECT: TRACKMATE AI
## AI-Powered Personal Learning, Goal & Progress Tracking Platform

**Development approach:** Build a production-minded, multi-user web application using Claude Code as the development assistant and Google Gemini API as the AI engine.

**Important:** This product must be a real working application, not a static prototype or an AI chat interface.

---

# 1. PRODUCT VISION

Build a modern web application that allows anyone to create personalised trackers using simple natural-language prompts.

The user should not need to manually create categories, goals, milestones, tasks, schedules, progress fields, or dashboards.

They simply describe what they want to accomplish.

Example:

"I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with daily tasks, weekly milestones, practical exercises and progress tracking."

Gemini interprets the request and generates a complete tracker.

The application then converts that generated information into an interactive, editable dashboard.

Other examples:

- "I want to learn Python in 60 days."
- "Create a 90-day full-stack development roadmap."
- "I want to prepare for IELTS in four months."
- "Track my gym workouts and strength improvements."
- "Help me finish my university assignments before their deadlines."
- "I want to build a game in Unreal Engine over six months."
- "Help me save $5,000 in one year."
- "Track my daily reading habit."
- "Create a project management tracker for my startup."
- "Help me learn data engineering in six months."

The application must support different types of trackers without requiring a separate application for each category.

## Core product philosophy

1. Simple prompt in, useful tracker out.
2. Users should not need to understand project management to use the application.
3. Every tracker should be editable.
4. Every task should have a meaningful completion state.
5. Progress should be measurable.
6. The application should encourage consistency without making users feel guilty.
7. AI should help users plan, understand, improve and recover from missed targets.
8. The application should remain useful even when Gemini is unavailable.

## Product identity

Working name: TrackMate AI.

Make the application name, logo, colours and branding configurable so they can be changed later.

Target audience:
- Students.
- Self-learners.
- Developers.
- Professionals.
- People learning new skills.
- People managing personal goals.
- Small groups of friends.

Primary use case: Personal learning and progress tracking.

Secondary use case: General-purpose personal and collaborative tracking.

---

# 2. MOST IMPORTANT FEATURE: PROMPT-TO-TRACKER GENERATION

This is the defining feature of the product.

Create a prominent AI creation interface on the dashboard.

The user enters a natural-language description.

Example prompt:

"I want to become a cybersecurity professional. I am a complete beginner and can spend one hour per day. Create a six-month roadmap covering networking, Linux, Windows, web security, practical labs and security fundamentals. I want weekly milestones and daily tasks."

Gemini should understand:

- What the user wants to achieve.
- Tracker category.
- Current skill or progress level.
- Target outcome.
- Available time.
- Duration.
- Daily or weekly schedule.
- Relevant topics or activities.
- Milestones.
- Tasks.
- Dependencies between tasks.
- Ways to measure progress.
- Suggested resources, when appropriate.
- Potential difficulties.

It should generate a complete tracker configuration.

## 2.1 Generation workflow

Implement the following workflow:

STEP 1 — USER PROMPT

Display a large prompt input.

Placeholder:

"What would you like to achieve? Describe your goal, available time and deadline..."

Include:
- Generate button.
- Example prompts.
- Optional additional instructions.
- Optional duration and schedule fields.
- Ability to submit a short prompt without filling out a long form.

STEP 2 — GEMINI ANALYSIS

Send the user's prompt to the backend.

Gemini should identify whether the request contains enough information.

If important information is missing, the AI may ask one or two targeted clarification questions.

Do not ask unnecessary questions.

For example:

User: "I want to learn cybersecurity."

AI: "How much time can you realistically spend each day?"

After receiving the answer, generate the tracker.

If enough information is already provided, generate immediately.

STEP 3 — TRACKER GENERATION

Gemini returns structured JSON following the application's predefined schema.

The output should include:

- Tracker title.
- Description.
- Category.
- Goal.
- Start date.
- Target date.
- Estimated duration.
- Weekly schedule.
- Main sections.
- Milestones.
- Tasks.
- Priority levels.
- Estimated task durations.
- Completion criteria.
- Progress measurement rules.
- Optional resources.
- AI-generated recommendations.

STEP 4 — VALIDATION

The backend must validate the response using Zod.

Never directly trust model-generated JSON.

Check:
- Required properties.
- Correct data types.
- Valid dates.
- Valid priorities.
- Reasonable task counts.
- Valid milestone relationships.
- Valid task dependencies.
- Valid progress values.
- No malformed or duplicated identifiers.

If validation fails, attempt a controlled repair or regeneration.

Limit automatic retries.

Never save an invalid tracker.

STEP 5 — PREVIEW

Show the generated tracker before saving.

The user must be able to:
- Edit the title.
- Edit the description.
- Change the start date.
- Change the deadline.
- Edit sections.
- Add or remove milestones.
- Add or remove tasks.
- Change task dates.
- Change priorities.
- Adjust estimated durations.
- Regenerate selected sections.
- Ask AI to modify the entire plan.

Provide:

"Save Tracker"

and

"Ask AI to Improve"

Do not automatically save a generated tracker without user approval.

STEP 6 — SAVE

Once approved, persist the tracker in MongoDB.

Generate permanent database IDs on the server.

Do not rely on temporary Gemini-generated IDs as database identifiers.

STEP 7 — DASHBOARD

Open the newly created tracker dashboard.

The generated tasks and milestones must be fully interactive.

---

# 3. UNIVERSAL TRACKER ENGINE

Do not build separate hardcoded systems for each tracker category.

Create one flexible tracker engine that supports different tracker types.

Initial supported categories:

1. Learning.
2. Habit tracking.
3. Project management.
4. Fitness.
5. Exam preparation.
6. Personal goals.
7. Finance and savings.
8. Custom trackers.

Each tracker uses common entities:

- Tracker.
- Section.
- Milestone.
- Task.
- Progress record.
- Note.
- Activity record.

However, trackers may have different measurement configurations.

## 3.1 Learning tracker

Example:

Cybersecurity Learning Roadmap.

Features:
- Learning phases.
- Topics.
- Daily study tasks.
- Weekly goals.
- Practical exercises.
- Resources.
- Study duration.
- Learning notes.
- Completion status.
- Knowledge checkpoints.

Possible task statuses:
- Not started.
- In progress.
- Completed.
- Skipped.
- Blocked.

Learning-specific fields:
- Subject.
- Topic.
- Estimated study time.
- Actual study time.
- Difficulty.
- Resource links.
- Learning notes.
- Understanding rating.

## 3.2 Habit tracker

Example:

Daily coding habit.

Features:
- Daily completion.
- Weekly frequency.
- Streaks.
- Calendar view.
- Completion history.
- Habit notes.

Support:
- Daily.
- Specific weekdays.
- Weekly targets.
- Custom intervals.

Do not break streaks incorrectly when a habit is not scheduled on a particular day.

## 3.3 Project tracker

Example:

Build an open-world adventure game.

Features:
- Project phases.
- Milestones.
- Tasks.
- Dependencies.
- Deadlines.
- Priorities.
- Progress.
- Notes.
- Blockers.

## 3.4 Fitness tracker

Example:

Six-month fitness programme.

Features:
- Workout sessions.
- Exercise records.
- Sets and repetitions.
- Weight tracking.
- Duration.
- Measurements.
- Historical progress.

Do not assume all fitness tasks are simply checkboxes.

## 3.5 Exam preparation tracker

Features:
- Subjects.
- Topics.
- Study sessions.
- Practice tests.
- Scores.
- Revision dates.
- Exam deadlines.
- Weak-topic identification.

## 3.6 Finance and savings tracker

Features:
- Savings targets.
- Transactions or manual entries.
- Current balance.
- Target balance.
- Progress history.
- Target date.

Do not connect bank accounts in the initial version.

## 3.7 Custom tracker

Allow Gemini to generate a custom tracker using the universal data model.

The user should be able to describe unusual tracking requirements without the application becoming limited to predefined categories.

For example:

"Track how many hours I spend developing my game each day, which features I complete and the bugs I fix."

The AI should choose appropriate fields and measurements.

---

# 4. MAIN APPLICATION PAGES

Build a polished application with the following pages.

## 4.1 Landing page

Create a professional landing page explaining the product.

Sections:

- Hero section.
- Clear product explanation.
- Interactive-looking prompt example.
- How it works.
- Supported tracker categories.
- Key features.
- Example dashboard previews.
- Call to action.
- Footer.

Hero headline example:

"Your goals. Your plan. One intelligent tracker."

Subheading:

"Describe what you want to achieve. Let AI build your personalised tracking workspace."

Primary button: Create Your First Tracker.

Secondary button: Explore Features.

Do not make exaggerated claims about AI.

## 4.2 Authentication

Support:
- Sign up.
- Login.
- Logout.
- Password reset.
- Email verification where practical.
- Protected routes.

Users must have their own accounts and private data.

Implement secure authentication.

Use password hashing with bcrypt or Argon2.

Use secure HTTP-only cookies for authentication where practical.

Do not store authentication tokens in localStorage by default.

## 4.3 Main dashboard

This should be the main home screen after login.

Display:

- Welcome message.
- AI prompt creation area.
- Total active trackers.
- Tasks due today.
- Completed tasks this week.
- Overall progress.
- Recent activity.
- Upcoming deadlines.
- Current streaks where relevant.
- Quick access to recent trackers.

Show trackers as attractive cards.

Each tracker card should include:

- Title.
- Category.
- Short description.
- Progress.
- Completion percentage.
- Deadline.
- Last updated.
- Status.

Include:
- Search.
- Category filtering.
- Sorting.
- Grid/list view.

Do not overload the dashboard with unnecessary widgets.

## 4.4 Tracker detail page

Every tracker should have its own dashboard.

Suggested sections:

Overview:
- Tracker description.
- Overall progress.
- Goal.
- Start date.
- Deadline.
- Time remaining.
- Current status.

Tasks:
- Task list.
- Completion controls.
- Due dates.
- Priorities.
- Estimated time.
- Actual time.

Milestones:
- Milestone progress.
- Completion dates.
- Related tasks.

Calendar:
- Daily and weekly schedule.
- Upcoming tasks.
- Completed tasks.

Notes:
- Personal notes.
- Learning notes.
- Important discoveries.

Analytics:
- Progress over time.
- Task completion.
- Consistency.
- Time invested.
- Milestone completion.

AI Assistant:
- Ask questions about the tracker.
- Request plan improvements.
- Adjust schedules.
- Generate missing tasks.
- Explain difficult concepts.

## 4.5 Task detail interface

Users should be able to open a task and see:

- Title.
- Description.
- Completion criteria.
- Due date.
- Estimated duration.
- Actual duration.
- Priority.
- Status.
- Notes.
- Related milestone.
- Dependencies.
- Resources.

Allow users to update tasks without requiring AI.

---

# 5. GEMINI AI INTEGRATION

Gemini is the AI provider for this application.

IMPORTANT:
- Use Google Gemini API only.
- Do not use Anthropic API.
- Do not integrate OpenAI API.
- Claude Code is only being used to develop this project.
- Gemini API is used inside the finished application.

Use the official JavaScript SDK:

@google/genai

Keep Gemini integration in the backend.

Never expose GEMINI_API_KEY in frontend code.

Use environment variables.

Example:

GEMINI_API_KEY=your_key
GEMINI_MODEL=your_supported_model
MONGODB_URI=your_connection_string
JWT_SECRET=your_secret
CLIENT_URL=http://localhost:5173
PORT=5000

Use the current official Gemini documentation when implementing the integration.

Documentation:
https://ai.google.dev/gemini-api/docs

SDK:
https://googleapis.github.io/js-genai/

Use structured output with a defined response schema wherever supported.

Use Zod for additional server-side validation.

Do not depend on arbitrary text parsing.

## 5.1 AI capabilities

Implement these capabilities progressively.

A. Generate tracker from prompt.

B. Modify existing tracker.

Example:
"Move my networking topics to next week and keep the rest unchanged."

C. Generate additional tasks.

Example:
"Add more practical Linux exercises."

D. Simplify a plan.

Example:
"This plan is too difficult for a beginner. Make it easier."

E. Increase difficulty.

Example:
"I have completed the basics. Increase the difficulty."

F. Recover missed progress.

Example:
"I missed five days. Reorganise my schedule without extending my deadline if possible."

G. Explain tasks.

Example:
"Explain what I need to learn before completing this task."

H. Generate review questions.

Example:
"Create five questions to test my understanding of DNS."

I. Weekly review.

Example:
"Analyse my progress this week and tell me where I am falling behind."

J. Suggest next steps.

Example:
"What should I focus on next?"

## 5.2 Context-aware AI

When a user asks Gemini about an existing tracker, provide only relevant context:

- Tracker information.
- Relevant tasks.
- Completed work.
- Remaining work.
- Recent progress.
- User's request.

Do not send the entire database to Gemini.

Do not send passwords, tokens, or unrelated personal information.

## 5.3 AI modification safety

This is critical.

Gemini should not directly modify the database.

Implement this flow:

1. User requests a change.
2. Backend retrieves the relevant tracker data.
3. Gemini generates a structured change proposal.
4. Backend validates the proposed changes.
5. Frontend displays a change preview.
6. User confirms.
7. Backend applies the approved changes.

Example:

User:
"Move all unfinished tasks to next week."

AI proposal:
- Task A: old date → new date.
- Task B: old date → new date.
- Task C: old date → new date.

The user reviews and approves.

Never silently overwrite completed work.

Never delete tasks automatically.

Preserve completed tasks and historical records.

---

# 6. DATA MODEL AND DATABASE DESIGN

Use MongoDB with Mongoose.

Design the database carefully before implementation.

Suggested collections:

## Users

Fields:
- _id
- name
- email
- passwordHash
- avatar
- timezone
- preferences
- createdAt
- updatedAt

## Trackers

Fields:
- _id
- ownerId
- title
- description
- category
- trackerType
- goal
- startDate
- targetDate
- status
- configuration
- sharingSettings
- createdAt
- updatedAt

## Sections

Fields:
- _id
- trackerId
- title
- description
- order
- createdAt

## Milestones

Fields:
- _id
- trackerId
- sectionId
- title
- description
- dueDate
- status
- order
- completionCriteria

## Tasks

Fields:
- _id
- trackerId
- sectionId
- milestoneId
- title
- description
- status
- priority
- dueDate
- estimatedMinutes
- actualMinutes
- order
- dependencies
- completionCriteria
- completedAt
- metadata
- createdAt
- updatedAt

## ProgressRecords

Fields:
- _id
- trackerId
- userId
- taskId
- metric
- value
- recordedAt
- note

## Notes

Fields:
- _id
- userId
- trackerId
- taskId
- title
- content
- createdAt
- updatedAt

## ActivityLogs

Fields:
- _id
- userId
- trackerId
- action
- description
- metadata
- createdAt

## TrackerMembers

Fields:
- _id
- trackerId
- userId
- role
- permissions
- invitedBy
- joinedAt

Use proper references, indexes and validation.

Avoid duplicating information unnecessarily.

Use transactions where multi-document operations require atomicity.

Define ownership and authorisation rules for every database operation.

Store dates consistently in UTC and convert them to the user's configured timezone for display.

---

# 7. PROGRESS CALCULATION ENGINE

Do not let Gemini calculate authoritative progress.

The application must calculate progress from actual database records.

For a simple task-based tracker:

Progress percentage =
(completed eligible tasks / total eligible tasks) × 100.

However, support weighted progress when appropriate.

Example:

A major milestone may be worth more than a small preparation task.

Support:
- Task completion.
- Milestone completion.
- Weighted progress.
- Time-based progress.
- Numeric measurements.
- Habit completion.
- Goal target measurements.

Important rules:

- Skipped tasks must not automatically count as completed.
- Deleted tasks must not distort historical records.
- Reopening a task must update current progress.
- Completed tasks should retain their completion history.
- Avoid dividing by zero.
- Prevent progress from exceeding 100% unless the metric explicitly permits it.

Keep the calculation logic independent of React and Gemini.

Write automated tests for all progress calculations.

---

# 8. SOCIAL AND FRIEND FEATURES

This application is intended for me and my friends, so design the system to support multiple users.

However, sharing should be optional.

Initial features:

- User profiles.
- Add friends by username or invitation.
- Share a tracker.
- Invite someone using an invitation link.
- View shared trackers.
- Collaborative project tracking.
- Member roles.
- Activity feed for shared trackers.

Permissions:

OWNER:
- Full control.
- Manage sharing.
- Delete tracker.
- Manage members.

EDITOR:
- Edit tasks.
- Update progress.
- Add notes.
- Edit allowed tracker information.

VIEWER:
- View tracker.
- View progress.
- Cannot edit.

Privacy:
- Private by default.
- Users cannot see another user's private trackers.
- Shared trackers must have explicit membership.
- Check permissions on the backend for every operation.
- Never rely on hiding frontend buttons as an access-control mechanism.

Do not build a complex social network.

Focus on useful collaboration.

---

# 9. UI AND DESIGN DIRECTION

The application should feel like a modern premium SaaS product.

Design inspiration:
- Linear.
- Notion.
- Todoist.
- Modern productivity dashboards.

Do not copy their branding or exact layouts.

Visual direction:

- Minimal.
- Clean.
- Professional.
- Modern.
- Comfortable to use for long periods.
- Excellent typography.
- Good spacing.
- Subtle animations.
- Clear information hierarchy.

Use a consistent design system.

Suggested stack:
- Tailwind CSS.
- shadcn/ui where appropriate.
- Lucide icons.
- Recharts for analytics.
- React Hook Form.
- Zod.

Support:
- Dark mode.
- Light mode.
- Responsive desktop layout.
- Tablet layout.
- Mobile layout.

Use a collapsible sidebar.

Suggested sidebar:

WORKSPACE
- Overview
- My Trackers
- Shared With Me
- Calendar
- Analytics

PERSONAL
- Notes
- Activity
- Friends

SETTINGS
- Profile
- Preferences
- AI Settings

The sidebar should be responsive.

## Important UI requirements

- No unnecessary gradients everywhere.
- No excessive rounded cards.
- No giant empty spaces.
- No inconsistent spacing.
- No excessive animation.
- No fake buttons.
- No dead links.
- No placeholder dashboards presented as finished functionality.
- Every visible control must have a working action.
- Use skeleton loading states.
- Use meaningful empty states.
- Use confirmation dialogs for destructive actions.
- Show useful error messages.
- Include toast notifications.

Create a visually excellent prompt-generation experience.

This is the application's main differentiator and deserves special attention.

---

# 10. TECHNICAL ARCHITECTURE

Use a monorepo structure.

Recommended stack:

FRONTEND:
- React.
- TypeScript.
- Vite.
- Tailwind CSS.
- shadcn/ui.
- React Router.
- TanStack Query.
- React Hook Form.
- Zod.
- Recharts.

BACKEND:
- Node.js.
- Express.
- TypeScript.
- MongoDB.
- Mongoose.
- Zod.
- @google/genai.

TESTING:
- Vitest.
- React Testing Library.
- Supertest.
- Playwright for end-to-end testing.

PROJECT STRUCTURE:

trackmate-ai/
│
├── client/
│   ├── src/
│   │   ├── components/
│   │   │   ├── ui/
│   │   │   ├── layout/
│   │   │   ├── dashboard/
│   │   │   ├── trackers/
│   │   │   ├── tasks/
│   │   │   └── ai/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   ├── types/
│   │   ├── utils/
│   │   └── styles/
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   │   ├── gemini/
│   │   │   ├── tracker/
│   │   │   ├── progress/
│   │   │   └── sharing/
│   │   ├── validators/
│   │   ├── utils/
│   │   ├── types/
│   │   └── app.ts
│   └── package.json
│
├── shared/
│   ├── schemas/
│   ├── types/
│   └── constants/
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── API.md
│   └── DEVELOPMENT.md
│
├── PROJECT_PLAN.md
├── README.md
├── .env.example
└── package.json

Keep the frontend and backend clearly separated.

Share types and validation schemas where appropriate.

Do not put business logic inside React components.

Do not put all backend logic in route handlers.

Use a service/controller/repository structure where it improves maintainability.

Do not overengineer.

---

# 11. API DESIGN

Create REST APIs.

Suggested endpoints:

AUTH:
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET /api/auth/me
POST /api/auth/forgot-password
POST /api/auth/reset-password

TRACKERS:
GET /api/trackers
POST /api/trackers
GET /api/trackers/:id
PATCH /api/trackers/:id
DELETE /api/trackers/:id

TASKS:
GET /api/trackers/:trackerId/tasks
POST /api/trackers/:trackerId/tasks
PATCH /api/tasks/:taskId
DELETE /api/tasks/:taskId
POST /api/tasks/:taskId/complete

MILESTONES:
GET /api/trackers/:trackerId/milestones
POST /api/trackers/:trackerId/milestones
PATCH /api/milestones/:milestoneId

PROGRESS:
GET /api/trackers/:trackerId/progress
POST /api/trackers/:trackerId/progress

NOTES:
GET /api/trackers/:trackerId/notes
POST /api/trackers/:trackerId/notes
PATCH /api/notes/:noteId
DELETE /api/notes/:noteId

AI:
POST /api/ai/generate-tracker
POST /api/ai/clarify
POST /api/ai/modify-tracker
POST /api/ai/generate-tasks
POST /api/ai/explain-task
POST /api/ai/review-progress
POST /api/ai/weekly-review

SHARING:
POST /api/trackers/:id/invitations
GET /api/trackers/:id/members
PATCH /api/trackers/:id/members/:memberId
DELETE /api/trackers/:id/members/:memberId

Implement pagination, filtering and sorting where necessary.

Use consistent response structures.

Validate all incoming requests.

Add rate limiting to authentication and AI endpoints.

Never expose internal stack traces to users.

---

# 12. SECURITY AND RELIABILITY

This application will store personal information and user progress.

Security must be considered from the beginning.

Requirements:

- Secure password hashing.
- Secure authentication.
- Server-side authorisation.
- Ownership verification.
- Input validation.
- Request size limits.
- Rate limiting.
- CORS configuration.
- Secure HTTP headers.
- Protection against NoSQL injection.
- Protection against XSS.
- Safe rendering of user-generated content.
- Secure cookie configuration.
- Environment variable management.
- No secrets in Git.
- No API keys in frontend bundles.
- No unrestricted database queries.
- Proper error handling.
- Audit logging for important sharing and permission changes.

Gemini output is untrusted input.

Validate all AI-generated data before using it.

Treat instructions inside user prompts and imported content as untrusted data. The AI must not be able to bypass application permissions.

Add usage limits for AI requests.

Do not send unnecessary user information to Gemini.

Implement reasonable API timeouts and controlled retries.

Do not retry requests indefinitely.

---

# 13. ANALYTICS AND INSIGHTS

Create useful progress analytics.

Dashboard analytics:

- Overall progress.
- Completed tasks.
- Remaining tasks.
- Completion trends.
- Daily activity.
- Weekly activity.
- Time invested.
- Milestones achieved.
- Upcoming deadlines.

Tracker-specific analytics:

For learning:
- Study hours.
- Topics completed.
- Learning consistency.
- Weekly learning progress.

For habits:
- Completion rate.
- Current streak.
- Longest streak.
- Calendar heatmap.

For projects:
- Tasks completed.
- Milestones achieved.
- Overdue tasks.
- Completion trend.

For fitness:
- Measurements.
- Workout consistency.
- Performance history.

For savings:
- Current amount.
- Target amount.
- Savings rate.
- Historical contributions.

Only display metrics that make sense for the selected tracker.

Never invent data to make charts look populated.

---

# 14. AI USAGE AND COST MANAGEMENT

Gemini API usage must be controlled.

Requirements:

- Use a suitable supported Gemini model.
- Keep the model name configurable through environment variables.
- Prefer a cost-efficient model for routine generation and classification.
- Use stronger models only where justified.
- Keep prompts concise and focused.
- Send relevant tracker context only.
- Avoid regenerating entire trackers when a small change is sufficient.
- Limit output size.
- Add per-user usage limits.
- Track AI usage.
- Handle quota errors.
- Handle rate limits.
- Handle unavailable API services.
- Display understandable error messages.

Create an AI usage record containing:
- User ID.
- Request type.
- Model.
- Timestamp.
- Token usage if available.
- Success or failure.
- Estimated cost if reliable pricing information is available.

Do not hardcode outdated model pricing.

Do not make the application dependent on Gemini for ordinary tracker operations.

---

# 15. USER EXPERIENCE DETAILS

The application should feel useful from the first login.

First-time experience:

1. User registers.
2. User enters the dashboard.
3. Show a short welcome message.
4. Explain the prompt-generation feature.
5. Provide example prompts.
6. User creates their first tracker.
7. User previews the generated plan.
8. User saves it.
9. Dashboard updates immediately.

Add an empty state when no trackers exist.

Example:

"Your next goal starts here."

"Tell us what you want to achieve and we'll build your tracking workspace."

The user should never need to manually configure dozens of fields to get started.

## Daily interaction

Make it easy to return every day.

Useful features:
- Today's tasks.
- Continue where you left off.
- Quick task completion.
- Quick notes.
- Daily progress summary.
- Upcoming milestones.
- Weekly review.

Do not overwhelm the user with notifications.

Notifications can be added later.

---

# 16. MVP SCOPE — WHAT MUST BE BUILT FIRST

Do not attempt to build everything simultaneously.

The first release should contain:

1. Landing page.
2. Registration and login.
3. Main dashboard.
4. Natural-language tracker creation.
5. Gemini integration.
6. Structured tracker generation.
7. Preview and editing.
8. Save tracker.
9. Tracker detail page.
10. Sections and milestones.
11. Task management.
12. Progress calculation.
13. Notes.
14. Basic analytics.
15. Responsive design.
16. Basic security and testing.

The first version must work end-to-end.

Do not spend weeks building social features before the core tracker works.

---

# 17. DEVELOPMENT PHASES

Implement the application in carefully controlled phases.

Do not try to generate the entire application in one enormous coding operation.

For every phase:
- Inspect the existing project.
- Understand the current architecture.
- Implement the requested functionality.
- Run tests.
- Run the application.
- Fix errors.
- Verify the actual user flow.
- Update documentation.
- Update PROJECT_PLAN.md.
- Report completed work and remaining issues.

Do not mark features complete just because code was generated.

## PHASE 0 — PROJECT ANALYSIS AND ARCHITECTURE

Tasks:
- Inspect repository.
- Check existing code and dependencies.
- Establish architecture.
- Decide folder structure.
- Define database models.
- Define shared schemas.
- Define API contracts.
- Define authentication approach.
- Define Gemini integration approach.
- Create implementation roadmap.

Deliverables:
- PROJECT_PLAN.md.
- ARCHITECTURE.md.
- DATABASE.md.
- API.md.
- DEVELOPMENT.md.

Do not build the full application yet.

## PHASE 1 — PROJECT FOUNDATION

Tasks:
- Set up monorepo.
- Configure React, Vite and TypeScript.
- Configure Express and TypeScript.
- Configure MongoDB.
- Configure shared types.
- Configure Tailwind and UI library.
- Create application layout.
- Add environment configuration.
- Add health endpoint.
- Verify frontend/backend connectivity.

Deliverable: A working application foundation.

## PHASE 2 — DESIGN SYSTEM AND FRONTEND

Tasks:
- Build landing page.
- Build dashboard layout.
- Build sidebar.
- Build top navigation.
- Build responsive components.
- Build tracker cards.
- Build prompt creation interface.
- Build loading and empty states.
- Implement light/dark themes.

Use realistic mock data temporarily, but clearly separate mock data from production services.

Deliverable: A complete navigable frontend foundation.

## PHASE 3 — AUTHENTICATION AND DATABASE

Tasks:
- User model.
- Registration.
- Login.
- Logout.
- Authentication middleware.
- Protected routes.
- Tracker model.
- Task model.
- Milestone model.
- Notes model.
- Ownership checks.

Deliverable: Real user accounts and persistent database operations.

## PHASE 4 — CORE TRACKER ENGINE

Tasks:
- Create tracker.
- Edit tracker.
- Delete tracker.
- Create sections.
- Create milestones.
- Create tasks.
- Update task status.
- Complete and reopen tasks.
- Add notes.
- Calculate progress.
- Display tracker dashboard.

Deliverable: A fully functional tracker without AI.

This phase is essential. The tracker engine must work independently of Gemini.

## PHASE 5 — GEMINI AI INTEGRATION

Tasks:
- Install @google/genai.
- Configure backend Gemini service.
- Add structured output schema.
- Add Zod validation.
- Implement prompt analysis.
- Implement clarification workflow.
- Implement tracker generation.
- Implement preview.
- Implement approval and save.
- Add API error handling.
- Add usage tracking.

Deliverable: Natural-language tracker generation.

Test multiple categories, not just learning plans.

## PHASE 6 — ADVANCED AI FEATURES

Tasks:
- Modify existing tracker.
- Generate additional tasks.
- Explain tasks.
- Simplify plans.
- Adjust schedules.
- Recover missed progress.
- Generate weekly reviews.
- Recommend next steps.

Every modification must use a preview and confirmation process.

Deliverable: Context-aware AI assistant.

## PHASE 7 — ANALYTICS

Tasks:
- Progress charts.
- Daily activity.
- Weekly activity.
- Time tracking.
- Milestone analytics.
- Category-specific metrics.
- Calendar heatmap.

Deliverable: Useful analytics based on real user data.

## PHASE 8 — FRIENDS AND COLLABORATION

Tasks:
- Profiles.
- Invitations.
- Tracker sharing.
- Roles and permissions.
- Shared tracker view.
- Collaborative updates.
- Activity history.

Deliverable: Safe multi-user collaboration.

## PHASE 9 — TESTING AND OPTIMISATION

Tasks:
- Unit tests.
- API tests.
- Authentication tests.
- AI schema tests.
- Permission tests.
- End-to-end tests.
- Responsive testing.
- Performance optimisation.
- Accessibility improvements.
- Error handling review.

Deliverable: Stable release candidate.

## PHASE 10 — DEPLOYMENT

Prepare production deployment.

Suggested hosting:
- Frontend: Vercel.
- Backend: Render or another suitable Node.js host.
- Database: MongoDB Atlas.

Configure:
- Production environment variables.
- HTTPS.
- CORS.
- Secure cookies.
- Database access.
- Health checks.
- Logging.
- Error monitoring.
- Rate limits.

Create a clear deployment guide.

Do not expose secrets in deployment logs.

---

# 18. QUALITY REQUIREMENTS

The following standards are mandatory:

1. TypeScript should be used throughout the application.
2. Avoid unnecessary use of `any`.
3. Keep components reusable.
4. Keep business logic outside UI components.
5. Keep API services organised.
6. Validate API requests.
7. Validate Gemini responses.
8. Implement proper loading states.
9. Implement proper error states.
10. Avoid duplicate database operations.
11. Avoid unnecessary API requests.
12. Use database indexes appropriately.
13. Keep the application responsive.
14. Test important functionality.
15. Do not use fake production data.
16. Do not leave unfinished buttons.
17. Do not silently swallow errors.
18. Do not introduce unnecessary dependencies.
19. Do not rewrite working architecture without a clear reason.
20. Keep documentation up to date.

## Important progress rules

A task marked completed must remain completed unless the user explicitly changes it.

Historical progress must be preserved.

Do not silently remove completed tasks during AI plan regeneration.

Do not overwrite user-written notes.

When a plan changes, retain a clear record of what changed.

---

# 19. FUTURE FEATURES — NOT PART OF THE INITIAL MVP

Design the architecture so these features can be added later.

- AI-generated study flashcards.
- AI quizzes.
- Spaced repetition.
- Learning assessments.
- Import tracker from PDF.
- Import tracker from a document.
- Export to PDF.
- Export to CSV.
- Calendar integrations.
- Email reminders.
- Push notifications.
- Mobile application.
- Public tracker templates.
- Community-created templates.
- Friend leaderboards.
- Group challenges.
- AI voice input.
- AI-generated daily briefings.
- Advanced custom metrics.
- Browser extension.
- Offline support.

Do not implement these until the core application is stable.

---

# 20. ACCEPTANCE CRITERIA

The MVP is not complete until the following real-world flow works:

1. A new user can register.
2. The user can log in.
3. The user can create a tracker by writing a simple prompt.
4. Gemini understands the prompt.
5. Gemini generates a structured tracker.
6. The backend validates the generated structure.
7. The user sees an editable preview.
8. The user can modify the generated tasks.
9. The user can save the tracker.
10. The tracker is persisted in MongoDB.
11. The user can open the tracker later.
12. The user can complete a task.
13. Progress updates correctly.
14. The user can add notes.
15. The user can see meaningful analytics.
16. The user can log out and log in again without losing data.
17. Another user cannot access private tracker data.
18. The application remains usable when Gemini is temporarily unavailable.
19. The interface works on desktop and mobile.
20. All important controls work.

---

# 21. INITIAL TEST SCENARIOS

Use these prompts to test the AI generation system.

TEST A — LEARNING

"I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks."

Expected:
- Learning tracker.
- Logical learning progression.
- Daily tasks.
- Weekly milestones.
- Practical activities.
- Reasonable study durations.

TEST B — PROJECT

"I want to build a 3D open-world game in Unreal Engine. I am working alone and can spend two hours per day. Create a realistic six-month development tracker."

Expected:
- Project tracker.
- Development phases.
- Milestones.
- Dependencies.
- Development tasks.
- Priorities.

TEST C — HABIT

"I want to read for 30 minutes every day and track my consistency for 90 days."

Expected:
- Habit tracker.
- Daily schedule.
- Streak tracking.
- Calendar.
- Completion history.

TEST D — EXAM PREPARATION

"I have four months to prepare for IELTS. Create a study tracker covering reading, listening, speaking and writing. I can study one hour daily."

Expected:
- Exam tracker.
- Subject sections.
- Daily activities.
- Practice tests.
- Revision milestones.

TEST E — FINANCE

"I want to save AUD 5,000 in ten months. Track my contributions and remaining target."

Expected:
- Savings tracker.
- Numeric target.
- Contribution records.
- Progress calculation.
- Target date.

TEST F — CUSTOM

"I want to track my game development daily. I want to record development hours, features completed, bugs fixed and what I plan to do tomorrow."

Expected:
- Custom tracker.
- Appropriate custom metrics.
- Daily records.
- Historical progress.

---

# 22. INSTRUCTIONS TO CLAUDE CODE

You are the lead software architect and senior full-stack engineer responsible for developing TrackMate AI.

Do not immediately start generating hundreds of files.

First understand the product and inspect the existing repository.

Your responsibilities:

- Make sensible engineering decisions.
- Maintain a clean architecture.
- Build reliable features.
- Keep the product simple for users.
- Avoid unnecessary complexity.
- Prioritise working functionality over impressive-looking mockups.
- Think about security and data integrity.
- Test what you build.

IMPORTANT DEVELOPMENT BEHAVIOUR:

1. Read this entire document before beginning.
2. Inspect the repository and existing files.
3. Identify existing reusable code.
4. Do not destroy working code unnecessarily.
5. Do not make assumptions about existing infrastructure.
6. Create a detailed implementation plan.
7. Identify potential architectural problems early.
8. Explain important technical decisions.
9. Work phase by phase.
10. Do not skip testing.
11. Update PROJECT_PLAN.md as development progresses.
12. Keep a list of completed, pending and blocked features.
13. Never claim something works without testing it.
14. If a requirement is ambiguous, make a sensible documented decision or ask me one focused question.
15. Do not expand the scope without a good reason.
16. make a PROJECT_STATUS.md, and update everything on it so that you can read it later and understand what changes you have done.

When a phase is complete, provide:

- What was implemented.
- Files created or modified.
- Database changes.
- API changes.
- Tests performed.
- Known issues.
- Remaining work.
- The exact next phase.

Do not start the next major phase until the current phase has been tested and is stable.

## FIRST TASK

Start with PHASE 0 only.

Read the project specification.

Inspect the existing repository.

Then prepare:

1. A technical architecture proposal.
2. A complete database design.
3. A proposed API structure.
4. A frontend component architecture.
5. A Gemini integration design.
6. A security plan.
7. A development roadmap.
8. A list of technical risks and how to avoid them.

Pay particular attention to the universal tracker engine and the prompt-to-tracker generation workflow.

The most important architectural decision is that Gemini generates structured tracker data, while the application itself manages persistence, task completion, permissions, progress calculations and analytics.

Do not begin full implementation until the architecture is documented and reviewed.

The goal is to build a genuinely useful, reliable, extensible application that people will want to use every day.

**Build a real product, not just a demo.**