import { colors } from './ui.js';

/**
 * Trace, the TraceIQ robot, waving goodbye at the end of setup. Inline tags pick a
 * colour for a run of characters: <e> eyes and smile, <p> the glowing ear pods,
 * <l> the chart logo on the chest. Everything else is the white shell.
 */
const TRACE_ART = [
  "           .-''''''''-.",
  "         .'  .------.  '.",
  '  ( )   <p>[|</p>  |  <e>^  ^</e>  |  <p>|]</p>',
  '   \\ \\  <p>[|</p>  |  <e>\\__/</e>  |  <p>|]</p>',
  "    \\ \\   '. '------' .'",
  "     \\ \\ .--'-.____.-'--.",
  '      \\ \\|    .----.    |\\',
  '       \\_|    | <l>/\\/</l>|    | \\',
  "         |    '----'    |  \\_",
  "         '-.__________.-'  (_)",
  '            |__|    |__|',
  '           (____)  (____)'
];

const TAGS: Record<string, (s: string) => string> = {
  e: (s) => colors.cyan(colors.bold(s)),
  p: (s) => colors.blue(colors.bold(s)),
  l: (s) => colors.blue(s)
};

const TAG_PATTERN = /<([epl])>(.*?)<\/\1>/g;

/** The art with its tags removed, as plain text (what a non-colour terminal shows). */
export function plainTraceArt(): string[] {
  return TRACE_ART.map((line) => line.replace(TAG_PATTERN, '$2'));
}

function colourLine(line: string): string {
  let out = '';
  let last = 0;
  for (const match of line.matchAll(TAG_PATTERN)) {
    out += colors.white(line.slice(last, match.index));
    out += TAGS[match[1]](match[2]);
    last = match.index! + match[0].length;
  }
  return out + colors.white(line.slice(last));
}

/**
 * Lines of Trace with a speech bubble beside its head. `message` lines are kept short
 * by the caller; the bubble grows to fit the longest one.
 */
export function traceMascotLines(message: string[]): string[] {
  const plain = plainTraceArt();
  const artWidth = Math.max(...plain.map((line) => line.length));
  const textWidth = Math.max(...message.map((line) => line.length));

  const bubble = [
    ` .${'-'.repeat(textWidth + 2)}.`,
    ...message.map((line, index) => `${index === 0 ? '<' : '|'} ${line.padEnd(textWidth)} |`),
    ` '${'-'.repeat(textWidth + 2)}'`
  ];
  // Start the bubble beside the visor, so the pointer sits next to Trace's face.
  const offset = 1;

  return TRACE_ART.map((line, index) => {
    const bubbleLine = bubble[index - offset];
    if (bubbleLine === undefined) return `  ${colourLine(line)}`;
    const pad = ' '.repeat(artWidth - plain[index].length + 2);
    return `  ${colourLine(line)}${pad}${colors.bold(bubbleLine)}`;
  });
}

export function printTraceMascot(message: string[]): void {
  console.log();
  for (const line of traceMascotLines(message)) console.log(line);
  console.log();
}
