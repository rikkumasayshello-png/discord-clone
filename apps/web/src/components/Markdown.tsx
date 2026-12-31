import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import hljs from 'highlight.js';
import {
  parseMarkdown,
  shortcodeToEmoji,
  formatTimestamp,
  type BlockNode,
  type InlineNode,
  type ParseOptions,
  type Channel,
  type Guild,
} from '@discord-clone/shared';
import { useStore } from '../store/useStore';

export interface MarkdownCtx {
  currentUserId?: string | null;
  guild?: Guild | null;
  channels?: Channel[];
  userNames?: Record<string, { name: string; color?: string | null }>;
  onChannelClick?: (id: string) => void;
  onUserClick?: (id: string, e: React.MouseEvent) => void;
}

function Spoiler({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={clsx('dc-spoiler', open && 'dc-spoiler-open')}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
    >
      {children}
    </span>
  );
}

function EmojiImg({ name, id, animated, url }: { name: string; id: string | null; animated?: boolean; url?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return <img src={url} alt={`:${name}:`} title={`:${name}:`} draggable={false} onError={() => setFailed(true)} className="inline-block h-[22px] w-[22px] align-[-5px]" />;
  }
  const uni = !id ? shortcodeToEmoji(name) : null;
  if (uni) return <span title={`:${name}:`}>{uni}</span>;
  return <span className="text-dc-textMuted">:{name}:</span>;
}

function Inline({ nodes, ctx }: { nodes: InlineNode[]; ctx: MarkdownCtx }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case 'text':
            return <React.Fragment key={i}>{n.text}</React.Fragment>;
          case 'br':
            return <br key={i} />;
          case 'strong':
            return (
              <strong key={i} className="font-bold">
                <Inline nodes={n.children} ctx={ctx} />
              </strong>
            );
          case 'em':
            return (
              <em key={i} className="italic">
                <Inline nodes={n.children} ctx={ctx} />
              </em>
            );
          case 'u':
            return (
              <u key={i}>
                <Inline nodes={n.children} ctx={ctx} />
              </u>
            );
          case 's':
            return (
              <s key={i}>
                <Inline nodes={n.children} ctx={ctx} />
              </s>
            );
          case 'spoiler':
            return (
              <Spoiler key={i}>
                <Inline nodes={n.children} ctx={ctx} />
              </Spoiler>
            );
          case 'code':
            return (
              <code key={i} className="dc-code-inline">
                {n.text}
              </code>
            );
          case 'link':
            return (
              <a key={i} href={n.url} target="_blank" rel="noreferrer noopener" className="text-dc-textLink hover:underline" onClick={(e) => e.stopPropagation()}>
                <Inline nodes={n.children} ctx={ctx} />
              </a>
            );
          case 'autoLink':
            return (
              <a key={i} href={n.url} target="_blank" rel="noreferrer noopener" className="break-all text-dc-textLink hover:underline" onClick={(e) => e.stopPropagation()}>
                {n.url}
              </a>
            );
          case 'mention': {
            if (n.kind === 'user') {
              let info = ctx.userNames?.[n.id];
              let uid = n.id;
              if (!info) {
                const needle = n.id.toLowerCase();
                for (const [id, v] of Object.entries(ctx.userNames || {})) {
                  if (v.name.toLowerCase() === needle) {
                    info = v;
                    uid = id;
                    break;
                  }
                }
              }
              const me = ctx.currentUserId === uid;
              return (
                <span
                  key={i}
                  className={clsx('dc-mention cursor-pointer', me && 'dc-mention-me')}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (info) ctx.onUserClick?.(uid, e);
                  }}
                >
                  @{info?.name || 'unknown'}
                </span>
              );
            }
            if (n.kind === 'role') {
              const needle = n.id.toLowerCase();
              const role = ctx.guild?.roles.find((r) => r.id === n.id || (n.id === ctx.guild?.id && r.position === 0) || r.name.toLowerCase() === needle);
              return (
                <span
                  key={i}
                  className="dc-mention cursor-pointer"
                  style={{ background: role?.color ? `${role.color}33` : undefined, color: role?.color || undefined }}
                  onClick={(e) => e.stopPropagation()}
                >
                  @{role?.name || 'deleted-role'}
                </span>
              );
            }
            const needle = n.id.toLowerCase();
            const ch = ctx.channels?.find((c) => c.id === n.id || (c.name || '').toLowerCase() === needle);
            return (
              <span
                key={i}
                className="dc-mention cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  if (ch) ctx.onChannelClick?.(ch.id);
                }}
              >
                #{ch?.name || 'deleted-channel'}
              </span>
            );
          }
          case 'everyone':
            return (
              <span key={i} className="dc-mention dc-mention-me cursor-default">
                {n.kind}
              </span>
            );
          case 'emoji': {
            const custom = ctx.guild?.emojis?.find((e) => (n.id ? e.id === n.id : e.name === n.name));
            if (custom || n.id) return <EmojiImg key={i} name={n.name} id={n.id} animated={n.animated} url={custom?.url} />;
            const uni = shortcodeToEmoji(n.name);
            return uni ? <span key={i} title={`:${n.name}:`}>{uni}</span> : <span key={i}>:{n.name}:</span>;
          }
          case 'timestamp':
            return (
              <span key={i} className="rounded bg-black/20 px-0.5" title={new Date(n.unix * 1000).toString()}>
                {formatTimestamp(n.unix, n.style)}
              </span>
            );
          case 'command':
            return (
              <span key={i} className="rounded bg-dc-blurple/30 px-1 text-[#c9cdfb]">
                /{n.name}
              </span>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

function CodeBlock({ code, lang }: { code: string; lang: string | null }) {
  const html = useMemo(() => {
    try {
      if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
      if (lang === 'text' || lang === 'txt' || lang === 'plain') return escapeHtml(code);
      return hljs.highlightAuto(code).value;
    } catch {
      return escapeHtml(code);
    }
  }, [code, lang]);
  return (
    <pre className="dc-pre dc-scroll-thin">
      <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
    </pre>
  );
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function Blocks({ blocks, ctx }: { blocks: BlockNode[]; ctx: MarkdownCtx }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'paragraph':
            return <Inline key={i} nodes={b.children} ctx={ctx} />;
          case 'codeBlock':
            return <CodeBlock key={i} code={b.code} lang={b.lang} />;
          case 'heading': {
            const size = b.level <= 1 ? 'text-xl' : b.level === 2 ? 'text-lg' : 'text-base';
            return (
              <div key={i} className={clsx('mb-1 mt-3 font-bold text-dc-header first:mt-0', size)}>
                <Inline nodes={b.children} ctx={ctx} />
              </div>
            );
          }
          case 'quote':
            return (
              <blockquote key={i} className="my-1 border-l-4 border-dc-divider pl-3">
                <Blocks blocks={b.children} ctx={ctx} />
              </blockquote>
            );
          case 'list': {
            const Tag = b.ordered ? 'ol' : 'ul';
            return (
              <Tag key={i} className={clsx('my-1 pl-5', b.ordered ? 'list-decimal' : 'list-disc')}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline nodes={it} ctx={ctx} />
                  </li>
                ))}
              </Tag>
            );
          }
          default:
            return null;
        }
      })}
    </>
  );
}

