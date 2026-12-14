/** What a founder pastes into Claude or another AI to have it walk them through setting up Ignita. */
export function agentPrompt(origin: string): string {
  return [
    `Help me set up Ignita (${origin}), where Claude runs distribution for my product: posts, outreach and replies that I approve.`,
    `Read ${origin}/setup.md first and follow it step by step.`,
    "Ask me for anything you need, and check with me before you connect an account, approve a draft or pay for anything.",
  ].join(" ");
}
