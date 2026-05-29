// src/mcp/services/approvalPreview.js
// Builds a previewContent block for approval requests based on tool name + args.
// Returns undefined if no specific handler — falls back to existing inputSummary display.

/**
 * @param {string} toolName
 * @param {Record<string, any>} args
 * @returns {{ kind: string, title?: string, body: string, mediaUrl?: string, meta?: Record<string,string> } | undefined}
 */
export function buildApprovalPreview(toolName, args) {
  if (!toolName || !args) return undefined

  // LinkedIn / Twitter / Instagram publishing
  if (
    toolName === 'linkedin.publish_post' ||
    toolName === 'twitter.create_tweet' ||
    toolName === 'instagram.publish_post'
  ) {
    const platform = toolName.split('.')[0]
    const body = args.content ?? args.text ?? args.body ?? '(no content provided)'
    return {
      kind: 'markdown',
      title: `${platform} post draft`,
      body,
      meta: { Platform: platform, Length: `${body.length} chars` },
    }
  }

  // Email send
  if (toolName === 'gmail.send' || toolName === 'email.send') {
    const body = args.body ?? args.html ?? '(no body)'
    return {
      kind: 'markdown',
      title: 'Email draft',
      body: `**To:** ${args.to ?? '—'}\n**Subject:** ${args.subject ?? '—'}\n\n---\n\n${body}`,
      meta: { To: args.to ?? '—', Subject: args.subject ?? '—' },
    }
  }

  // Telegram message
  if (toolName === 'send_message' || toolName === 'telegram.reply') {
    return {
      kind: 'markdown',
      title: 'Telegram message',
      body: args.text ?? args.message ?? '(no message)',
    }
  }

  // Flow Trade order
  if (toolName === 'alpaca.place_order' || toolName === 'flowtrade.place_order') {
    return {
      kind: 'markdown',
      title: 'Trade order',
      body: [
        `**${(args.side ?? 'BUY').toUpperCase()} ${args.qty ?? '?'} ${args.symbol ?? '?'}**`,
        `Entry: $${args.limit_price ?? 'market'}`,
        `Stop: $${args.stop_loss ?? '—'}`,
        `Take-profit: $${args.take_profit ?? '—'}`,
      ].join('\n'),
      meta: { Symbol: args.symbol ?? '?', Qty: String(args.qty ?? '?'), Side: args.side ?? 'BUY' },
    }
  }

  // Image / video publishing
  if (toolName === 'higgsfield.publish' || toolName === 'media.publish') {
    return {
      kind: args.type === 'video' ? 'video' : 'image',
      title: 'Media to publish',
      body: args.caption ?? '',
      mediaUrl: args.url,
    }
  }

  // Content Drafts approval
  if (toolName === 'contentdrafts.approve' || toolName === 'contentdrafts.publish') {
    return {
      kind: 'markdown',
      title: `${args.platform ?? 'Content'} draft`,
      body: [args.hook, args.body].filter(Boolean).join('\n\n') || '(empty)',
      meta: args.platform ? { Platform: args.platform } : undefined,
    }
  }

  // Venture Flow stage write
  if (toolName === 'ventureflow.save_stage') {
    return {
      kind: 'markdown',
      title: `Venture Flow · ${args.stage_name ?? 'Stage'}`,
      body: args.stage_content ?? args.summary ?? '(empty)',
      meta: args.stage_score ? { Score: String(args.stage_score) } : undefined,
    }
  }

  // Knowledge base writes
  if (toolName === 'knowledge.add' || toolName === 'add_memory') {
    return {
      kind: 'markdown',
      title: 'Knowledge entry',
      body: args.content ?? args.text ?? '(empty)',
    }
  }

  return undefined
}
