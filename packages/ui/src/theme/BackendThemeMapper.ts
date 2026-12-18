import type { ThemeItem } from "../data/ServicesSource";
import type { ColorTokens, MotionTokens, RadiusTokens, ThemeTokens, TypographyTokens } from "./tokens";

export interface ThemeOverride {
  readonly id: string;
  readonly mode: "light" | "dark";
  readonly color: Partial<ColorTokens>;
  readonly typography: Partial<TypographyTokens>;
  readonly radius: Partial<RadiusTokens>;
  readonly motion: Partial<MotionTokens>;
}

const COLOR_ALIASES: Readonly<Record<string, readonly (keyof ColorTokens)[]>> = {
  background: ["canvas"],
  foreground: ["text"],
  surface: ["surface", "surfaceRaised"],
  muted: ["textMuted"],
  focus: ["focus"],
  border: ["border"],
  accent: ["focus"],
};

function camel(value: string): string {
  return value.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

export class BackendThemeMapper {
  constructor(private readonly builtinPrefix = "endash.themes.") {}

  toOverride(theme: ThemeItem, reference: ThemeTokens): ThemeOverride {
    const override: ThemeOverride = { id: theme.id, mode: theme.mode, color: {}, typography: {}, radius: {}, motion: {} };
    if (theme.id.startsWith(this.builtinPrefix)) return override;
    const color: Partial<Record<keyof ColorTokens, string>> = {};
    for (const [name, value] of Object.entries(theme.colors)) {
      const aliases = COLOR_ALIASES[name];
      if (aliases) for (const alias of aliases) color[alias] = value;
      const key = camel(name);
      if (key in reference.color) color[key as keyof ColorTokens] = value;
    }
    const typography: Partial<Record<keyof TypographyTokens, string>> = {};
    const ui = theme.fonts.ui ?? theme.fonts.sans ?? theme.fonts.body;
    if (ui) typography.fontSans = `${ui}, ${reference.typography.fontSans}`;
    const mono = theme.fonts.mono ?? theme.fonts.code;
    if (mono) typography.fontMono = `${mono}, ${reference.typography.fontMono}`;
    const radius: Partial<Record<keyof RadiusTokens, string>> = {};
    for (const key of ["sm", "md", "lg", "xl"] as const) {
      const value = theme.radii[key];
      if (typeof value === "number") radius[key] = `${value}px`;
    }
    const motion: { -readonly [K in keyof MotionTokens]?: MotionTokens[K] } = {};
    if (typeof theme.durations.micro === "number") motion.durationMicro = theme.durations.micro;
    if (typeof theme.durations.component === "number") motion.durationComponent = theme.durations.component;
    if (typeof theme.durations.layout === "number") motion.durationLayout = theme.durations.layout;
    return { ...override, color, typography, radius, motion };
  }

  apply(base: ThemeTokens, override: ThemeOverride): ThemeTokens {
    return {
      ...base,
      name: override.id,
      color: { ...base.color, ...override.color },
      typography: { ...base.typography, ...override.typography },
      radius: { ...base.radius, ...override.radius },
      motion: { ...base.motion, ...override.motion },
    };
  }
}
