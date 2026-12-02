# PointZero image generation — Cloudflare Workers AI and ComfyUI

Copilot can make images: type `/image a small corner shop at night` (or ask
for an image). Copilot tidies the prompt with your Ollama model, shows the final prompt on
a card, and nothing is made until you press **Generate**. Images appear in
the chat, marked **AI-generated**, and open in a viewer where you can write
or suggest alt text, **Download**, **Regenerate**, **Edit prompt** or
**Save to Media**. No image is ever put into a project.

The provider is chosen in **Settings, Image generation**:

| Provider | Where prompts go | Cost |
| --- | --- | --- |
| Cloudflare Workers AI (default) | Cloudflare's servers | Free daily allowance |
| ComfyUI | Your own ComfyUI; on `127.0.0.1` they stay on this computer | Your hardware |
| Pollinations (experimental) | Pollinations' public service | Free, no promises |

> **Privacy notice.** With Cloudflare or Pollinations, the approved prompt
> leaves this computer, and nothing else does: no project facts, files or
> client details. In a client project, a prompt that contains words from
> the client's name is refused for those providers. ComfyUI on this computer
> has no such limit.

Keys and tokens are kept by the PointZero server in `images.json` in
PointZero's folder (`POINTZERO_HOME`), readable only by you. The browser
never receives them: Settings shows only whether one is set.

## Cloudflare Workers AI

1. Sign up or log in at <https://dash.cloudflare.com> (a free account is enough).
2. Find your **account ID**: open **AI → Workers AI**; it shows the
   account ID (32 letters and digits). It is also in the dashboard URL.
3. Make an **API token**: **My Profile → API Tokens → Create Token →
   Create Custom Token**. Give it the permission **Account → Workers AI →
   Edit** (Edit includes Read), limited to your account. Copy the token;
   Cloudflare shows it once.
4. In PointZero, open **Settings, Image generation**, choose **Cloudflare
   Workers AI**, paste the account ID and token, **Save**, then **Test
   connection**. The test checks the token and model without making an image.

Or set them in the environment of the PointZero server (never the web app):

```powershell
$env:CLOUDFLARE_ACCOUNT_ID = "<32-character account ID>"
$env:CLOUDFLARE_API_TOKEN = "<API token>"
```

A value saved in Settings wins over the environment.

The default model is `@cf/black-forest-labs/flux-1-schnell`. Others that
work: `@cf/bytedance/stable-diffusion-xl-lightning`,
`@cf/lykon/dreamshaper-8-lcm` and `@cf/leonardo/lucid-origin`. The free
allowance resets at 00:00 UTC; when it is used up PointZero says so and
suggests trying later or choosing another provider.

## ComfyUI (local)

1. Install ComfyUI (<https://github.com/comfyanonymous/ComfyUI>, or the
   desktop app) and put a checkpoint in `ComfyUI/models/checkpoints`, for
   example `sd_xl_base_1.0.safetensors`.
2. Start it. It listens on `http://127.0.0.1:8188` by default.
3. In **Settings, Image generation**, choose **ComfyUI**, check the address,
   set **Model** to the checkpoint's file name, **Save**, then **Test
   connection**. The test checks that ComfyUI answers and that the checkpoint
   is installed.

Or set the address in the server's environment:

```powershell
$env:COMFYUI_URL = "http://127.0.0.1:8188"
```

**The workflow.** PointZero runs the graph in `images-comfyui-workflow.json`
in its folder, written the first time from a plain text-to-image graph. To
use your own: build it in ComfyUI, export it with **Save (API Format)**, and
replace the file. These placeholders are filled in:

`{{prompt}}` `{{negative_prompt}}` `{{width}}` `{{height}}` `{{steps}}` `{{seed}}` `{{model}}`

A placeholder that is a whole value (`"{{width}}"`) becomes a number where
it is one; inside text it is replaced in place. The graph needs a
**SaveImage** node. Delete the file to get the default back.

A ComfyUI address other than `127.0.0.1`/`localhost` counts as off this
computer, with the same limits as Cloudflare.

## Pollinations (experimental)

No account is needed; a token is optional. It is a free public service that
may change, slow down or stop without notice, so it is labelled experimental.
PointZero asks for private images (kept out of its public feed).

## Limits and safety

- 1 to 4 images per request (2 by default); square 1024×1024, landscape
  1024×576, portrait 576×1024.
- **Images a day, at most** (Settings; 20 by default, at most 200), counted
  per UTC day. The card and Settings show how many are left. Images that
  failed or were cancelled are not counted.
- At most 6 requests a minute, one at a time.
- Prompts are limited to 1,000 characters, cleaned of hidden characters and
  markup, and checked against a basic content policy (no sexual content
  involving minors, no sexual content, no fakes of real people, no gore, no
  hate) before anything is sent.
- Transient failures are retried with backoff; **Cancel** stops the provider
  call.
- Images nobody saves are removed after a week. Saved images are listed in
  Settings, Image generation.
