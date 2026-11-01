import { describe, expect, it } from 'vitest';
import { activityKind, activityText, formatTokens } from './format';

describe('activityKind', () => {
  it.each([
    [{ hook: 'PreToolUse', tool: 'Read' }, 'read'],
    [{ hook: 'PreToolUse', tool: 'Grep' }, 'read'],
    [{ hook: 'PreToolUse', tool: 'Edit' }, 'edit'],
    [{ hook: 'PreToolUse', tool: 'Bash' }, 'command'],
    [{ hook: 'PreToolUse', tool: 'WebFetch' }, 'web'],
    [{ hook: 'PreToolUse', tool: 'mcp__gitlab__get_merge_request' }, 'web'],
    [{ hook: 'PreToolUse', tool: 'mcp__atlassian__jira_get_issue' }, 'jira'],
    [{ hook: 'PreToolUse', tool: 'mcp__db__aggregate' }, 'db'],
    [{ hook: 'PreToolUse', tool: 'Agent' }, 'delegate'],
    [{ hook: 'PermissionRequest', tool: 'Bash' }, 'attention'],
    [{ hook: 'UserPromptSubmit' }, 'prompt'],
    [{ hook: 'SessionStart' }, 'lifecycle'],
  ] as const)('%o → %s', (e, kind) => {
    expect(activityKind(e)).toBe(kind);
  });
});

describe('activityText', () => {
  it('describes tools with their target', () => {
    expect(activityText({ hook: 'PreToolUse', tool: 'Edit', target: 'src/routes/cart.ts' })).toBe('Edit src/routes/cart.ts');
    expect(activityText({ hook: 'PreToolUse', tool: 'Bash', target: 'npm test' })).toBe('Run npm test');
    expect(activityText({ hook: 'PreToolUse', tool: 'mcp__atlassian__jira_get_issue', target: 'ABC-1' })).toBe('Jira get issue: ABC-1');
  });

  it('describes lifecycle and attention events', () => {
    expect(activityText({ hook: 'SubagentStart' })).toBe('Joined the barn');
    expect(activityText({ hook: 'PermissionRequest', tool: 'Bash', target: 'git push' })).toBe('Needs you: git push');
  });
});

describe('activityText in Vietnamese', () => {
  it('translates the verbs and lifecycle events', () => {
    expect(activityText({ hook: 'PreToolUse', tool: 'Edit', target: 'src/a.ts' }, 'vi')).toBe('Sửa src/a.ts');
    expect(activityText({ hook: 'PreToolUse', tool: 'Bash', target: 'npm test' }, 'vi')).toBe('Chạy npm test');
    expect(activityText({ hook: 'SubagentStart' }, 'vi')).toBe('Vào chuồng');
    expect(activityText({ hook: 'PermissionRequest', tool: 'Bash', target: 'git push' }, 'vi')).toBe('Cần bạn: git push');
  });
});

describe('formatTokens', () => {
  it('shortens big numbers', () => {
    expect([formatTokens(9_097_221), formatTokens(12_400_000), formatTokens(649_048), formatTokens(812)]).toEqual(['9.1M', '12M', '649K', '812']);
  });
});
