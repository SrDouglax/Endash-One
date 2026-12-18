export type CubicBezier = readonly [number, number, number, number];

export interface ColorTokens {
  readonly canvas: string;
  readonly canvasDot: string;
  readonly surface: string;
  readonly surfaceRaised: string;
  readonly surfaceSunken: string;
  readonly surfaceHover: string;
  readonly surfacePressed: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly text: string;
  readonly textMuted: string;
  readonly textSubtle: string;
  readonly textOnInverse: string;
  readonly inverse: string;
  readonly focus: string;
  readonly edge: string;
  readonly edgeConsult: string;
  readonly actionCreate: string;
  readonly actionTask: string;
  readonly actionResult: string;
  readonly actionAsk: string;
  readonly actionConsult: string;
  readonly stateIdle: string;
  readonly stateActive: string;
  readonly stateWaiting: string;
  readonly stateDone: string;
  readonly stateError: string;
  readonly stateOverBudget: string;
  readonly warningSurface: string;
  readonly warningText: string;
  readonly dangerSurface: string;
  readonly dangerText: string;
  readonly successSurface: string;
  readonly successText: string;
  readonly highlight: string;
  readonly overlay: string;
}

export interface TypographyTokens {
  readonly fontSans: string;
  readonly fontMono: string;
  readonly sizeCaption: string;
  readonly sizeSmall: string;
  readonly sizeBody: string;
  readonly sizeTitle: string;
  readonly sizeHeading: string;
  readonly weightRegular: string;
  readonly weightMedium: string;
  readonly weightStrong: string;
  readonly lineTight: string;
  readonly lineBody: string;
  readonly trackingTitle: string;
}

export interface SpaceTokens {
  readonly "1": string;
  readonly "2": string;
  readonly "3": string;
  readonly "4": string;
  readonly "5": string;
  readonly "6": string;
  readonly "8": string;
  readonly "10": string;
  readonly "12": string;
  readonly "16": string;
}

export interface RadiusTokens {
  readonly sm: string;
  readonly md: string;
  readonly lg: string;
  readonly xl: string;
  readonly full: string;
}

export interface ShadowTokens {
  readonly node: string;
  readonly nodeHover: string;
  readonly floating: string;
  readonly overlay: string;
}

export interface MotionTokens {
  readonly durationMicro: number;
  readonly durationComponent: number;
  readonly durationLayout: number;
  readonly easeOut: CubicBezier;
  readonly easeIn: CubicBezier;
  readonly easeInOut: CubicBezier;
  readonly springStiffness: number;
  readonly springDamping: number;
}

export interface ThemeTokens {
  readonly name: string;
  readonly scheme: "light" | "dark";
  readonly color: ColorTokens;
  readonly typography: TypographyTokens;
  readonly space: SpaceTokens;
  readonly radius: RadiusTokens;
  readonly shadow: ShadowTokens;
  readonly motion: MotionTokens;
}

const typography: TypographyTokens = {
  fontSans: '"Geist Variable", "Geist", ui-sans-serif, system-ui, sans-serif',
  fontMono: 'ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, monospace',
  sizeCaption: "11px",
  sizeSmall: "12px",
  sizeBody: "13px",
  sizeTitle: "14px",
  sizeHeading: "16px",
  weightRegular: "400",
  weightMedium: "500",
  weightStrong: "600",
  lineTight: "1.2",
  lineBody: "1.5",
  trackingTitle: "-0.01em",
};

const space: SpaceTokens = {
  "1": "4px",
  "2": "8px",
  "3": "12px",
  "4": "16px",
  "5": "20px",
  "6": "24px",
  "8": "32px",
  "10": "40px",
  "12": "48px",
  "16": "64px",
};

const radius: RadiusTokens = {
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  full: "999px",
};

const motion: MotionTokens = {
  durationMicro: 160,
  durationComponent: 260,
  durationLayout: 420,
  easeOut: [0.22, 1, 0.36, 1],
  easeIn: [0.55, 0, 1, 0.45],
  easeInOut: [0.65, 0, 0.35, 1],
  springStiffness: 420,
  springDamping: 34,
};

