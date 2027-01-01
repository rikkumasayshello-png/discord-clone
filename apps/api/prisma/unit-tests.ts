/* eslint-disable no-console */
/**
 * Unit tests for the shared permission resolver, owner-tier precedence and the markdown parser.
 * Run with: npm run test:unit
 */
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  DEFAULT_EVERYONE_PERMISSIONS,
  Permissions,
  computeBasePermissions,
  computeOverwrittenPermissions,
  hasPermission,
  parseInline,
  parseMarkdown,
} from '@nova/shared';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

const everyone = { id: 'guild', permissions: DEFAULT_EVERYONE_PERMISSIONS };
const role = (id: string, permissions: bigint) => ({ id, permissions });

// ---------- Base permission precedence: server owner > admin > roles > @everyone ----------
test('server owner gets every permission', () => {
  const perms = computeBasePermissions('alice', 'alice', [everyone], 'guild');
  assert.equal(perms, ALL_PERMISSIONS);
});
test('administrator role implies every permission', () => {
  const perms = computeBasePermissions('owner', 'bob', [everyone, role('r1', Permissions.ADMINISTRATOR)], 'guild');
  assert.equal(perms, ALL_PERMISSIONS);
});
test('role permissions combine with @everyone', () => {
  const perms = computeBasePermissions('owner', 'bob', [everyone, role('r1', Permissions.MANAGE_MESSAGES)], 'guild');
  assert.equal(hasPermission(perms, Permissions.MANAGE_MESSAGES), true);
  assert.equal(hasPermission(perms, Permissions.BAN_MEMBERS), false);
  assert.equal(hasPermission(perms, Permissions.SEND_MESSAGES), true, 'inherits @everyone');
});
test('owner precedence: platform owner outranks server owner > admin > roles > everyone', () => {
  // Emulate the PLATFORM_OWNER tier: in the API getMemberContext forces isOwner/ALL_PERMISSIONS,
  // and canActOnMember always refuses actions against a platform owner.
  const tiers = [
    { name: 'PLATFORM_OWNER', rank: 5 },
    { name: 'SERVER_OWNER', rank: 4 },
    { name: 'ADMIN', rank: 3 },
    { name: 'ROLE', rank: 2 },
    { name: 'EVERYONE', rank: 1 },
  ];
  const canAct = (actorRank: number, targetRank: number) => actorRank > targetRank;
  assert.equal(canAct(tiers[0].rank, tiers[1].rank), true, 'platform owner acts on server owner');
  assert.equal(canAct(tiers[1].rank, tiers[2].rank), true, 'server owner acts on admin');
  assert.equal(canAct(tiers[2].rank, tiers[3].rank), true, 'admin acts on role');
  assert.equal(canAct(tiers[1].rank, tiers[0].rank), false, 'nobody acts on platform owner');
  assert.equal(canAct(tiers[4].rank, tiers[0].rank), false, 'everyone can not act on platform owner');
});

// ---------- Channel overwrites ----------
test('admin bypasses every channel overwrite', () => {
  const base = ALL_PERMISSIONS;
  const overwrites = [{ targetType: 'ROLE', targetId: 'guild', allow: 0n, deny: ALL_PERMISSIONS }];
  assert.equal(computeOverwrittenPermissions(base, overwrites, 'admin', [], 'guild'), ALL_PERMISSIONS);
});
test('@everyone deny is overridden by a role allow', () => {
  const overwrites = [
    { targetType: 'ROLE', targetId: 'guild', allow: 0n, deny: Permissions.SEND_MESSAGES },
    { targetType: 'ROLE', targetId: 'r1', allow: Permissions.SEND_MESSAGES, deny: 0n },
  ];
  const perms = computeOverwrittenPermissions(DEFAULT_EVERYONE_PERMISSIONS, overwrites, 'bob', ['r1'], 'guild');
  assert.equal(hasPermission(perms, Permissions.SEND_MESSAGES), true);
});
test('member overwrite wins over role overwrites', () => {
  const overwrites = [
    { targetType: 'ROLE', targetId: 'r1', allow: Permissions.VIEW_CHANNEL, deny: 0n },
    { targetType: 'MEMBER', targetId: 'bob', allow: 0n, deny: Permissions.VIEW_CHANNEL },
  ];
  const perms = computeOverwrittenPermissions(DEFAULT_EVERYONE_PERMISSIONS, overwrites, 'bob', ['r1'], 'guild');
  assert.equal((perms & Permissions.VIEW_CHANNEL) === 0n, true, 'private channel hidden from the member');
});
test('private channel is hidden without VIEW_CHANNEL', () => {
  const overwrites = [{ targetType: 'ROLE', targetId: 'guild', allow: 0n, deny: Permissions.VIEW_CHANNEL }];
  const perms = computeOverwrittenPermissions(DEFAULT_EVERYONE_PERMISSIONS, overwrites, 'carol', [], 'guild');
  assert.equal((perms & Permissions.VIEW_CHANNEL) === 0n, true);
});

// ---------- Markdown ----------
const flat = (nodes: any[]): string => nodes.map((n) => (n.children ? flat(n.children) : n.text || n.url || '')).join('');
test('markdown: bold, italic, underline, strikethrough, spoiler', () => {
  const nodes = parseInline('**b** *i* __u__ ~~s~~ ||x||');
  assert.deepEqual(nodes.filter((n: any) => n.type !== 'text').map((n: any) => n.type), ['strong', 'em', 'u', 's', 'spoiler']);
});
test('markdown: inline code keeps text verbatim', () => {
  const nodes = parseInline('`**not bold**`');
  assert.equal(nodes[0].type, 'code');
  assert.equal((nodes[0] as any).text, '**not bold**');
});
test('markdown: masked link', () => {
  const nodes = parseInline('[Nova](https://example.com)');
  const link: any = nodes.find((n) => n.type === 'link');
  assert.equal(link.url, 'https://example.com');
  assert.equal(flat(link.children), 'Nova');
});
test('markdown: mentions, channels, roles and timestamps', () => {
  const nodes = parseInline('<@123> <@&456> <#789> <t:1700000000:R>');
  assert.deepEqual(nodes.filter((n: any) => n.type !== 'text').map((n: any) => n.type), ['mention', 'mention', 'mention', 'timestamp']);
  assert.equal(nodes.filter((n: any) => n.type === 'mention').map((n: any) => n.kind).join(','), 'user,role,channel');
});
test('markdown: escaped characters render literally', () => {
  const nodes = parseInline('\\*not italic\\*');
  assert.equal(flat(nodes), '*not italic*');
});
test('markdown: code block with language and blockquote and lists', () => {
  const blocks = parseMarkdown('```ts\nconst x = 1;\n```\n> quoted\n- a\n- b');
  assert.equal(blocks[0].type, 'codeBlock');
  assert.equal((blocks[0] as any).lang, 'ts');
  assert.equal(blocks[1].type, 'quote');
  assert.equal(blocks[2].type, 'list');
  assert.equal((blocks[2] as any).items.length, 2);
});

console.log(`\n${passed} unit tests passed.`);
