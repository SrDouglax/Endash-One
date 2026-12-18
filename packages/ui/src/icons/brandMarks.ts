import antigravityMark from "@lobehub/icons-static-svg/icons/antigravity-color.svg?url";
import anthropicCompanyMark from "@lobehub/icons-static-svg/icons/anthropic.svg?url";
import anthropicMark from "@lobehub/icons-static-svg/icons/claude-color.svg?url";
import claudeCodeMark from "@lobehub/icons-static-svg/icons/claudecode-color.svg?url";
import codexMark from "@lobehub/icons-static-svg/icons/codex-color.svg?url";
import deepseekMark from "@lobehub/icons-static-svg/icons/deepseek-color.svg?url";
import geminiMark from "@lobehub/icons-static-svg/icons/gemini-color.svg?url";
import googleMark from "@lobehub/icons-static-svg/icons/google-color.svg?url";
import mcpMark from "@lobehub/icons-static-svg/icons/mcp.svg?url";
import metaMark from "@lobehub/icons-static-svg/icons/meta-color.svg?url";
import mistralMark from "@lobehub/icons-static-svg/icons/mistral-color.svg?url";
import ollamaMark from "@lobehub/icons-static-svg/icons/ollama.svg?url";
import openaiMark from "@lobehub/icons-static-svg/icons/openai.svg?url";
import opencodeMark from "@lobehub/icons-static-svg/icons/opencode.svg?url";
import openrouterMark from "@lobehub/icons-static-svg/icons/openrouter.svg?url";
import qwenMark from "@lobehub/icons-static-svg/icons/qwen-color.svg?url";
import xaiMark from "@lobehub/icons-static-svg/icons/xai.svg?url";
import type { CompanyId } from "../data/providerCompanies";
import type { HarnessId, ProviderId } from "../data/types";

export interface BrandMark {
  readonly name: string;
  readonly src: string | null;
  readonly monochrome: boolean;
  readonly generic?: boolean;
  readonly optical?: number;
}

export const PROVIDER_MARKS: Readonly<Record<ProviderId, BrandMark>> = {
  anthropic: { name: "Claude", src: anthropicMark, monochrome: false },
  openai: { name: "OpenAI", src: openaiMark, monochrome: true },
  google: { name: "Gemini", src: geminiMark, monochrome: false },
  openrouter: { name: "OpenRouter", src: openrouterMark, monochrome: true },
  opencode: { name: "OpenCode", src: opencodeMark, monochrome: true },
  deepseek: { name: "DeepSeek", src: deepseekMark, monochrome: false },
  mistral: { name: "Mistral", src: mistralMark, monochrome: false },
  xai: { name: "xAI", src: xaiMark, monochrome: true },
  meta: { name: "Meta", src: metaMark, monochrome: false },
  qwen: { name: "Qwen", src: qwenMark, monochrome: false },
  ollama: { name: "Ollama", src: ollamaMark, monochrome: true },
  generic: { name: "Custom provider", src: null, monochrome: true, generic: true },
};

export const HARNESS_MARKS: Readonly<Record<HarnessId, BrandMark>> = {
  claudeCode: { name: "Claude Code", src: claudeCodeMark, monochrome: false, optical: 1.1 },
  codex: { name: "Codex", src: codexMark, monochrome: false, optical: 0.86 },
  antigravity: { name: "Antigravity CLI", src: antigravityMark, monochrome: false },
  opencode: { name: "OpenCode", src: opencodeMark, monochrome: true },
  acp: { name: "ACP", src: null, monochrome: true, generic: true },
};

export type { CompanyId };

export const COMPANY_MARKS: Readonly<Record<CompanyId, BrandMark>> = {
  anthropic: { name: "Anthropic", src: anthropicCompanyMark, monochrome: true },
  openai: { name: "OpenAI", src: openaiMark, monochrome: true },
  google: { name: "Google", src: googleMark, monochrome: false },
};

export const SERVICE_MARKS = {
  mcp: { name: "MCP", src: mcpMark, monochrome: true } satisfies BrandMark,
};
