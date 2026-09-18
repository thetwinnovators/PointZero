// src/mcp/connectionContent.js
//
// Per-connection modal content shown when a card on the Connections page is
// clicked: how to CONNECT (when disconnected) and what Flow AI CAN DO (when
// connected). Keyed by the modal content key — a Flow.AI provider id, an
// API-key service id, or an MCP integration type. Authored grounded in the
// codebase (provider setup, MCPUseCasesPage, detail-page flows).

export const CONNECTION_CONTENT = {
  plaid: {
    connect: {
      intro: "Linking a bank with Plaid lets Flow.AI read your account balances and transactions, but the bank link is not wired up in this build yet.",
      steps: [
        { title: "Bank linking is not active yet", body: "The Plaid card reports as not configured. The Link flow and its edge worker are part of an upcoming setup step and cannot be connected from this screen today." },
        { title: "Deploy the Plaid edge worker", body: "When linking ships, you deploy the Plaid edge worker and set its credentials following the setup runbook, so account tokens stay off your client." },
        { title: "Link an account", body: "Once the worker is live, click Link account and choose your bank. Transactions then sync read-only on a schedule." },
      ],
      note: "Transactions-only. Flow.AI never moves money: no transfers, no payments.",
    },
    capabilities: {
      intro: "Once your bank is linked, Flow.AI can read your synced balances and transactions to answer questions and surface spending patterns, all read-only.",
      useCases: [
        { title: "Review balances and recent activity", prompts: ["What are my current account balances?", "Show me my transactions from the last 7 days", "List my largest transactions this month"] },
        { title: "Analyze spending patterns", prompts: ["Break down my spending by category this month", "Which merchants did I spend the most at recently?", "How does this month's spending compare to last month?"] },
        { title: "Spot recurring charges and subscriptions", prompts: ["Find any recurring charges or subscriptions in my transactions", "Flag any unusually large or unexpected transactions this week", "Which subscriptions am I paying for every month?"] },
        { title: "Summarize and report your finances", prompts: ["Give me a plain-English summary of my spending this week", "Draft a monthly summary of where my money went", "What stands out in my transactions over the last 30 days?"] },
      ],
    },
  },

  share_with_brother: {
    connect: {
      intro: "Share this! syncs the goals, documents, and insights you explicitly mark as shared to a Cloudflare edge worker so both you and your brother see the same knowledge base.",
      steps: [
        { title: "Deploy the Cloudflare Worker", body: "Deploy the worker in cloudflare/shared-kb/ following the setup runbook, and set its SHARE_SECRET via 'wrangler secret put SHARE_SECRET'. Copy the deployed worker URL.", cmd: "cd C:\\Users\\JenoU\\Desktop\\FlowMap\\cloudflare\\shared-kb\nnpx wrangler deploy" },
        { title: "Add the keys to .env.local", body: "In .env.local set VITE_SHARE_WORKER_URL to the worker URL, VITE_SHARE_SECRET to the same secret, and VITE_INSTANCE_ID (for example 'jeno' or 'brother')." },
        { title: "Match the secret on both machines", body: "Use the identical VITE_SHARE_SECRET in your brother's .env.local so the HMAC-signed requests verify on both sides. Give each machine a different VITE_INSTANCE_ID." },
        { title: "Restart the dev server", body: "Stop and restart the Vite dev server so the new env vars load. The card turns green once Flow AI can reach the worker's /health endpoint." },
      ],
      note: "Only records you mark as shared are synced; everything else stays on your device.",
    },
    capabilities: {
      intro: "With Share this! connected, Flow AI can reason over the shared topics, documents, memory, and briefs that you and your brother have synced.",
      useCases: [
        { title: "Review what your brother shared", prompts: ["What new documents has my brother shared since last week?", "Summarise the shared topics we are both tracking right now", "What changed in our shared knowledge base recently?"] },
        { title: "Synthesise across the shared library", prompts: ["Find common themes across the documents my brother and I have shared", "What signals show up in both of our shared topics?", "Distil the key takeaways from our shared briefs into a short summary"] },
        { title: "Draft something to send back", prompts: ["Draft a short note to my brother summarising what I learned from his shared docs", "Turn our shared research into a 3-point update I can send him", "Write a quick reply highlighting the most useful item he shared"] },
        { title: "Decide what to share next", prompts: ["Which of my topics would be most useful to mark as shared with my brother?", "Suggest documents worth sharing based on what we are both researching", "What gap in our shared knowledge should I fill next?"] },
      ],
    },
  },

  ollama: {
    connect: {
      intro: "Ollama runs a model on your own machine to power Flow.AI, so chat, summaries, and insights work fully offline with no prompts leaving your device.",
      steps: [
        { title: "Install Ollama", body: "Download and install Ollama for your OS from ollama.com. You can also run it in Docker: docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama." },
        { title: "Pull a model", body: "Run ollama pull llama3.2:3b for a small, fast default (~2GB). For higher-quality chat, pull qwen2.5:7b or llama3.1:8b (~5GB each)." },
        { title: "Keep Ollama running", body: "Leave Ollama running on localhost:11434. Flow.AI auto-detects it through the /api/ollama proxy and the card flips to connected once the model is pulled." },
        { title: "Pick your model in Flow.AI", body: "Use the gear-icon menu in Flow.AI to switch the active model. Your choice is saved locally and survives reloads." },
      ],
      note: "Everything runs on your device. No prompts leave your machine.",
    },
    capabilities: {
      intro: "With Ollama connected, Flow.AI reasons over your topics and research entirely on-device, no integrations required.",
      useCases: [
        { title: "Explain a topic or concept", prompts: ["Give me a quick overview of how AI agent infrastructure is evolving", "What are the key trends shaping the creator economy right now?", "Explain the difference between RAG and fine-tuning for LLMs"] },
        { title: "Summarise and synthesise research", prompts: ["Summarise the key signals from my AI infrastructure topic this week", "What patterns are emerging across my saved articles?", "Distil the most important takeaways from my recent research saves"] },
        { title: "Analyse an opportunity or idea", prompts: ["What are the strongest market signals for building in the AI automation space?", "Analyse this startup idea, what are the risks and opportunities?", "What would make this topic worth investing more research time in?"] },
        { title: "Draft content from research", prompts: ["Turn my latest research signals into a LinkedIn post draft", "Write a 3-sentence insight summary I can post on X", "Draft a short thread about the trends I've been tracking this week"] },
        { title: "Plan next steps", prompts: ["Based on my research, what should I focus on building next?", "Recommend 3 topics I should start tracking based on my current interests", "What actions should I take from this week's research findings?"] },
      ],
    },
  },

  higgsfield: {
    connect: {
      intro: "Higgsfield AI uses two API keys you add to your local environment so Flow.AI can generate images and video on your machine.",
      steps: [
        { title: "Get your Higgsfield API keys", body: "From your Higgsfield account, create an API key. You will get a key ID and a key secret, then copy both." },
        { title: "Add both keys to .env.local", body: "In the project root, open (or create) .env.local and add HIGGSFIELD_KEY_ID=your-key-id and HIGGSFIELD_KEY_SECRET=your-key-secret on separate lines. Keys stay on your machine and never ship to the browser bundle." },
        { title: "Restart the dev server", body: "Stop and restart the dev server so the new env vars load. The Higgsfield card flips to Connected once both the key ID and secret are detected." },
      ],
      note: "Higgsfield does image generation and image-to-video natively; text-to-video runs as a chained Soul-then-DoP job, so it costs roughly two generations.",
    },
    capabilities: {
      intro: "With Higgsfield connected, Flow.AI can generate images and short videos straight from chat, then track each job.",
      useCases: [
        { title: "Generate an image from a topic", prompts: ["Generate a cover image for my AI infrastructure research topic", "Create a dramatic image representing the semiconductor supply chain", "Make an image that visualises exponential AI growth"] },
        { title: "Create a text-to-video clip", prompts: ["Make a short video showing the growth of AI chip stocks in 2025", "Generate a 5-second cinematic clip of a trading floor at market open", "Create a looping animation representing data flowing through a neural network"] },
        { title: "Animate a chart or screenshot", prompts: ["Turn this candlestick screenshot into a short video", "Animate this chart image into a zooming video"] },
        { title: "Check generation progress", prompts: ["What's the status of my last Higgsfield job?", "Show me my recent Higgsfield generations"] },
      ],
    },
  },

  elevenlabs: {
    connect: {
      intro: "ElevenLabs gives Flow.AI a natural spoken voice by reading its chat replies aloud as text-to-speech.",
      steps: [
        { title: "Get an ElevenLabs API key", body: "Sign in at elevenlabs.io, open your profile, and copy your API key (it starts with sk_)." },
        { title: "Add it to .env.local", body: "In the FlowAgent project root, open (or create) .env.local next to package.json and add a line: ELEVENLABS_API_KEY=sk_your_key_here. The key stays server-side and never reaches the browser bundle." },
        { title: "Restart the dev server", body: "Stop and re-run npm run dev so the Vite ElevenLabs plugin reloads and picks up the new env var, wiring up the /api/tts bridge." },
        { title: "Turn on Voice responses", body: "Open the gear menu in chat and flip Voice responses on. Flow.AI will speak its replies aloud, and you can pick a voice and speed there." },
      ],
      note: "Voice is opt-in and off by default. Without a key, Flow.AI falls back to your browser's built-in speech synthesis.",
    },
    capabilities: {
      intro: "With ElevenLabs connected, Flow.AI speaks its replies aloud in a natural voice, with hands-free conversation and replay.",
      useCases: [
        { title: "Hear answers read aloud", prompts: ["Give me a quick overview of how AI agent infrastructure is evolving", "Summarise the key signals from my AI infrastructure topic this week", "Explain the difference between RAG and fine-tuning for LLMs"] },
        { title: "Replay the last spoken response", prompts: ["Read that last answer to me again", "Play your previous reply once more"] },
        { title: "Talk hands-free in conversation mode", prompts: ["Switch to conversation mode so we can talk back and forth", "Let me speak my questions instead of typing"] },
        { title: "Pick a voice and pace", prompts: ["Switch to the Adam voice for your replies", "Read responses a little faster", "Use a calmer voice when you speak"] },
      ],
    },
  },

  buffer: {
    connect: {
      intro: "Buffer is an API-key tool, so you connect it by adding your Buffer access token to your local env file.",
      steps: [
        { title: "Get your Buffer access token", body: "In your Buffer account, create an access token for the API. Copy the token string." },
        { title: "Add it to .env.local", body: "Open the .env.local file in your FlowAgent project root and add a line: BUFFER_ACCESS_TOKEN=your-token-here. The key stays on your machine and is never bundled into the browser." },
        { title: "Restart the dev server", body: "Stop and restart the FlowAgent dev server so it picks up the new variable. On startup the token loads into memory from ~/.flowagent/connections.json or your env file." },
        { title: "Confirm the connection", body: "Reopen this Connections page. The Buffer card shows Connected once the token is detected, and the Buffer tools become available to Flow.AI." },
      ],
      note: "The token is held in memory only and purged from any legacy browser storage on load.",
    },
    capabilities: {
      intro: "With Buffer connected, Flow.AI can schedule, publish, review, and clear your social posts straight from chat, turning research into queued content.",
      useCases: [
        { title: "Schedule a post from research", prompts: ["Turn my latest AI infrastructure signal into a LinkedIn post and queue it in Buffer", "Draft a tweet thread from this topic summary and schedule it for tomorrow morning", "Take this research highlight and schedule it as an Instagram caption in Buffer"] },
        { title: "Check your post queue", prompts: ["What posts do I have scheduled in Buffer this week?", "Show me my pending Buffer queue for LinkedIn", "How many posts are queued across my Buffer profiles?"] },
        { title: "Publish an insight immediately", prompts: ["Publish this market observation to my Twitter profile right now", "Send this one-liner to LinkedIn immediately, no queue", "Post this breaking signal to my Buffer profile now"] },
        { title: "Delete a queued post", prompts: ["Remove the last post I queued in Buffer", "Delete the LinkedIn post I scheduled for Friday, it's no longer relevant", "Clear all queued Buffer posts for this week"] },
        { title: "List your connected profiles", prompts: ["Which social profiles do I have connected in Buffer?", "Show me my Buffer profiles and their queue status"] },
      ],
    },
  },

  virustotal: {
    connect: {
      intro: "Connect VirusTotal so FlowAgent can check the safety of links before you save them and flag risky URLs inside Flow.AI chat.",
      steps: [
        { title: "Get a free VirusTotal API key", body: "Sign in at virustotal.com, open your profile menu, and copy the API key from the API key section of your account settings." },
        { title: "Add the key to .env.local", body: "In the FlowAgent project root, open (or create) the .env.local file and add a line: VIRUSTOTAL_API_KEY=your_key_here. This file stays on your machine and is never bundled into the browser." },
        { title: "Restart the dev server", body: "Stop and restart the FlowAgent dev server so the new key is loaded. The VirusTotal card on the Connections page will switch to connected once the key is detected." },
      ],
      note: "FlowAgent reads the key on the server side from .env.local / ~/.flowagent/connections.json, so it survives browser cache clears and never reaches the front-end bundle.",
    },
    capabilities: {
      intro: "With VirusTotal connected, FlowAgent automatically checks the reputation of external links so you can research and save sources without opening something risky.",
      useCases: [
        { title: "Vet a link before you save it", prompts: ["Is this URL safe before I add it to a topic? https://example.com/article", "Check this link against VirusTotal and tell me if it is flagged", "Before I save this source, is the domain clean or has it been reported as malicious?"] },
        { title: "Understand a flagged link", prompts: ["VirusTotal flagged a link I tried to save. What does malicious vs suspicious mean here?", "How many engines flagged this URL, and where can I see the full VirusTotal report?", "This URL came back as suspicious. Should I avoid saving it to my research?"] },
        { title: "Read the shield badges in chat", prompts: ["What do the green, red, and amber shield icons next to links in chat mean?", "A link in your reply has a red shield. Why is it marked unsafe?", "One source link shows an amber question mark. Does that mean the URL is dangerous?"] },
        { title: "Sanity-check sources you are researching", prompts: ["I am about to open a few of these source links. Are any of them flagged by VirusTotal?", "Which of the links in this list look risky based on their VirusTotal status?", "Is the domain behind this source reputable, or has it been reported?"] },
      ],
    },
  },

  alpaca: {
    connect: {
      intro: "Alpaca provides the real-time IEX market data feed and paper-trading layer that Flow Trade's scanner runs on. Enter your API Key ID and Secret below — the daemon reconnects automatically, no restart needed.",
      steps: [
        { title: "Sign up at Alpaca", body: "Go to alpaca.markets and create a free account. From the paper trading dashboard, open the API Keys section." },
        { title: "Generate API credentials", body: "Click Generate New Key. Copy both the API Key ID (starts with 'PK' for paper) and the Secret Key — the secret is only shown once." },
        { title: "Enter credentials below and save", body: "Paste both fields into the form below and click Save & Connect. The daemon writes them to env.json and reconnects the live feed immediately." },
      ],
      note: "Alpaca's free IEX feed supports up to 30 simultaneous symbols. Flow Trade auto-caps the watchlist subscription to stay within this limit. SPY is always included for regime classification.",
    },
    capabilities: {
      intro: "With Alpaca connected, Flow Trade receives a live tick stream for your watchlist, classifies the market regime, fires scanner signals, and prices all paper-trade fills and closes.",
      useCases: [
        { title: "Live scanner signals", prompts: ["Show me today's scanner signals", "Are there any active signals right now?", "What's the current regime — trending or choppy?"] },
        { title: "Position pricing and closes", prompts: ["What are my open positions?", "Close my AVGO position at the current price", "Show me my realised P&L for today"] },
        { title: "Understand the data feed", prompts: ["How many symbols is Flow Trade currently subscribed to?", "Why does the feed show 'no_trade_chop' as the regime?", "What happens if the Alpaca IEX feed drops during market hours?"] },
      ],
    },
  },

  massive: {
    connect: {
      intro: "Massive (Polygon.io) is the real-time market data feed that powers Flow Trade's price stream, bar data, and signal engine. Paste your API key below — it saves instantly, no restart needed.",
      steps: [
        { title: "Create a Massive account", body: "Go to massive.com (Polygon.io rebranded) and sign up. The free tier provides real-time trades via WebSocket and delayed REST data — sufficient for paper trading and signal generation." },
        { title: "Copy your API key", body: "In your Massive dashboard, open Keys and copy the API key string. Do not share this key — it is your authentication token for both the WebSocket feed and the REST API." },
        { title: "Paste the key below and save", body: "Enter the key in the field below and click Save. It is written to env.json in the project root (never bundled into the browser) and activates the live feed immediately without a daemon restart." },
      ],
      note: "Free tier includes real-time WebSocket trades and 5 REST calls/min. The feed subscribes to all watchlist symbols with no per-symbol cap. If the feed goes silent, use Flow Trade → Reconnect.",
    },
    capabilities: {
      intro: "With Massive connected, Flow Trade receives a live tick-by-tick price stream for your entire watchlist, powers the scanner and regime classifier, and prices all paper-trade fills and closes.",
      useCases: [
        { title: "Understand the live feed", prompts: ["How does Flow Trade use the Massive WebSocket feed?", "What happens if the Massive feed drops during market hours?", "How many symbols can I subscribe to on the free tier?"] },
        { title: "Interpret connection status", prompts: ["The Flow Trade status shows Feed silent — what does that mean?", "Why does the feed show reconnecting?", "The ticker in the signal panel is stale — is Massive disconnected?"] },
        { title: "Understand volume and bar data", prompts: ["What is the volume_token and where does it come from?", "Why does Flow Trade use Massive for SIP volume data?", "What does a 38× volume multiple on the feed mean for the signal?"] },
      ],
    },
  },

  tickblaze: {
    connect: {
      intro: "Tickblaze is the simulation and execution engine for Flow Trade paper trading. Connect a local Tickblaze bridge to route paper fills through Tickblaze's simulation account instead of the built-in local fill engine.",
      steps: [
        { title: "Install Tickblaze", body: "Download and install Tickblaze from tickblaze.com. Create a simulation account — no real money or broker connection is needed for paper trading." },
        { title: "Start the Tickblaze bridge", body: "The bridge is a lightweight local HTTP service that Flow Trade calls to submit paper orders and reconcile positions. Run npm start inside apps/tickblaze-bridge after setting TICKBLAZE_SIM_ACCOUNT in .env." },
        { title: "Enter the bridge URL and save", body: "Once the bridge is running (default http://localhost:7890), paste the URL below and click Save. Flow Trade will route all paper fills through the bridge instead of the built-in fill engine." },
      ],
      note: "Paper trading only in the first release. Live trading scaffolding is present but disabled by default — it requires explicit environment flags and stricter risk controls before activation.",
    },
    capabilities: {
      intro: "With Tickblaze connected, Flow Trade routes approved and autopilot paper orders through Tickblaze's simulation engine and reconciles positions, fills, and exits back in near-real time.",
      useCases: [
        { title: "Route a paper trade", prompts: ["Submit this signal as a paper order through Tickblaze", "Send the approved order to Tickblaze simulation and confirm the fill", "How does autopilot mode use the Tickblaze execution engine?"] },
        { title: "Check simulation positions", prompts: ["What are my current Tickblaze simulation positions?", "Show me the open paper orders from today's session", "Reconcile Flow Trade positions with Tickblaze simulation state"] },
        { title: "Understand the kill switch", prompts: ["Activate the global kill switch and flatten all paper positions", "What happens when I flip the Tickblaze kill switch?", "Can I cancel an individual paper order without flattening everything?"] },
      ],
    },
  },

  poschi_errors: {
    connect: {
      intro: "Poschi's agent error feed hands over production errors already grouped — one entry per bug with an occurrence count, not one per error row. FlowAgent pulls it, ranks the groups by who can reach them, and writes a worklist with a Claude Code prompt against each.",
      steps: [
        { title: "Mint a key in the Poschi repo", body: "Run node scripts/mint-agent-credential.mjs flowagent-local. Leave off --write: reading the feed needs no write access, and a read-only key gets a 403 on claim and resolve, which is the safe failure. The key prints once and only its hash is stored, so keep it or mint another." },
        { title: "Paste it below", body: "It is saved to ~/.flowagent/connections.json, which is where the daemon reads it. The browser never calls the feed — a key kept in the browser would show this card as Connected while every pull reported it unconfigured." },
        { title: "Pull", body: "Open Poschi Errors in the sidebar and pull. Each issue becomes a row you can tick off, and the checklist state is kept against the bug's fingerprint so closing one today does not present it as new work next week." },
      ],
      note: "Dev only. poschi.app traffic lands in the prod database and does not appear in this feed until prod is wired deliberately.",
    },
    capabilities: {
      intro: "FlowAgent triages; it does not fix. It decides what is worth fixing and in what order, and writes the prompt — the fixing happens in Claude Code, in the Poschi repo, because that is where the code is and FlowAgent holds no tools that reach it. The feed resolving each issue to a source file is what makes the handover possible: an error arrives naming a file somebody can open, even when its stack is a minified bundle.",
      useCases: [
        { title: "See what is actually breaking", prompts: ["Pull the Poschi error feed and show me what is open", "Which Poschi errors reach anonymous visitors?", "What is failing that nobody is watching?"] },
        { title: "Hand one over", prompts: ["Give me the Claude Code prompt for the top Poschi error", "Which Poschi errors cannot be acted on yet, and why?", "Mark the schema drift as done with the PR link"] },
        { title: "Report on it", prompts: ["Export the Poschi error digest as a PDF", "How many screens reported an error this week?", "Which errors have survived more than one digest?"] },
      ],
    },
  },

  github: {
    connect: {
      intro: "A read-only token so FlowAgent can look at the code an error points to. Today the error reports name a file and a line and stop there — the reader opens it themselves. With repository access the daemon can confirm the file still exists, read what is around the failure, and say what changed rather than only where to look.",
      steps: [
        { title: "Create a fine-grained token", body: "At github.com/settings/personal-access-tokens, choose the repositories you want reachable and grant Contents: Read-only. Use a fine-grained token, not a classic one: classic tokens have no read-only setting for private repositories — their repo scope is read AND write, across everything the account can see." },
        { title: "Paste it below", body: "It is saved to ~/.flowagent/connections.json, which is where the daemon reads it. The browser never calls GitHub." },
        { title: "Watch the card verify it", body: "The daemon calls GitHub with the token and reports what came back — who it authenticated as, and what the token carries. It turns green because GitHub answered, not because a value is stored." },
      ],
      note: "Nothing in FlowAgent pushes commits, opens pull requests, or changes a repository. This connection stores a credential and checks that it works; anything that acts on code has to be built deliberately.",
    },
    capabilities: {
      intro: "Read access changes what an error report can say. Without it, a report can rank failures and name the file the router resolved. With it, the same report can check whether that file still looks the way the error implies — which is the difference between “look here” and “this is what is wrong.”",
      useCases: [
        { title: "Make the error prompts specific", prompts: ["Read the file the top Poschi error points at and tell me what is unguarded", "Does the file this error names still exist?", "Show me the code around the frame in this stack"] },
        { title: "Explain what closed", prompts: ["Which commit landed between this error appearing and disappearing?", "Did the fix for this error touch the file the stack named?", "Has this fingerprint come back after a commit?"] },
        { title: "Check somebody else's fix", prompts: ["What did this pull request actually change?", "Does this PR guard the null the error reported?", "Why would the tests be failing on this fix?"] },
      ],
    },
  },

  gmail_imap: {
    connect: {
      intro: "Gmail (IMAP) connects with a Google App Password so Flow.AI can read your inbox, draft replies, and send mail from your own account.",
      steps: [
        { title: "Create a Google App Password", body: "In your Google Account under Security, enable 2-Step Verification, then generate a 16-character App Password for Mail. IMAP App Passwords work without OAuth." },
        { title: "Add your two keys", body: "Set GMAIL_IMAP_USER to your full Gmail address and GMAIL_IMAP_APP_PASSWORD to the App Password. These live in .env.local or ~/.flowagent/connections.json, never in the browser." },
        { title: "Restart the dev server", body: "Stop and restart the dev server so the new env vars load. The Gmail (IMAP) card flips to Connected once both values are detected." },
      ],
      note: "Use an App Password, not your normal Gmail password. Sending email always asks for your approval first.",
    },
    capabilities: {
      intro: "With Gmail connected, Flow.AI can triage your inbox and turn research into drafts you review before anything is sent.",
      useCases: [
        { title: "Triage your inbox", prompts: ["Summarise my unread Gmail from the last 24 hours", "Search my Gmail for threads from my accountant about the quarterly report", "What unread emails this week look like they need a reply?"] },
        { title: "Draft replies for review", prompts: ["Draft a reply to the latest email from Sam confirming Thursday works", "Draft a polite follow-up to the unanswered thread about the partnership", "Create a draft declining the meeting request and proposing next week instead"] },
        { title: "Turn research into outreach", prompts: ["Draft an email to my list summarising this week's top research signals", "Turn my latest topic findings into a short email draft for a colleague", "Draft an intro email pitching the AI automation idea I've been tracking"] },
        { title: "Send with approval", prompts: ["Send the draft reply to Sam now", "Email this summary to my own address once I approve it", "Send a short note to the team with the meeting time confirmed"] },
      ],
    },
  },

  telegram: {
    connect: {
      intro: "Connect a Telegram bot so Flow AI can send you digests, alerts, and drafts, and reply to commands you send from your phone.",
      steps: [
        { title: "Create a bot with BotFather", body: "In Telegram, open @BotFather, send /newbot, follow the prompts, then copy the bot token (format 123456789:ABC-...)." },
        { title: "Detect your Chat ID", body: "Message your new bot once (e.g. /start), then on the Telegram detail page paste the bot token and click Detect Chat ID to fetch it automatically." },
        { title: "Paste both values and Connect", body: "Enter the bot token and Chat ID on the detail page and click Connect. Both are stored locally on your device and never leave it." },
      ],
      note: "Open this card's detail page for the full guided form; keep that page open so the bot stays listening for your commands.",
    },
    capabilities: {
      intro: "Once connected, Flow AI can send messages and reports to your Telegram and respond to bot commands like /summary, /topics, /scan, and /help.",
      useCases: [
        { title: "Send a research digest", prompts: ["Send me a Telegram digest of my top research signals from the last 24 hours", "Message me a summary of what I've saved and tracked this week", "Push a morning brief with my top 3 topic highlights to Telegram"] },
        { title: "Get notified on key events", prompts: ["Alert me on Telegram when a new signal matches my AI infrastructure topic", "Notify me when a workflow finishes running", "Message me when this research sweep is complete"] },
        { title: "Push content drafts for review", prompts: ["Send the LinkedIn post draft to my Telegram for review", "Push today's content ideas to Telegram so I can approve from my phone", "Send me the top 5 articles from my research queue on Telegram"] },
        { title: "Share a link or document", prompts: ["Forward this article to my Telegram", "Send a link to this analysis to my Telegram channel", "Message me the URL of the current page on Telegram"] },
        { title: "Run a command from your phone", prompts: ["/summary", "/topics", "/scan"] },
      ],
    },
  },

  flowagent: {
    connect: {
      intro: "Flow.AI runs on a local Ollama model on your own machine, so connecting it means getting Ollama running and a model pulled.",
      steps: [
        { title: "Install and run Ollama", body: "Start the Ollama container locally on port 11434: docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama. Confirm it is up with docker ps (you should see the ollama container)." },
        { title: "Pull a model", body: "Download the default small, fast model: docker exec -it ollama ollama pull llama3.2:3b. For higher-quality answers you can pull qwen2.5:7b or llama3.1:8b instead." },
        { title: "Enable it in the gear menu", body: "Ollama is on by default and points at the /api/ollama proxy. Use the gear-icon menu to toggle it on and pick which pulled model Flow.AI uses; the status hint shows ok, no-instance, or no-model." },
        { title: "Start chatting", body: "Open Flow.AI chat and send a message. The FlowAgent tools (topics, saves, memory, search) are connected by default, so once the model responds you can ask it to act on your research graph." },
      ],
      note: "All inference is local. If you point at a remote Ollama instance, edit the /api/ollama target in vite.config.js and restart the dev server.",
    },
    capabilities: {
      intro: "With Flow.AI connected, you can reason over your research, manage your topic graph, and save or export knowledge straight from chat.",
      useCases: [
        { title: "Reason and research", prompts: ["Give me a quick overview of how AI agent infrastructure is evolving", "Explain the difference between RAG and fine-tuning for LLMs", "What are the strongest market signals for building in the AI automation space?"] },
        { title: "Summarise and synthesise your knowledge", prompts: ["Summarise the key signals from my AI infrastructure topic this week", "What patterns are emerging across my saved articles?", "Search my knowledge base for everything I have on agent frameworks and distil the takeaways"] },
        { title: "Manage your topic graph", prompts: ["Create a new topic called Edge AI and follow it", "What topics am I currently following and how many signals does each have?", "Run a fresh research sweep on my AI infrastructure topic"] },
        { title: "Save and export research", prompts: ["Save this URL to my library and attach it to my AI agents topic", "Export a markdown summary of my AI infrastructure topic with the top 10 signals", "Save today's research digest as a document in My Documents"] },
        { title: "Teach Flow.AI with memory", prompts: ["Always prioritise AI and automation signals over other topics", "My primary audience is founders and indie hackers", "Always ask me to review content before publishing anywhere"] },
      ],
    },
  },

  local: {
    connect: {
      intro: "The Local Operator is the FlowAgent daemon running on your own machine, giving Flow.AI hands-on access to your files, shell, browser, and git.",
      steps: [
        { title: "Install daemon dependencies", body: "Open a terminal in your FlowAgent project folder and run the daemon's install step once so its packages are in place." },
        { title: "Start the daemon", body: "Run npm run daemon. It binds to a local port and writes its connection info (port and bearer token) to ~/.flowagent/daemon.json, which the app reads automatically." },
        { title: "Keep it running alongside the app", body: "Leave the daemon process open in its own terminal while you use FlowAgent. The app talks to it over localhost through the dev proxy, so no CORS or API keys are needed." },
        { title: "Confirm it connected", body: "Check the gear menu: Local operator should show on with its port, or open the System panel at /system. If it reads off, the daemon is not running yet." },
      ],
      note: "Runs entirely on your machine. Write, delete, and shell actions ask for your approval before running; reads run automatically.",
    },
    capabilities: {
      intro: "With the Local Operator connected, Flow.AI can read and write files, run shell commands, drive a headless browser, and work with git directly on your machine.",
      useCases: [
        { title: "Read and write local files", prompts: ["Read my research notes file and extract the key action items", "Save today's research digest to a markdown file", "List the files in my project folder and tell me what each one does"] },
        { title: "Run shell commands", prompts: ["run npm test and show me the output", "run python analyze.py and summarise what it printed", "Check the installed node version with node -v"] },
        { title: "Automate the browser", prompts: ["Open a browser, navigate to this URL, and take a screenshot", "Go to this page and extract the main article text for me", "Fill the search box on this site and capture the results"] },
        { title: "Work with git", prompts: ["Show me the git status of this repo", "What changed in the last 5 commits?", "Stage my changes and commit them with a clear message"] },
        { title: "Run code in a sandbox", prompts: ["Run this JavaScript snippet and show me the result", "Calculate and chart the distribution of this data: [paste data]", "Test this function with a few sample inputs and tell me if it works"] },
      ],
    },
  },

  "docker-mcp": {
    connect: {
      intro: "Docker MCP Servers give Flow AI a dynamic toolbox (web search, code execution, file read/write, video generation, and more) that it discovers at runtime through your local FlowAgent daemon.",
      steps: [
        { title: "Run Docker Desktop with the MCP Toolkit", body: "Install Docker Desktop and enable the MCP Toolkit, then add the MCP servers you want (web search, Desktop Commander, InVideo, etc.) to a profile named flowagent." },
        { title: "Start the FlowAgent daemon", body: "Docker MCP runs through your local daemon. Make sure the FlowAgent daemon is running so the app can reach it (the Local Daemon card should show Connected)." },
        { title: "Import your servers", body: "Open the Docker MCP Servers panel under Connections and click Import from Docker Desktop to pull every server from your flowagent profile. You can also Add Server by Docker image manually." },
        { title: "Sync to load the tools", body: "Click Sync to register each server's tools with Flow AI. The panel shows how many servers are connected once they come online." },
      ],
      note: "No API key file needed here. Servers are also editable in ~/.flowagent/docker-mcp-servers.json, and Flow AI re-checks available tools before each run.",
    },
    capabilities: {
      intro: "Flow AI automatically discovers whatever tools your running Docker MCP servers expose and can call them mid-conversation, from web search to running code to generating video.",
      useCases: [
        { title: "Web search", prompts: ["Search the web for the latest developments in AI agent frameworks", "Find recent coverage of the topics I'm currently tracking", "Look up what's trending in the creator tools space right now"] },
        { title: "Code execution", prompts: ["Run this Python snippet and show me the output", "Analyse this dataset and summarise the key patterns", "Calculate and chart the distribution of this data: [paste data]"] },
        { title: "File read and write", prompts: ["Read my research notes file and extract the key action items", "Save today's research digest to a markdown file", "Load my content ideas file and help me prioritise them"] },
        { title: "Generate a video (InVideo)", prompts: ["Generate a video from this script: [paste your script]", "Create a short explainer video about my research topic", "Make a 30-second summary video of this week's top stories"] },
      ],
    },
  },

  "google-drive": {
    connect: {
      intro: "Google Drive connects through a free Google Cloud OAuth credential so Flow.AI can list, upload, download, and share files in your own Drive.",
      steps: [
        { title: "Create a Desktop app OAuth credential", body: "In the Google Cloud Console, create a project, enable the Google Drive API, configure the OAuth consent screen, then create an OAuth client ID with Application type set to Desktop app (not Web application). No website is required." },
        { title: "Paste your Client ID and Secret", body: "Copy the Client ID and Client Secret from Google and paste them into the guided form on the Google Drive detail page." },
        { title: "Authorize in your browser", body: "Click Save & Connect with Google. The local daemon opens Google's consent page; approve access and the card flips to Connected automatically." },
      ],
      note: "Full step-by-step instructions and the credential fields live on the Google Drive detail page.",
    },
    capabilities: {
      intro: "Once connected, Flow.AI can browse, save, retrieve, and share files in your Google Drive straight from chat.",
      useCases: [
        { title: "Browse and find files", prompts: ["List the files in my Google Drive root folder", "Search my Drive for files matching my AI infrastructure research", "Show me the 20 most recent files in my Drive"] },
        { title: "Save research to Drive", prompts: ["Save today's research digest to my Google Drive as a text file", "Upload this topic summary to Drive as a markdown file", "Turn this analysis into a document and upload it to my Drive"] },
        { title: "Organize with folders", prompts: ["Create a folder in my Drive called Weekly Research Digests", "Make a new Drive folder named AI Signals for this topic", "Create a folder for my content drafts in Google Drive"] },
        { title: "Pull a file back into chat", prompts: ["Download my research notes file from Drive and extract the action items", "Pull the latest digest from my Drive so I can review it", "Get this file from Google Drive and summarize it"] },
        { title: "Share a file", prompts: ["Share this Drive file with a collaborator as a commenter", "Give my collaborator writer access to this Drive document", "Share my research folder report with a teammate as reader"] },
      ],
    },
  },

  gmail: {
    connect: {
      intro: "Gmail connects through Google OAuth using the same Desktop app credential as Google Drive, so Flow AI can search your inbox, draft emails, and send mail on your approval.",
      steps: [
        { title: "Open the Gmail detail page", body: "Click through to the full Gmail connection screen under Connections. The guided OAuth form lives there." },
        { title: "Reuse your Google credential or paste one", body: "If you already connected Google Drive, click Reuse from Drive. Otherwise paste a Desktop app Client ID and Client Secret from the Google Cloud Console, then click Save and Connect Gmail." },
        { title: "Authorize in your browser", body: "Google's consent page opens in a new tab. Approve access and keep the FlowAgent tab open while it waits for authorization to complete." },
      ],
      note: "One Google Desktop app credential covers Gmail and Drive together. Nothing leaves your machine except the OAuth round-trip with Google.",
    },
    capabilities: {
      intro: "Once Gmail is connected, Flow AI can search your threads, draft replies, and send email, asking for approval before anything goes out.",
      useCases: [
        { title: "Search your inbox", prompts: ["Search my Gmail for threads from my accountant about the tax return", "Find the last 5 emails mentioning the investor update", "Show me unread threads in my inbox from this week"] },
        { title: "Draft an email for review", prompts: ["Draft a reply to the latest thread from my landlord confirming the dates", "Create a Gmail draft to a contact with a short intro about my research", "Turn this week's research summary into an email draft I can review before sending"] },
        { title: "Send an email", prompts: ["Send an email to my own address with the subject 'Weekly digest' and my top 3 signals", "Email this article link to my co-founder with a one-line note", "Send a short follow-up to the last person who messaged me about the project"] },
        { title: "Triage and follow up", prompts: ["Search my inbox for anything I haven't replied to and draft responses for the top 3", "Find emails about scheduling and draft a reply proposing Tuesday afternoon", "Pull the latest thread from my client and draft a status update reply"] },
      ],
    },
  },
}

export function getConnectionContent(key) {
  return CONNECTION_CONTENT[key] || null
}
