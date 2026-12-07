import { ApiError, API_URL, DASHBOARD_URL, DEFAULT_PROJECT_ID, request } from './client.js';
import { JsonObject, JsonValue, Tool } from './types.js';

interface MeResponse {
  user?: { id?: string; email?: string | null; authMethod?: string | null; scopes?: string[] | null };
}

/** Who the token belongs to, what it can do, and which tools it cannot use. */
export async function whoami(allTools: Tool[]) {
  const me = (await request('GET', '/v1/dashboard/me')) as MeResponse;
  const scopes = me.user?.scopes ?? null;

  let projects: JsonValue | string;
  try {
    projects = await request('GET', '/v1/dashboard/projects');
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 403) throw error;
    projects = 'Unavailable: the token lacks the "projects:read" scope.';
  }

  // Scopes are null for browser sessions, which can do everything.
  const unavailableTools = scopes
    ? allTools
        .filter((tool) => tool.requiredScopes.some((scope) => !scopes.includes(scope)))
        .map((tool) => ({ tool: tool.name, missingScopes: tool.requiredScopes.filter((scope) => !scopes.includes(scope)) }))
    : [];

  return {
    user: { id: me.user?.id ?? null, email: me.user?.email ?? null, authMethod: me.user?.authMethod ?? null },
    scopes,
    unavailableTools,
    projects,
    defaultProjectId: DEFAULT_PROJECT_ID ?? null,
    apiUrl: API_URL,
    dashboardUrl: DASHBOARD_URL,
    manageTokensAt: `${DASHBOARD_URL}/dashboard/settings`
  };
}

/** The API the CLI uses when given no --api-url. */
const CLI_DEFAULT_API_URL = 'https://api.traceiq.run';

/** What the CLI writes for each framework it detects, so the assistant knows what to expect. */
export const SETUP_FRAMEWORKS = {
  nextjs: {
    name: 'Next.js',
    env: ['NEXT_PUBLIC_TRACEIQ_PROJECT_ID', 'NEXT_PUBLIC_TRACEIQ_WRITE_KEY', 'NEXT_PUBLIC_TRACEIQ_API_URL'],
    package: 'traceiq-sdk-js'
  },
  'vite-react': {
    name: 'Vite + React',
    env: ['VITE_TRACEIQ_PROJECT_ID', 'VITE_TRACEIQ_WRITE_KEY', 'VITE_TRACEIQ_API_URL'],
    package: 'traceiq-sdk-js'
  },
  node: {
    name: 'Node.js',
    env: ['TRACEIQ_PROJECT_ID', 'TRACEIQ_WRITE_KEY', 'TRACEIQ_API_URL'],
    package: 'traceiq-sdk-js'
  }
} as const;

type SetupFramework = keyof typeof SETUP_FRAMEWORKS;

interface ProjectSummary {
  id: string;
  name?: string;
  organizationName?: string;
  role?: string;
}

interface WriteKeyResponse {
  project?: { id?: string; name?: string; organizationId?: string };
  writeKey?: { value?: string; prefix?: string };
}

function projectList(value: JsonValue): ProjectSummary[] {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as JsonObject).projects)
      ? ((value as JsonObject).projects as JsonValue[])
      : [];
  return list
    .filter((item): item is JsonObject => Boolean(item) && typeof item === 'object' && !Array.isArray(item) && typeof (item as JsonObject).id === 'string')
    .map((item) => ({
      id: item.id as string,
      name: typeof item.name === 'string' ? item.name : undefined,
      organizationName: typeof item.organizationName === 'string' ? item.organizationName : undefined,
      role: typeof item.role === 'string' ? item.role : undefined
    }));
}

/** The npx commands the assistant runs in the user's repo. Values are [A-Za-z0-9_-], so no quoting. */
export function setupCommands(projectId: string, writeKey: string, apiUrl = API_URL) {
  const apiFlag = apiUrl.replace(/\/+$/, '') === CLI_DEFAULT_API_URL ? '' : ` --api-url ${apiUrl.replace(/\/+$/, '')}`;
  return {
    install: `npx -y traceiq-cli@latest setup --yes --skip-verify --project-id ${projectId} --write-key ${writeKey}${apiFlag}`,
    verify: `npx -y traceiq-cli@latest verify --probe --timeout 60${apiFlag}`,
    verifyFromApp: `npx -y traceiq-cli@latest verify --timeout 180${apiFlag}`
  };
}

/**
 * Gets everything an assistant needs to install TraceIQ in the user's repo with the CLI.
 * The remote server cannot touch the user's files, so it never installs anything itself:
 * it picks the project, adds a write key, and returns the command for the assistant to run
 * (visibly, so the user sees and approves the install).
 */
