import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('landing with/without demo', () => {
  it('comes straight after the hero', () => {
    expect(read('../src/app/page.tsx')).toMatch(/<LandingHero \/>\s*<LandingBeforeAfter \/>/);
  });

  it('does not switch by itself, or animate, for people who ask for reduced motion', () => {
    const demo = read('../src/components/landing/LandingBeforeAfter.tsx');
    expect(demo).toContain('matchMedia("(prefers-reduced-motion: reduce)").matches) return');
    const css = read('../src/components/landing/landing-before-after.module.css');
    expect(css.match(/animation:/g)).toHaveLength(1);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*{[^@]*animation: arrive/);
  });
});

describe('landing install command', () => {
  it('names a binary the CLI package really ships', () => {
    const command = read('../src/components/landing/LandingInstallCommand.tsx').match(/COMMAND = "npx ([^"]+)"/)?.[1];
    const cli = JSON.parse(read('../../../packages/usetrace/package.json'));
    expect(command).toBe(cli.name);
    expect(cli.bin).toHaveProperty(cli.name);
  });
});
