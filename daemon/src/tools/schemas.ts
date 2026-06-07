import { z, ZodSchema } from 'zod'

const NonEmptyString = z.string().min(1)

export const schemas: Record<string, ZodSchema> = {
  'file.read': z.object({ path: NonEmptyString }).strict(),
  'file.list': z.object({
    path: NonEmptyString,
    recursive: z.boolean().optional(),
    glob: z.string().optional(),
  }).strict(),
  'file.exists': z.object({ path: NonEmptyString }).strict(),
  'file.write': z.object({
    path: NonEmptyString,
    content: z.string(),
    mode: z.enum(['overwrite', 'append']).optional(),
  }).strict(),
  'file.edit': z.object({
    path: NonEmptyString,
    old_string: NonEmptyString,
    new_string: z.string(),
  }).strict(),
  'file.delete': z.object({
    path: NonEmptyString,
    recursive: z.boolean().optional(),
  }).strict(),

  'system.exec': z.object({
    command: NonEmptyString,
    args: z.array(z.string()),
    cwd: z.string().optional(),
    timeoutMs: z.number().int().positive().max(600_000).optional(),
    env: z.record(z.string()).optional(),
  }).strict(),
  'system.exec_inline': z.object({
    script: NonEmptyString,
    shell: z.enum(['bash', 'pwsh']).optional(),
    cwd: z.string().optional(),
    timeoutMs: z.number().int().positive().max(600_000).optional(),
  }).strict(),

  'browser.open': z.object({
    headless: z.boolean().optional(),
    viewport: z.object({ width: z.number().int(), height: z.number().int() }).optional(),
  }).strict(),
  'browser.navigate': z.object({
    sessionId: NonEmptyString,
    url: NonEmptyString,
    waitUntil: z.enum(['load', 'domcontentloaded', 'networkidle']).optional(),
  }).strict(),
  'browser.screenshot': z.object({
    sessionId: NonEmptyString,
    fullPage: z.boolean().optional(),
    selector: z.string().optional(),
  }).strict(),
  'browser.extract': z.object({
    sessionId: NonEmptyString,
    selector: NonEmptyString,
    attr: z.enum(['text', 'html', 'href', 'value']).optional(),
  }).strict(),
  'browser.evaluate': z.object({
    sessionId: NonEmptyString,
    script: NonEmptyString,
  }).strict(),
  'browser.click': z.object({
    sessionId: NonEmptyString,
    selector: NonEmptyString,
    timeoutMs: z.number().int().positive().optional(),
  }).strict(),
  'browser.fill': z.object({
    sessionId: NonEmptyString,
    selector: NonEmptyString,
    value: z.string(),
  }).strict(),
  'browser.close': z.object({ sessionId: NonEmptyString }).strict(),

  'git.status': z.object({
    repoPath: NonEmptyString,
  }).strict(),

  'git.log': z.object({
    repoPath: NonEmptyString,
    maxCount: z.number().int().positive().max(100).optional(),
  }).strict(),

  'git.diff': z.object({
    repoPath: NonEmptyString,
    staged: z.boolean().optional(),
  }).strict(),

  'git.add': z.object({
    repoPath: NonEmptyString,
    files: z.array(NonEmptyString).min(1),
  }).strict(),

  'git.commit': z.object({
    repoPath: NonEmptyString,
    message: NonEmptyString,
  }).strict(),

  'code.run_js': z.object({
    code: NonEmptyString,
    timeoutMs: z.number().int().positive().max(60_000).optional(),
  }).strict(),

  'http.get': z.object({
    url: z.string().url(),
    headers: z.record(z.string()).optional(),
    credentialName: z.string().optional(),
    timeoutMs: z.number().int().positive().max(120_000).optional(),
  }).strict(),

  'http.post': z.object({
    url: z.string().url(),
    headers: z.record(z.string()).optional(),
    body: z.unknown().optional(),
    credentialName: z.string().optional(),
    timeoutMs: z.number().int().positive().max(120_000).optional(),
  }).strict(),

  'http.put': z.object({
    url: z.string().url(),
    headers: z.record(z.string()).optional(),
    body: z.unknown().optional(),
    credentialName: z.string().optional(),
    timeoutMs: z.number().int().positive().max(120_000).optional(),
  }).strict(),

  'http.delete': z.object({
    url: z.string().url(),
    headers: z.record(z.string()).optional(),
    credentialName: z.string().optional(),
    timeoutMs: z.number().int().positive().max(120_000).optional(),
  }).strict(),

  'media.generate_image': z.object({
    prompt: z.string().min(1),
    provider: z.literal('higgsfield').optional(),
    model: z.string().optional(),
    width: z.number().int().positive().max(2048).optional(),
    height: z.number().int().positive().max(2048).optional(),
  }).strict(),

  'media.generate_video': z.object({
    prompt: z.string().min(1),
    provider: z.literal('higgsfield').optional(),
    model: z.string().optional(),
    mode: z.enum(['text-to-video', 'image-to-video']).optional(),
    sourceImageUrl: z.string().url().optional(),
  }).strict(),

  'document.create_pdf': z.object({
    title: z.string().min(1),
    sections: z.array(z.object({
      heading: z.string().optional(),
      body: z.string(),
    })).min(1),
    coverImageUrl: z.string().url().optional(),
  }).strict(),

  'document.create_pptx': z.object({
    slides: z.array(z.object({
      title: z.string().min(1),
      body: z.string().optional(),
      imageUrl: z.string().url().optional(),
    })).min(1),
  }).strict(),

  'document.create_docx': z.object({
    title: z.string().min(1),
    sections: z.array(z.object({
      heading: z.string().optional(),
      body: z.string(),
    })).min(1),
  }).strict(),

  'document.html_to_pdf': z.object({
    html: z.string().min(1),
    css: z.string().optional(),
  }).strict(),

  'gdrive.upload': z.object({
    name: z.string().min(1),
    mimeType: z.string().min(1),
    content: z.string(),
    folderId: z.string().optional(),
  }).strict(),

  'gdrive.list': z.object({
    folderId: z.string().optional(),
    query: z.string().optional(),
    limit: z.number().int().positive().max(100).optional(),
  }).strict(),

  'gdrive.create_folder': z.object({
    name: z.string().min(1),
    parentId: z.string().optional(),
  }).strict(),

  'gdrive.download': z.object({
    fileId: z.string().min(1),
  }).strict(),

  'gdrive.share': z.object({
    fileId: z.string().min(1),
    email: z.string().email(),
    role: z.enum(['reader', 'commenter', 'writer']),
  }).strict(),

  'gmail.send': z.object({
    to: z.string().email(),
    subject: z.string().min(1),
    body: z.string().min(1),
    cc: z.string().optional(),
    bcc: z.string().optional(),
  }).strict(),

  'gmail.draft': z.object({
    to: z.string().email(),
    subject: z.string().min(1),
    body: z.string().min(1),
    cc: z.string().optional(),
    bcc: z.string().optional(),
  }).strict(),

  'gmail.search': z.object({
    query: z.string().min(1),
    maxResults: z.number().int().positive().max(50).optional(),
  }).strict(),

  'memory.set': z.object({
    key: NonEmptyString,
    value: z.unknown(),
    namespace: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }).strict(),

  'memory.get': z.object({
    key: NonEmptyString,
  }).strict(),

  'memory.delete': z.object({
    key: NonEmptyString,
  }).strict(),

  'memory.list': z.object({
    namespace: z.string().optional(),
    tag: z.string().optional(),
    limit: z.number().int().positive().max(200).optional(),
    offset: z.number().int().min(0).optional(),
  }).strict(),

  'watchlist.add':    z.object({ symbol: z.string().min(1).max(8) }).strict(),
  'watchlist.remove': z.object({ symbol: z.string().min(1).max(8) }).strict(),
  'watchlist.list':   z.object({}).strict(),
}