export async function setupProject(args: JsonObject, dashboardUrl = DASHBOARD_URL, apiUrl = API_URL) {
  const framework = typeof args.framework === 'string' && args.framework in SETUP_FRAMEWORKS ? (args.framework as SetupFramework) : null;
  let projectId = typeof args.projectId === 'string' && args.projectId.trim() ? args.projectId.trim() : undefined;
  let projectName: string | undefined;

  if (!projectId) {
    const projects = projectList(await request('GET', '/v1/dashboard/projects'));
    if (projects.length === 0) {
      return {
        status: 'no_project',
        message:
          'This TraceIQ account has no project yet. Ask the user to create one in the dashboard, then call setup_project again.',
        createProjectUrl: `${dashboardUrl}/dashboard`
      };
    }
    if (projects.length > 1) {
      return {
        status: 'choose_project',
        message: 'Several projects are available. Ask the user which one this repo should send data to, then call setup_project again with its projectId.',
        projects: projects as unknown as JsonValue
      };
    }
    projectId = projects[0].id;
    projectName = projects[0].name;
  }

  const created = (await request('POST', `/v1/dashboard/projects/${encodeURIComponent(projectId)}/write-keys`, {
    body: { name: 'MCP setup' }
  })) as WriteKeyResponse;
  const writeKey = created.writeKey?.value;
  if (!writeKey) throw new Error('TraceIQ did not return a write key for this project.');
  projectName = created.project?.name ?? projectName;

  const commands = setupCommands(projectId, writeKey, apiUrl);
  const dashboard = new URL(`${dashboardUrl}/dashboard`);
  dashboard.searchParams.set('projectId', projectId);
  if (created.project?.organizationId) dashboard.searchParams.set('organizationId', created.project.organizationId);

  return {
    status: 'ready',
    project: { id: projectId, name: projectName ?? null },
    writeKey,
    writeKeyNote:
      'A new write key was added for this setup; existing keys keep working. Write keys are publishable: they only send data in and end up in client bundles.',
    run: {
      command: commands.install,
      where: "The root of the user's app (the folder with its package.json). Run it in your own shell, where the user can see it.",
      what:
        'Detects the framework (Next.js, Vite + React or Node), installs traceiq-sdk-js with the project\'s package manager, adds the provider or init code, writes the env vars below to the env file, and allows api.traceiq.run in a Content-Security-Policy if one is found. --yes never prompts; it exits 1 if it cannot finish.'
    },
    envVars: framework
      ? { [framework]: [...SETUP_FRAMEWORKS[framework].env] }
      : Object.fromEntries(Object.entries(SETUP_FRAMEWORKS).map(([key, value]) => [key, [...value.env]])),
    verify: {
      command: commands.verify,
      what: 'Sends a test event with the keys from the env file and waits for TraceIQ to receive it. Exit code 0 means the project is connected.',
      fromTheApp: `To check the app itself sends data, start its dev server, run ${commands.verifyFromApp}, and load a page while it waits.`
    },
    dashboardUrl: dashboard.toString(),
    nextSteps: [
      'Show the user the command, then run it in the repo.',
      'Review the changed files with the user (git diff).',
      'Run the verify command and report the result.',
      'Remind the user to set the same env vars in their hosting provider for production.'
    ]
  };
}

export const accountTools: Tool[] = [
  {
    name: 'whoami',
    title: 'Who am I',
    description:
      'Show who the TraceIQ token belongs to, its scopes, the projects it can see, the default project, and which tools it cannot use (with the scopes they are missing). Call this first when a tool fails with a permission error, or to pick a project.',
    requiredScopes: [],
    annotations: { readOnlyHint: true },
    schema: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      const { tools } = await import('./tools.js');
      return whoami(tools);
    }
  },
  {
    name: 'setup_project',
    title: 'Set up TraceIQ in this repo',
    description:
      "Install TraceIQ in the user's local app. This server cannot touch their files, so it returns what you need to do it yourself: it picks the project, adds a write key, and gives you the exact `npx traceiq-cli setup --yes ...` command to run in the repo's root (it detects Next.js, Vite + React or Node, installs the SDK and writes the env vars without prompting), plus the env var names and a `traceiq-cli verify` command to confirm events arrive. Without projectId it uses the only project, asks you to choose when there are several, or returns a dashboard link to create one when there are none. Run the command visibly so the user sees and approves the install.",
    requiredScopes: ['projects:read'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project to send data to. Omit to use the only project, or to get the list to choose from.' },
        framework: {
          type: 'string',
          enum: Object.keys(SETUP_FRAMEWORKS),
          description: "The app's framework, if you know it, to list only its env vars. The CLI detects it either way."
        }
      },
      additionalProperties: false
    },
    handler: async (args) => setupProject(args)
  }
];
