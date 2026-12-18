import type { ThemeEasing, ThemeItem } from "../data/ServicesSource";
import type { ColorTokens, CubicBezier, MotionTokens, RadiusTokens, SpaceTokens, ThemeTokens, TypographyTokens } from "./tokens";

export interface ThemeOverride {
  readonly id: string;
  readonly mode: "light" | "dark";
  readonly color: Partial<ColorTokens>;
  readonly typography: Partial<TypographyTokens>;
  readonly space: Partial<SpaceTokens>;
  readonly radius: Partial<RadiusTokens>;
  readonly motion: Partial<MotionTokens>;
}

const CURVES: Readonly<Record<ThemeEasing, CubicBezier>> = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

const EASING_KEYS: Readonly<Record<string, "easeOut" | "easeIn" | "easeInOut">> = {
  out: "easeOut",
  "ease-out": "easeOut",
  in: "easeIn",
  "ease-in": "easeIn",
  "in-out": "easeInOut",
  "ease-in-out": "easeInOut",
  easeOut: "easeOut",
  easeIn: "easeIn",
  easeInOut: "easeInOut",
};

const DURATION_KEYS: Readonly<Record<string, "durationMicro" | "durationComponent" | "durationLayout">> = {
  micro: "durationMicro",
  component: "durationComponent",
  layout: "durationLayout",
  durationMicro: "durationMicro",
  durationComponent: "durationComponent",
  durationLayout: "durationLayout",
};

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
    const override: ThemeOverride = { id: theme.id, mode: theme.mode, color: {}, typography: {}, space: {}, radius: {}, motion: {} };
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
    const display = theme.fonts.display ?? theme.fonts.heading ?? ui;
    if (display) typography.fontDisplay = `${display}, ${reference.typography.fontDisplay}`;
    const mono = theme.fonts.mono ?? theme.fonts.code;
    if (mono) typography.fontMono = `${mono}, ${reference.typography.fontMono}`;
    const space: Partial<Record<keyof SpaceTokens, string>> = {};
    for (const [name, value] of Object.entries(theme.spacing ?? {})) {
      if (name in reference.space) space[name as keyof SpaceTokens] = `${value}px`;
    }
    const radius: Partial<Record<keyof RadiusTokens, string>> = {};
    for (const [name, value] of Object.entries(theme.radii)) {
      if (name in reference.radius) radius[name as keyof RadiusTokens] = `${value}px`;
    }
    const motion: { -readonly [K in keyof MotionTokens]?: MotionTokens[K] } = {};
    for (const [name, value] of Object.entries(theme.durations)) {
      const key = DURATION_KEYS[name] ?? DURATION_KEYS[camel(name)];
      if (key) motion[key] = value;
    }
    for (const [name, value] of Object.entries(theme.easings ?? {})) {
      const key = EASING_KEYS[name] ?? EASING_KEYS[camel(name)];
      if (key) motion[key] = CURVES[value];
    }
    return { ...override, color, typography, space, radius, motion };
  }

  apply(base: ThemeTokens, override: ThemeOverride): ThemeTokens {
    return {
      ...base,
      name: override.id,
      color: { ...base.color, ...override.color },
      typography: { ...base.typography, ...override.typography },
      space: { ...base.space, ...override.space },
      radius: { ...base.radius, ...override.radius },
      motion: { ...base.motion, ...override.motion },
    };
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