export function Markdown({ content, ctx, opts, className }: { content: string; ctx: MarkdownCtx; opts?: ParseOptions; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(content || '', { allowEveryone: true, allowMentions: true, allowLinks: true, ...opts }), [content, opts]);
  return (
    <div className={clsx('break-words whitespace-pre-wrap', className)}>
      <Blocks blocks={blocks} ctx={ctx} />
    </div>
  );
}

/** Convenience wrapper that pulls guild/channel/user info from the store for a message. */
export function MessageMarkdown({ content, guildId, messageId, className }: { content: string; guildId?: string | null; messageId?: string; className?: string }) {
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const currentUserId = useStore((s) => s.user?.id);
  const openModal = useStore((s) => s.openModal);
  const selectChannel = useStore((s) => s.selectChannel);
  const channels = useMemo(() => {
    if (!guild) return [];
    const all: Channel[] = [];
    for (const c of guild.channels) {
      all.push(c);
      for (const t of c.threads || []) all.push(t);
    }
    return all;
  }, [guild]);
  const userNames = useMemo(() => {
    const map: Record<string, { name: string; color?: string | null }> = {};
    if (guild?.members) {
      for (const m of guild.members) {
        const topRole = guild.roles
          .filter((r) => m.roles.includes(r.id) && r.color)
          .sort((a, b) => b.position - a.position)[0];
        map[m.user.id] = { name: m.nick || m.user.globalName || m.user.username, color: topRole?.color || null };
      }
    }
    return map;
  }, [guild]);
  void messageId;
  const ctx: MarkdownCtx = {
    currentUserId,
    guild,
    channels,
    userNames,
    onChannelClick: (id) => selectChannel(id, { guildId: guild?.id ?? null }),
    onUserClick: (id) => openModal('profile', { userId: id, guildId: guild?.id ?? null }),
  };
  return <Markdown content={content} ctx={ctx} className={className} />;
}