export const lightTheme: ThemeTokens = {
  name: "Endash light",
  scheme: "light",
  color: {
    canvas: "#f6f6f4",
    canvasDot: "#dcdcd7",
    surface: "#ffffff",
    surfaceRaised: "#ffffff",
    surfaceSunken: "#efefec",
    surfaceHover: "#f2f2ef",
    surfacePressed: "#e8e8e4",
    border: "#e3e3df",
    borderStrong: "#cbcbc5",
    text: "#1a1a18",
    textMuted: "#5c5c57",
    textSubtle: "#71716b",
    textOnInverse: "#fafaf8",
    inverse: "#1a1a18",
    focus: "#2f6fe4",
    edge: "#c9c9c3",
    edgeConsult: "#a99ae6",
    actionCreate: "#1a1a18",
    actionTask: "#2f6fe4",
    actionResult: "#16875a",
    actionAsk: "#b7791f",
    actionConsult: "#7357d4",
    stateIdle: "#a3a39d",
    stateActive: "#1a1a18",
    stateWaiting: "#b7791f",
    stateDone: "#16875a",
    stateError: "#d1432f",
    stateOverBudget: "#c2410c",
    warningSurface: "#fbf3e2",
    warningText: "#8a5a10",
    dangerSurface: "#fbeae7",
    dangerText: "#b3341f",
    successSurface: "#e6f4ed",
    successText: "#106a46",
    highlight: "#e5a325",
    overlay: "rgba(20, 20, 18, 0.28)",
  },
  typography,
  space,
  radius,
  shadow: {
    node: "0 1px 2px rgba(24, 24, 20, 0.04), 0 4px 14px rgba(24, 24, 20, 0.05)",
    nodeHover: "0 1px 2px rgba(24, 24, 20, 0.05), 0 8px 24px rgba(24, 24, 20, 0.08)",
    floating: "0 2px 6px rgba(24, 24, 20, 0.05), 0 12px 32px rgba(24, 24, 20, 0.10)",
    overlay: "0 4px 12px rgba(24, 24, 20, 0.08), 0 24px 64px rgba(24, 24, 20, 0.16)",
  },
  motion,
};

export const darkTheme: ThemeTokens = {
  name: "Endash dark",
  scheme: "dark",
  color: {
    canvas: "#0f1011",
    canvasDot: "#26272a",
    surface: "#18191b",
    surfaceRaised: "#1f2023",
    surfaceSunken: "#131415",
    surfaceHover: "#232427",
    surfacePressed: "#2a2b2f",
    border: "rgba(255, 255, 255, 0.08)",
    borderStrong: "rgba(255, 255, 255, 0.16)",
    text: "#ededeb",
    textMuted: "#a8a8a2",
    textSubtle: "#8d8d87",
    textOnInverse: "#141414",
    inverse: "#ededeb",
    focus: "#6d9bff",
    edge: "#3a3b3f",
    edgeConsult: "#6b5bb0",
    actionCreate: "#ededeb",
    actionTask: "#6d9bff",
    actionResult: "#3fcf8e",
    actionAsk: "#f0b440",
    actionConsult: "#a58cff",
    stateIdle: "#6c6c67",
    stateActive: "#ededeb",
    stateWaiting: "#f0b440",
    stateDone: "#3fcf8e",
    stateError: "#ff6b57",
    stateOverBudget: "#ff8a3d",
    warningSurface: "rgba(240, 180, 64, 0.12)",
    warningText: "#f5c86a",
    dangerSurface: "rgba(255, 107, 87, 0.12)",
    dangerText: "#ff8b7a",
    successSurface: "rgba(63, 207, 142, 0.12)",
    successText: "#6fe0ad",
    highlight: "#f0b440",
    overlay: "rgba(0, 0, 0, 0.5)",
  },
  typography,
  space,
  radius,
  shadow: {
    node: "0 1px 2px rgba(0, 0, 0, 0.3)",
    nodeHover: "0 4px 16px rgba(0, 0, 0, 0.35)",
    floating: "0 8px 28px rgba(0, 0, 0, 0.45)",
    overlay: "0 24px 64px rgba(0, 0, 0, 0.55)",
  },
  motion,
};

export interface ThemePair {
  readonly light: ThemeTokens;
  readonly dark: ThemeTokens;
}

export const defaultThemes: ThemePair = { light: lightTheme, dark: darkTheme };
