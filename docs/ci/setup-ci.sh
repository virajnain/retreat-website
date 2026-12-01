#!/bin/zsh
# One-time setup for Ace's code changes. Run it yourself: it handles secrets, so nothing lands in a chat or a file.
#   zsh docs/ci/setup-ci.sh
set -euo pipefail
repo=YOUR-ORG/aist-workshops   # your copy of this repository
echo "1. Anthropic API key for the coding agent. A separate key with a spending limit is best."
read -rs "key?   Paste it (hidden): "; echo
printf '%s' "$key" | gh secret set ANTHROPIC_API_KEY --repo $repo
echo "2. GitHub token for Ace. Create one at https://github.com/settings/personal-access-tokens/new"
echo "   Only this repository; permissions: Actions, Contents, Pull requests, all read and write."
read -rs "pat?   Paste it (hidden): "; echo
printf '%s' "$CLOUDFLARE_API_TOKEN" | gh secret set CLOUDFLARE_API_TOKEN --repo $repo
ci="$(openssl rand -hex 32)"
printf '%s' "$ci" | gh secret set PORTAL_CI_SECRET --repo $repo
cd ../ace   # the Slack bot's folder: it holds the other half of these two secrets
printf '%s' "$ci" | npx wrangler secret put PORTAL_CI_SECRET
printf '%s' "$pat" | npx wrangler secret put PORTAL_GITHUB_TOKEN
echo "Done."
