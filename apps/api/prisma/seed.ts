/* eslint-disable no-console */
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { authenticator } from 'otplib';
import { CHANNEL_TYPES, DEFAULT_EVERYONE_PERMISSIONS, MESSAGE_TYPES, Permissions, generateSnowflake } from '@nova/shared';
import { prisma } from '../src/db';

function sha256(v: string) {
  return crypto.createHash('sha256').update(v).digest('hex');
}

const PASSWORD = 'password123';

function snowflakeAt(date: Date) {
  // Generate a snowflake-shaped ID that sorts with the given timestamp.
  const NOVA_EPOCH = 1420070400000n;
  const ts = BigInt(date.getTime() - Number(NOVA_EPOCH));
  return ((ts << 22n) | BigInt(Math.floor(Math.random() * 4000))).toString();
}

async function wipe() {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const names = rows.map((r) => `"public"."${r.tablename}"`);
  if (names.length) await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names.join(', ')} RESTART IDENTITY CASCADE`);
}

async function main() {
  console.log('Seeding database...');
  await wipe();

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const now = Date.now();
  const day = 86_400_000;

  // ---------- Platform owner (PLATFORM_OWNER) ----------
  // Seeded on first boot. The password is random and printed once below; the first login forces a change.
  // 2FA is enabled by default. `npm run owner:reset` restores access if the credentials are lost.
  const ownerPassword = crypto.randomBytes(12).toString('base64url');
  const ownerMfaSecret = authenticator.generateSecret();
  const ownerBackupCodes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})/, '$1-$1'));
  const owner = await prisma.user.create({
    data: {
      id: generateSnowflake(),
      username: 'owner',
      discriminator: '0',
      email: 'owner@nova.local',
      passwordHash: await bcrypt.hash(ownerPassword, 10),
      globalName: 'Nova Owner',
      bio: 'Platform owner of Nova. Above every server owner, every role and every permission.',
      badges: ['staff', 'owner'],
      platformOwner: true,
      mustChangePassword: true,
      mfaEnabled: true,
      mfaSecret: ownerMfaSecret,
      mfaBackupCodes: ownerBackupCodes.map((c) => sha256(c)),
      verified: true,
    },
  });

  // ---------- Users ----------
  const alice = await prisma.user.create({
    data: {
      id: generateSnowflake(),
      username: 'alice',
      discriminator: '0',
      email: 'alice@example.com',
      passwordHash,
      globalName: 'Alice',
      bio: 'Server owner, coffee enthusiast and frontend tinkerer.',
      pronouns: 'she/her',
      badges: ['staff', 'early_supporter', 'active_developer'],
      nitro: true,
      accentColor: '#5865f2',
      locale: 'en-US',
    },
  });
  const bob = await prisma.user.create({
    data: {
      id: generateSnowflake(),
      username: 'bob',
      discriminator: '0',
      email: 'bob@example.com',
      passwordHash,
      globalName: 'Bob',
      bio: 'Moderator. I like mechanical keyboards and long code reviews.',
      badges: ['early_supporter', 'bug_hunter'],
      accentColor: '#23a55a',
      settings: { status: 'online' },
    },
  });
  const carol = await prisma.user.create({
    data: {
      id: generateSnowflake(),
      username: 'carol',
      discriminator: '0',
      email: 'carol@example.com',
      passwordHash,
      globalName: 'Carol',
      bio: 'Designer. Pixel pusher. Plant parent.',
      badges: ['hypesquad_brilliance'],
      accentColor: '#f0b232',
    },
  });
  const clyde = await prisma.user.create({
    data: {
      id: generateSnowflake(),
      username: 'Clyde',
      discriminator: '0',
      email: 'clyde@example.com',
      passwordHash: null,
      globalName: 'Clyde',
      bot: true,
      system: true,
      badges: ['staff'],
    },
  });
  const users = [alice, bob, carol, clyde];
  console.log(`Created users: ${users.map((u) => u.username).join(', ')} (password: ${PASSWORD})`);

  // ---------- Guild ----------
  const guildId = generateSnowflake();
  const guild = await prisma.guild.create({
    data: {
      id: guildId,
      name: 'Nova Community',
      ownerId: alice.id,
      description: 'The official community for our open-source Nova. Chat, hang out, share what you build!',
      preferredLocale: 'en-US',
      verificationLevel: 1,
      features: ['COMMUNITY', 'DISCOVERABLE', 'NEWS', 'WELCOME_SCREEN_ENABLED'],
      template: 'nova',
      welcomeScreen: {
        enabled: true,
        description: 'Welcome to the community! Pick a channel to get started.',
        channels: [],
      },
    },
  });

  const role = async (name: string, color: string | null, position: number, perms: bigint, opts: { hoist?: boolean; mentionable?: boolean; id?: string } = {}) => {
    return prisma.role.create({
      data: {
        id: opts.id ?? generateSnowflake(),
        guildId,
        name,
        color,
        position,
        hoist: opts.hoist ?? false,
        mentionable: opts.mentionable ?? false,
        permissions: perms,
      },
    });
  };

  await role('@everyone', null, 0, DEFAULT_EVERYONE_PERMISSIONS, { id: guildId });
  const founderRole = await role('Founder', '#f04747', 7, Permissions.ADMINISTRATOR, { hoist: true });
  const adminRole = await role('Admin', '#eb459e', 6, Permissions.ADMINISTRATOR, { hoist: true });
  const modRole = await role('Moderator', '#5865f2', 5, Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.MANAGE_MESSAGES | Permissions.KICK_MEMBERS | Permissions.MUTE_MEMBERS | Permissions.DEAFEN_MEMBERS | Permissions.MOVE_MEMBERS | Permissions.MANAGE_NICKNAMES | Permissions.MODERATE_MEMBERS, { hoist: true, mentionable: true });
  const devRole = await role('Developer', '#23a55a', 4, 0n, { hoist: true, mentionable: true });
  const designerRole = await role('Designer', '#f0b232', 3, 0n, { hoist: true, mentionable: true });
  const boosterRole = await role('Nitro Booster', '#ff73fa', 2, 0n, { hoist: true });
  const memberRole = await role('Member', '#949ba4', 1, 0n, { hoist: false });
  void adminRole;
  void boosterRole;

  // Members
  const join = async (userId: string, joinedDaysAgo: number, roleIds: string[], nick?: string) => {
    await prisma.guildMember.create({
      data: {
        id: generateSnowflake(),
        guildId,
        userId,
        joinedAt: new Date(now - joinedDaysAgo * day),
        nick: nick ?? null,
      },
    });
    if (roleIds.length) {
      await prisma.memberRole.createMany({
        data: roleIds.map((roleId) => ({ id: generateSnowflake(), guildId, userId, roleId })),
      });
    }
  };
  await join(alice.id, 60, [founderRole.id, memberRole.id]);
  await join(bob.id, 55, [modRole.id, devRole.id, memberRole.id]);
  await join(carol.id, 48, [designerRole.id, memberRole.id]);
  await join(clyde.id, 60, []);

  // ---------- Channels (20) ----------
  const category = async (name: string, position: number) => {
    const id = generateSnowflake();
    await prisma.channel.create({ data: { id, guildId, type: CHANNEL_TYPES.CATEGORY, name, position } });
    return id;
  };
  const textChannels: Record<string, { id: string; parentId: string }> = {};
  const makeText = async (parentId: string, name: string, position: number, topic: string | null, opts: { nsfw?: boolean; rateLimit?: number; type?: number; flags?: number } = {}) => {
    const id = generateSnowflake();
    await prisma.channel.create({
      data: {
        id,
        guildId,
        type: opts.type ?? CHANNEL_TYPES.TEXT,
        name,
        position,
        parentId,
        topic,
        nsfw: opts.nsfw ?? false,
        rateLimitPerUser: opts.rateLimit ?? 0,
        flags: opts.flags ?? 0,
      },
    });
    textChannels[name] = { id, parentId };
    return id;
  };

  const infoCat = await category('Information', 0);
  const welcomeId = await makeText(infoCat, 'welcome', 0, 'Welcome to the Nova Community! Read the rules and say hi.', { flags: 1 });
  const rulesId = await makeText(infoCat, 'rules', 1, 'Server rules — read before posting.', { type: CHANNEL_TYPES.RULES, flags: 1 });
  const announcementsId = await makeText(infoCat, 'announcements', 2, 'News and updates from the team.', { type: CHANNEL_TYPES.ANNOUNCEMENT });
  const guidelinesId = await makeText(infoCat, 'guidelines', 3, 'Community guidelines and helpful links.', { flags: 1 });
  const eventsId = await makeText(infoCat, 'events', 4, 'Upcoming events and community calls.');

  const chatCat = await category('Text Channels', 1);
  const generalId = await makeText(chatCat, 'general', 0, 'General chat — talk about anything and everything.');
  const introductionsId = await makeText(chatCat, 'introductions', 1, 'Say hello and tell us a bit about yourself!');
  const offtopicId = await makeText(chatCat, 'off-topic', 2, 'Random conversations that do not fit anywhere else.');
  const memesId = await makeText(chatCat, 'memes', 3, 'Fresh memes, served daily.', { rateLimit: 5 });
  const gamingId = await makeText(chatCat, 'gaming', 4, 'Find people to play with and share your clips.');
  const musicId = await makeText(chatCat, 'music', 5, 'Share what you are listening to.');

  const codeCat = await category('Building', 2);
  const devTalkId = await makeText(codeCat, 'dev-talk', 0, 'Talk about code, frameworks, tooling and architecture.');
  const designId = await makeText(codeCat, 'design', 1, 'UI/UX critique, design systems and pixel-perfect screenshots.');
  const showcaseId = await makeText(codeCat, 'showcase', 2, 'Show off what you built with Nova!');
  const supportId = await makeText(codeCat, 'support', 3, 'Need help? Ask here and the community will help you out.');
  const feedbackId = await makeText(codeCat, 'feedback', 4, 'Ideas and bug reports for the team.');
  const suggestionsId = await makeText(codeCat, 'suggestions', 5, 'Vote on features you want to see next.');

  const voiceCat = await category('Voice Channels', 3);
  const generalVcId = generateSnowflake();
  const gamingVcId = generateSnowflake();
  const musicVcId = generateSnowflake();
  const stageId = generateSnowflake();
  const afkId = generateSnowflake();
  await prisma.channel.createMany({
    data: [
      { id: generalVcId, guildId, type: CHANNEL_TYPES.VOICE, name: 'General', position: 0, parentId: voiceCat, bitrate: 64000, userLimit: 0 },
      { id: gamingVcId, guildId, type: CHANNEL_TYPES.VOICE, name: 'Gaming', position: 1, parentId: voiceCat, bitrate: 96000, userLimit: 8 },
      { id: musicVcId, guildId, type: CHANNEL_TYPES.VOICE, name: 'Music Lounge', position: 2, parentId: voiceCat, bitrate: 128000, userLimit: 12 },
      { id: stageId, guildId, type: CHANNEL_TYPES.STAGE, name: 'Community Stage', position: 3, parentId: voiceCat, bitrate: 64000, userLimit: 50, flags: 0 },
      { id: afkId, guildId, type: CHANNEL_TYPES.VOICE, name: 'AFK', position: 4, parentId: voiceCat, bitrate: 64000, userLimit: 0 },
    ],
  });
  void welcomeId;
  void rulesId;
  void announcementsId;
  void guidelinesId;
  void eventsId;
  void introductionsId;
  void offtopicId;
  void memesId;
  void gamingId;
  void musicId;
  void designId;
  void showcaseId;
  void supportId;
  void feedbackId;
  void suggestionsId;
  void gamingVcId;
  void musicVcId;
  void stageId;
  void afkId;

  await prisma.guild.update({
    where: { id: guildId },
    data: { systemChannelId: welcomeId, rulesChannelId: rulesId, afkChannelId: afkId, afkTimeout: 300 },
  });

  // Guild emojis (no bitmap files; names are usable via :name:)
  const emojiNames = ['blobcat', 'partyparrot', 'thisisfine', 'shipit', 'pepehands', 'catjam'];
  await prisma.emoji.createMany({
    data: emojiNames.map((name) => ({ id: generateSnowflake(), guildId, name, animated: name === 'partyparrot' || name === 'catjam', url: null, creatorId: alice.id })),
  });

  // ---------- Messages ----------
  type Author = typeof alice;
  const mkMsg = async (channelId: string, author: Author, content: string, minsAgo: number, opts: { replyTo?: string; pinned?: boolean; reactions?: { emoji: string; users: string[] }[]; embeds?: any[]; type?: number; tts?: boolean } = {}) => {
    const createdAt = new Date(now - minsAgo * 60_000);
    const msg = await prisma.message.create({
      data: {
        id: snowflakeAt(createdAt),
        channelId,
        guildId,
        authorId: author.id,
        content,
        createdAt,
        type: opts.type ?? 0,
        tts: opts.tts ?? false,
        pinned: opts.pinned ?? false,
        embeds: opts.embeds ?? [],
        referencedMessageId: opts.replyTo ?? null,
        mentions: [...content.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]),
        mentionEveryone: /(^|\s)@(everyone|here)\b/.test(content),
      },
    });
    for (const r of opts.reactions ?? []) {
      for (const uid of r.users) {
        await prisma.reaction.create({ data: { id: generateSnowflake(), messageId: msg.id, userId: uid, emojiName: r.emoji, emojiId: null } });
      }
    }
    return msg;
  };

  // #general — rich conversation
  const g1 = await mkMsg(generalId, alice, '# Welcome to the **Nova Community** :wave:\nThis server is the demo playground for our open-source Nova.', 60 * 24 * 6, {
    pinned: true,
    reactions: [{ emoji: '👋', users: [bob.id, carol.id] }, { emoji: '🔥', users: [bob.id, carol.id, alice.id] }],
    embeds: [{ type: 'rich', title: 'Nova Community', description: 'A pixel-accurate Nova experience built with React, TypeScript, Node.js and Socket.IO.', color: '#5865f2', fields: [{ name: 'Channels', value: '20', inline: true }, { name: 'Members', value: '4', inline: true }] }],
  });
  const g2 = await mkMsg(generalId, alice, 'Before you post, please read <#RULES> and pick up some roles in <#WELCOME>.', 60 * 24 * 6 - 5, { reactions: [{ emoji: '✅', users: [bob.id, carol.id] }] });
  void g2;
  const g3 = await mkMsg(generalId, bob, 'Hey everyone! 👋 Just joined. This place already looks a lot like the real thing.', 60 * 24 * 5, { replyTo: g1.id, reactions: [{ emoji: '😄', users: [alice.id, carol.id] }] });
  const g4 = await mkMsg(generalId, carol, 'Welcome <@' + bob.id + '>! The pixel-perfect sidebar is my favourite part so far. 🎨', 60 * 24 * 5 - 8, { replyTo: g3.id });
  await mkMsg(generalId, bob, 'Agreed. I checked the colors against the real client: `#313338`, `#2b2d31`, `#1e1f22`, `#232428` and `#5865f2` — they match.', 60 * 24 * 5 - 20, { reactions: [{ emoji: '💯', users: [alice.id, carol.id] }] });
  await mkMsg(generalId, alice, 'What are you all working on today?', 60 * 24 * 4);
  await mkMsg(generalId, carol, 'Redesigning the member list. Thinking about role colors and activity cards.', 60 * 24 * 4 - 12);
  const g8 = await mkMsg(generalId, bob, 'I am testing voice chat with the WebRTC mesh. Latency is low with 2–3 people.\n\n> Peer-to-peer audio works without any paid service.', 60 * 24 * 4 - 25, {
    reactions: [{ emoji: '🎧', users: [alice.id, carol.id] }],
  });
  await mkMsg(generalId, alice, 'Nice! We also ship a LiveKit token endpoint so you can switch to an SFU when the room gets big.', 60 * 24 * 4 - 40);
  await mkMsg(generalId, carol, '```css\n/* tiny snippet from the send button */\n.send-button { background: #5865f2; color: white; border-radius: 8px; }\n```', 60 * 24 * 3, { reactions: [{ emoji: '🎨', users: [bob.id] }] });
  await mkMsg(generalId, bob, 'Does anyone else use Vim keybindings in the composer? `Ctrl+B` for bold is muscle memory at this point.', 60 * 24 * 3 - 15);
  await mkMsg(generalId, alice, 'Hot take: spoilers should be used responsibly ||like this secret message||. 🤫', 60 * 24 * 3 - 30, { reactions: [{ emoji: '😏', users: [carol.id] }] });
  await mkMsg(generalId, carol, 'Reminder that the community call is **Friday at 18:00 UTC**. Bring your questions!', 60 * 24 * 2, { reactions: [{ emoji: '📅', users: [alice.id, bob.id] }] });
  await mkMsg(generalId, bob, 'I will be there. I can demo the slash commands: `/shrug`, `/spoiler`, `/tts`, `/me` and `/gif`.', 60 * 24 * 2 - 10);
  await mkMsg(generalId, alice, `Check out the docs at https://example.com/docs — the API design is very close.`, 60 * 24 * 2 - 25);
  await mkMsg(generalId, bob, 'Fun fact: message IDs are snowflakes, so they sort by creation time. `(timestamp << 22) | worker | process | increment`.', 60 * 24 * 1, { reactions: [{ emoji: '🧠', users: [alice.id, carol.id] }] });
  await mkMsg(generalId, carol, 'Can we pin the design tokens somewhere? <3', 60 * 24 * 1 - 20);
  await mkMsg(generalId, alice, 'Done — it is pinned in <#DESIGN>.', 60 * 24 * 1 - 22);
  await mkMsg(generalId, bob, 'Testing the markdown parser:\n- **bold**, *italic*, __underline__, ~~strikethrough~~\n- `inline code` and ||spoilers||\n- [masked links](https://example.com)\n- <t:${Math.floor(now / 1000)}:F>', 60 * 5, { reactions: [{ emoji: '🤓', users: [alice.id] }] });
  await mkMsg(generalId, alice, `:blobcat: custom guild emojis are supported too.`, 60 * 4, { reactions: [{ emoji: 'blobcat', users: [bob.id, carol.id] }] });
  await mkMsg(generalId, carol, 'Ok this is starting to feel exactly like Nova. 😍', 60 * 2);
  const lastGeneral = await mkMsg(generalId, bob, 'Welcome to anyone new joining today! Say hi in <#INTRODUCTIONS> 👋', 12, { reactions: [{ emoji: '👋', users: [alice.id] }, { emoji: '🎉', users: [carol.id] }] });
  void g4; void g8; void lastGeneral;

  // #welcome & #rules & #announcements
  await mkMsg(welcomeId, clyde, 'Welcome to the **Nova Community**!', 60 * 24 * 6, { type: MESSAGE_TYPES.CHANNEL_FOLLOW_ADD });
  await mkMsg(welcomeId, alice, 'Be kind, be curious, and have fun. Start in <#GENERAL> and introduce yourself in <#INTRODUCTIONS>!', 60 * 24 * 6, { pinned: true, reactions: [{ emoji: '💜', users: [bob.id, carol.id] }] });
  await mkMsg(welcomeId, bob, 'Pick up roles by reacting to the messages in <#GUIDELINES>.', 60 * 24 * 5);

  await mkMsg(rulesId, alice, '**1. Be respectful.** No harassment, hate speech or personal attacks.\n**2. Keep it on topic.** Use the right channel for your message.\n**3. No spam or self-promotion** without asking a moderator first.\n**4. No NSFW content** outside age-restricted channels.\n**5. Follow the Nova Terms of Service and Community Guidelines.**', 60 * 24 * 6, { pinned: true, reactions: [{ emoji: '✅', users: [bob.id, carol.id] }] });
  await mkMsg(rulesId, alice, 'Breaking the rules can lead to a warning, timeout, kick or ban at a moderator\'s discretion.', 60 * 24 * 6 - 1);

  await mkMsg(guidelinesId, alice, 'React below to get pinged for community events.', 60 * 24 * 6, { reactions: [{ emoji: '📢', users: [bob.id, carol.id] }, { emoji: '🧑‍💻', users: [bob.id] }, { emoji: '🎨', users: [carol.id] }] });

  await mkMsg(announcementsId, alice, '🎉 **v1.0 is live!**\n\nHighlights:\n- Full Nova-style desktop and mobile layout\n- Real-time messages, reactions, typing indicators and presence\n- Voice channels with WebRTC mesh audio and optional LiveKit SFU\n- Threads, forums, polls, automod, audit log and more', 60 * 24 * 2, { type: MESSAGE_TYPES.CHANNEL_FOLLOW_ADD, pinned: true, reactions: [{ emoji: '🎉', users: [bob.id, carol.id] }, { emoji: '🚀', users: [bob.id, carol.id, alice.id] }], embeds: [{ type: 'rich', title: 'Release notes — v1.0', description: 'The first stable release of the Nova.', url: 'https://example.com', color: '#23a55a', fields: [{ name: 'Desktop', value: 'React + Vite', inline: true }, { name: 'Mobile', value: 'Capacitor (iOS + Android)', inline: true }, { name: 'Realtime', value: 'Socket.IO + Redis', inline: true }] }] });
  await mkMsg(announcementsId, bob, 'The voice test event moved to <#MUSIC LOUNGE>. See you there!', 60 * 20);

  await mkMsg(eventsId, carol, '**Community Game Night** — Saturday 20:00 UTC in <#GAMING>. 🎮', 60 * 30, { reactions: [{ emoji: '🎮', users: [alice.id, bob.id] }] });

  // #introductions
  await mkMsg(introductionsId, bob, 'Hey! I am Bob, a backend dev from Berlin. I love Go, TypeScript and mechanical keyboards. Ask me about SQL.', 60 * 24 * 5, { reactions: [{ emoji: '👋', users: [alice.id, carol.id] }] });
  await mkMsg(introductionsId, carol, 'Hi! Carol here — product designer, coffee addict and plant mom. I am happy to review your UI!', 60 * 24 * 4, { reactions: [{ emoji: '🌱', users: [alice.id, bob.id] }] });

  // #off-topic
  await mkMsg(offtopicId, carol, 'Unpopular opinion: tabs are better than spaces. Fight me. 😤', 60 * 24 * 3, { reactions: [{ emoji: '😤', users: [bob.id] }, { emoji: '😂', users: [alice.id] }] });
  await mkMsg(offtopicId, bob, 'Absolutely not. Spaces win every time.', 60 * 24 * 3 - 5, { reactions: [{ emoji: '💯', users: [alice.id] }] });

  // #memes
  await mkMsg(memesId, bob, 'Me: "I will just fix one small bug before bed."\nAlso me at 4am: `git diff --stat` → 42 files changed', 60 * 24 * 2, { reactions: [{ emoji: '😂', users: [alice.id, carol.id] }, { emoji: 'thisisfine', users: [alice.id] }] });
  await mkMsg(memesId, alice, 'When the CSS is pixel perfect on the first try :catjam:', 60 * 24, { reactions: [{ emoji: 'catjam', users: [bob.id, carol.id] }] });

  // #gaming
  await mkMsg(gamingId, bob, 'Anyone up for a few rounds tonight? I will be in <#GAMING> voice around 21:00.', 60 * 24, { reactions: [{ emoji: '🎮', users: [alice.id] }] });

  // #music
  await mkMsg(musicId, carol, 'Listening to the Tron: Legacy soundtrack while designing. Perfect focus music. 🎵', 60 * 24, { reactions: [{ emoji: '🎧', users: [bob.id] }] });

  // #dev-talk
  await mkMsg(devTalkId, bob, 'If you are contributing: `npm run dev` starts the API and web client together. Postgres and Redis can be started with `docker compose up -d`.', 60 * 24 * 4, { pinned: true, reactions: [{ emoji: '🛠️', users: [alice.id, carol.id] }] });
  await mkMsg(devTalkId, bob, 'The API is Express + Socket.IO with Prisma on PostgreSQL. Auth uses httpOnly JWT cookies with rotating refresh tokens.', 60 * 24 * 4 - 10);
  await mkMsg(devTalkId, alice, 'Frontend stack: React 18, TypeScript, Tailwind, Zustand, react-virtuoso.', 60 * 24 * 4 - 20);
  await mkMsg(devTalkId, bob, '```ts\n// example: computing permissions\nconst perms = computeOverwrittenPermissions(base, overwrites, userId, roleIds, everyoneRoleId);\nif (!hasPermission(perms, Permissions.SEND_MESSAGES)) throw new Error("Missing Permissions");\n```', 60 * 24 * 3, { reactions: [{ emoji: '🔥', users: [alice.id] }] });
  await mkMsg(devTalkId, alice, 'PRs are welcome. Please run `npm run typecheck` before you open one.', 60 * 24 * 2, { reactions: [{ emoji: '✅', users: [bob.id, carol.id] }] });
  await mkMsg(devTalkId, bob, 'Does the search use full-text search? Try `from:alice has:image` in the search bar!', 60 * 10);
  await mkMsg(devTalkId, alice, 'Search supports `from:`, `in:`, `has:`, `before:`, `after:`, `mentions:` and `pinned:` filters.', 60 * 8, { reactions: [{ emoji: '🔍', users: [bob.id] }] });

  // #design
  await mkMsg(designId, carol, 'Design tokens: blurple `#5865f2`, hover `#4752c4`, danger `#f23f43`, green `#23a55a`, yellow `#f0b232`.', 60 * 24 * 3, { pinned: true, reactions: [{ emoji: '📌', users: [alice.id, bob.id] }] });
  await mkMsg(designId, carol, 'Spacing: 72px server rail, 240px channel sidebar, 240px member list on desktop.', 60 * 24 * 3 - 10);
  await mkMsg(designId, alice, 'Love it. The member list collapses below 1100px, and mobile uses the bottom tab bar.', 60 * 24 * 3 - 30);

  // #showcase
  await mkMsg(showcaseId, alice, 'Post your best screenshots of Nova here! 📸', 60 * 24 * 2, { reactions: [{ emoji: '📸', users: [bob.id, carol.id] }] });

  // #support
  await mkMsg(supportId, carol, 'Having trouble joining voice? Make sure microphone permissions are granted in your browser.', 60 * 24 * 2, { pinned: true, reactions: [{ emoji: '🎤', users: [alice.id] }] });
  await mkMsg(supportId, bob, 'Also check that the API is reachable at `/api/health` — it should return `{ "ok": true }`.', 60 * 24 * 2 - 15);

  // #feedback
  await mkMsg(feedbackId, bob, 'Found a bug? Let us know what you did, what you expected and what happened instead.', 60 * 24 * 2);
  await mkMsg(feedbackId, carol, 'Small thing: the typing indicator is adorable. Keep it. 💜', 60 * 24, { reactions: [{ emoji: '💜', users: [alice.id] }] });

  // #suggestions
  await mkMsg(suggestionsId, bob, 'Suggestion: add a `/poll` command so the community can vote on features. (Polls already work from the composer!)', 60 * 24, { reactions: [{ emoji: '👍', users: [alice.id, carol.id] }] });
  await mkMsg(suggestionsId, carol, 'Seconded! A screenshot tool for `/screenshot` would be neat too.', 60 * 20, { reactions: [{ emoji: '👍', users: [alice.id] }] });

  // Update lastMessageId for channels with messages
  const channelsWithMessages = [generalId, welcomeId, rulesId, announcementsId, guidelinesId, eventsId, introductionsId, offtopicId, memesId, gamingId, musicId, devTalkId, designId, showcaseId, supportId, feedbackId, suggestionsId];
  for (const cid of channelsWithMessages) {
    const last = await prisma.message.findFirst({ where: { channelId: cid }, orderBy: { createdAt: 'desc' } });
    if (last) await prisma.channel.update({ where: { id: cid }, data: { lastMessageId: last.id } });
  }

  // ---------- Invite ----------
  await prisma.invite.create({
    data: { id: generateSnowflake(), code: 'nova', guildId, channelId: generalId, inviterId: alice.id, uses: 3, maxUses: 0, maxAge: 0, expiresAt: null },
  });

  // ---------- Relationships ----------
  await prisma.relationship.createMany({
    data: [
      { id: generateSnowflake(), fromId: alice.id, toId: bob.id, type: 1 },
      { id: generateSnowflake(), fromId: alice.id, toId: carol.id, type: 1 },
      { id: generateSnowflake(), fromId: bob.id, toId: alice.id, type: 1 },
      { id: generateSnowflake(), fromId: carol.id, toId: alice.id, type: 1 },
    ],
  });

  // ---------- DM between Alice and Bob ----------
  const dmId = generateSnowflake();
  await prisma.channel.create({
    data: {
      id: dmId,
      type: CHANNEL_TYPES.DM,
      ownerId: alice.id,
      recipients: { create: [{ id: generateSnowflake(), userId: bob.id }] },
    },
  });
  const dm1 = await prisma.message.create({ data: { id: snowflakeAt(new Date(now - 60 * 45 * 60_000)), channelId: dmId, authorId: bob.id, content: 'Hey Alice, do you have a minute to look at the release checklist?', createdAt: new Date(now - 60 * 45 * 60_000) } });
  await prisma.message.create({ data: { id: snowflakeAt(new Date(now - 60 * 44 * 60_000)), channelId: dmId, authorId: alice.id, content: 'Sure! Just sent you the notes. 🚀', createdAt: new Date(now - 60 * 44 * 60_000), referencedMessageId: dm1.id } });
  await prisma.channel.update({ where: { id: dmId }, data: { lastMessageId: dm1.id } });

  // ---------- Audit log entries ----------
  await prisma.auditLog.createMany({
    data: [
      { id: generateSnowflake(), guildId, actionType: 1, actorId: alice.id, changes: [{ key: 'name', newValue: guild.name }] },
      { id: generateSnowflake(), guildId, actionType: 10, actorId: alice.id, targetId: generalId, changes: [{ key: 'name', newValue: 'general' }] },
      { id: generateSnowflake(), guildId, actionType: 30, actorId: alice.id, targetId: modRole.id, changes: [{ key: 'name', newValue: 'Moderator' }] },
    ],
  });

  // ---------- Automod example rule ----------
  await prisma.automodRule.create({
    data: {
      id: generateSnowflake(),
      guildId,
      name: 'Block slurs',
      eventType: 1,
      triggerType: 4,
      triggerMetadata: { presets: [1, 2] },
      actions: [{ type: 1 }, { type: 2 }],
      enabled: true,
      exemptRoles: [modRole.id, founderRole.id],
      exemptChannels: [rulesId],
      creatorId: alice.id,
    },
  });

  console.log('Seed complete.');
  console.log(`Guild: ${guild.name} (${guild.id})`);
  console.log('Accounts (password: password123):');
  for (const u of [alice, bob, carol]) console.log(`  - ${u.email} (${u.username})`);
  console.log('Invite: http://localhost:3000/invite/nova');
  console.log('');
  console.log('========== NOVA OWNER (printed once — store it safely) ==========');
  console.log(`  Login:        ${owner.email} (or ${owner.username})`);
  console.log(`  Password:     ${ownerPassword}  (must be changed on first login)`);
  console.log(`  2FA secret:   ${ownerMfaSecret}`);
  console.log(`  2FA otpauth:  ${authenticator.keyuri(owner.email, 'Nova', ownerMfaSecret)}`);
  console.log('  Backup codes:');
  for (const c of ownerBackupCodes) console.log(`    ${c}`);
  console.log('  Lost access? Run: npm run owner:reset');
  console.log('=================================================================');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
