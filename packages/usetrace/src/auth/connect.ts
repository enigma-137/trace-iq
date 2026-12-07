import readline from 'node:readline';
import { colors, logError, logInfo, logSuccess, logWarning, selectPrompt, symbols, textPrompt } from '../terminal/ui.js';
import { CliError, FetchLike } from '../manage/api-client.js';
import { DEFAULT_API_URL, loadConfig, saveConfig } from '../manage/config.js';
import { BrowserSetupResult, browserSetupLogin } from './browser-setup.js';

export interface ProjectCredentials {
  projectId: string;
  writeKey: string;
  projectName?: string;
  organizationId?: string;
  /** How the credentials were found, for the summary. */
  source: 'flags' | 'env-file' | 'browser' | 'pasted';
}

export interface ConnectOptions {
  apiUrl: string;
  flags: { projectId?: string; writeKey?: string };
  existing: { projectId?: string; writeKey?: string; foundInFile?: string };
  /** Print the sign-in link instead of opening a browser (SSH sessions, containers). */
  noBrowser?: boolean;
  openUrl: (url: string) => Promise<void>;
  fetchImpl?: FetchLike;
  env?: NodeJS.ProcessEnv;
  interactive?: boolean;
}

/**
 * Works out which project the wizard sets up. Keys given as flags win; keys already in an
 * env file are kept unless the person asks to switch; otherwise they sign in with the
 * browser (or paste keys by hand), and the wizard writes what it gets to their env file.
 * Returns null when there is no way to get keys (non-interactive and none given).
 */
export async function connectProject(options: ConnectOptions): Promise<ProjectCredentials | null> {
  const interactive = options.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const { flags, existing } = options;

  if (flags.projectId && flags.writeKey) {
    return { projectId: flags.projectId, writeKey: flags.writeKey, source: 'flags' };
  }

  if (existing.projectId && existing.writeKey && !flags.projectId) {
    if (!interactive) {
      return { projectId: existing.projectId, writeKey: existing.writeKey, source: 'env-file' };
    }
    const keep = await selectPrompt('Which TraceIQ project should this app send data to?', [
      {
        value: 'keep',
        label: `Keep the project in ${existing.foundInFile ?? 'your env file'}`,
        hint: existing.projectId
      },
      { value: 'browser', label: 'Sign in with your browser and pick a project' }
    ]);
    if (keep === 'keep') {
      return { projectId: existing.projectId, writeKey: existing.writeKey, source: 'env-file' };
    }
    return (await signInWithBrowser(options, existing.projectId)) ?? (await pasteKeys(flags));
  }

  if (!interactive) {
    logError('No TraceIQ project keys found.');
    logInfo('Pass --project-id and --write-key, or run the setup in a terminal to sign in with your browser.');
    return null;
  }

  const method = await selectPrompt('How do you want to connect this app to TraceIQ?', [
    { value: 'browser', label: 'Sign in with your browser', hint: 'recommended · picks a project and fills in your keys' },
    { value: 'paste', label: 'Paste a Project ID and write key' }
  ]);

  if (method === 'browser') {
    const result = await signInWithBrowser(options, flags.projectId ?? existing.projectId);
    if (result) return result;
    logInfo('You can paste your keys instead. Find them in the dashboard under Settings → Project.');
  }
  return pasteKeys(flags);
}

async function signInWithBrowser(options: ConnectOptions, projectHint?: string): Promise<ProjectCredentials | null> {
  const env = options.env ?? process.env;
  const config = await loadConfig(env);
  const apiUrl = options.apiUrl.replace(/\/+$/, '');
  let enter: readline.Interface | undefined;

  try {
    const result: BrowserSetupResult = await browserSetupLogin({
      apiUrl,
      projectHint,
      clientId: config.oauthClientApiUrl === apiUrl ? config.oauthClientId : undefined,
      fetchImpl: options.fetchImpl,
      onAuthorizeUrl: (url) => {
        console.log();
        if (options.noBrowser) {
          console.log(`  ${colors.bold('Open this link to sign in to TraceIQ:')}`);
          console.log(`  ${colors.cyan(colors.underline(url))}`);
          console.log();
          console.log(`  ${colors.dim('Waiting for you to finish in the browser…')}`);
          return;
        }
        console.log(`  ${colors.bold(`Press ${colors.cyan('Enter')} to open your browser and sign in to TraceIQ.`)}`);
        console.log(`  ${colors.dim('Or open this link yourself:')}`);
        console.log(`  ${colors.dim(colors.underline(url))}`);
        console.log();

        // Don't block on Enter: the browser may come back first if the link was opened by hand.
        enter = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
        enter.on('SIGINT', () => process.exit(130));
        enter.once('line', () => {
          enter?.close();
          enter = undefined;
          options.openUrl(url).then(
            () => console.log(`  ${colors.cyan(symbols.diamondOutline)} ${colors.dim('Waiting for you to finish in the browser…')}`),
            () => logWarning('Could not open a browser. Open the link above instead.')
          );
        });
      }
    });

    await saveConfig(
      {
        ...config,
        token: result.token,
        projectId: result.projectId,
        projectName: result.projectName,
        ...(apiUrl !== DEFAULT_API_URL ? { apiUrl } : {}),
        oauthClientId: result.clientId,
        oauthClientApiUrl: apiUrl
      },
      env
    ).catch(() => logWarning('Signed in, but could not save the CLI login to ~/.traceiq.'));

    console.log();
    logSuccess(
      `Signed in · ${colors.bold(result.projectName)}${result.organizationName ? colors.dim(` (${result.organizationName})`) : ''}`
    );
    logSuccess(`Created a write key for this app ${colors.dim(`(${result.writeKey.slice(0, 16)}…)`)}`);

    return {
      projectId: result.projectId,
      writeKey: result.writeKey,
      projectName: result.projectName,
      organizationId: result.organizationId,
      source: 'browser'
    };
  } catch (error) {
    console.log();
    if (error instanceof CliError) {
      logError(error.message);
      if (error.hint) logInfo(error.hint);
    } else {
      logError(`Browser sign-in failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return null;
  } finally {
    enter?.close();
  }
}

async function pasteKeys(flags: { projectId?: string; writeKey?: string }): Promise<ProjectCredentials | null> {
  console.log();
  const projectId = flags.projectId ?? (await requiredText('TraceIQ Project ID'));
  const writeKey = flags.writeKey ?? (await requiredText('TraceIQ write key'));
  if (!projectId || !writeKey) return null;
  return { projectId, writeKey, source: 'pasted' };
}

async function requiredText(label: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const value = (await textPrompt(label)).trim();
    if (value) return value;
    logWarning(`${label} is required.`);
  }
  return '';
}
