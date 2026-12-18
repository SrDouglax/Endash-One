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
  readonly controlStroke: string;
  readonly text: string;
  readonly textMuted: string;
  readonly textSubtle: string;
  readonly textOnInverse: string;
  readonly inverse: string;
  readonly block: string;
  readonly card: string;
  readonly sidebar: string;
  readonly sidebarField: string;
  readonly textOnBlock: string;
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
  readonly fontDisplay: string;
  readonly fontMono: string;
  readonly sizeCaption: string;
  readonly sizeSmall: string;
  readonly sizeBody: string;
  readonly sizeTitle: string;
  readonly sizeHeading: string;
  readonly sizeDisplay: string;
  readonly sizeHero: string;
  readonly weightRegular: string;
  readonly weightMedium: string;
  readonly weightStrong: string;
  readonly weightDisplay: string;
  readonly stretchDisplay: string;
  readonly lineTight: string;
  readonly lineBody: string;
  readonly trackingTitle: string;
  readonly trackingDisplay: string;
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
  readonly easeSettle: CubicBezier;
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
  fontSans: '"Archivo Variable", "Roboto Flex Variable", ui-sans-serif, system-ui, sans-serif',
  fontDisplay: '"Archivo Variable", "Roboto Flex Variable", ui-sans-serif, system-ui, sans-serif',
  fontMono: 'ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, monospace',
  sizeCaption: "11px",
  sizeSmall: "12px",
  sizeBody: "13px",
  sizeTitle: "15px",
  sizeHeading: "20px",
  sizeDisplay: "28px",
  sizeHero: "44px",
  weightRegular: "400",
  weightMedium: "500",
  weightStrong: "600",
  weightDisplay: "500",
  stretchDisplay: "125%",
  lineTight: "1.1",
  lineBody: "1.5",
  trackingTitle: "-0.01em",
  trackingDisplay: "-0.02em",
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
  sm: "0px",
  md: "2px",
  lg: "2px",
  xl: "2px",
  full: "999px",
};

const motion: MotionTokens = {
  durationMicro: 160,
  durationComponent: 260,
  durationLayout: 420,
  easeOut: [0.22, 1, 0.36, 1],
  easeIn: [0.55, 0, 1, 0.45],
  easeInOut: [0.65, 0, 0.35, 1],
  easeSettle: [0.34, 1.56, 0.64, 1],
  springStiffness: 420,
  springDamping: 34,
};

export const lightTheme: ThemeTokens = {
  name: "Endash light",
  scheme: "light",
  color: {
    canvas: "#ffffff",
    canvasDot: "#e6e6e6",
    surface: "#ffffff",
    surfaceRaised: "#ffffff",
    surfaceSunken: "#f3f3f3",
    surfaceHover: "#f0f0f0",
    surfacePressed: "#e4e4e4",
    border: "#e2e2e2",
    borderStrong: "#a3a3a3",
    controlStroke: "#767676",
    text: "#0a0a0a",
    textMuted: "#454545",
    textSubtle: "#666666",
    textOnInverse: "#ffffff",
    inverse: "#0a0a0a",
    block: "#0a0a0a",
    card: "#f2f2f2",
    sidebar: "#f5f5f5",
    sidebarField: "#ffffff",
    textOnBlock: "#ffffff",
    focus: "#666666",
    edge: "#0a0a0a",
    edgeConsult: "#6b4ce6",
    actionCreate: "#0a0a0a",
    actionTask: "#0047ff",
    actionResult: "#00875a",
    actionAsk: "#c77700",
    actionConsult: "#6b4ce6",
    stateIdle: "#9a9a9a",
    stateActive: "#0a0a0a",
    stateWaiting: "#c77700",
    stateDone: "#00875a",
    stateError: "#e10600",
    stateOverBudget: "#d14900",
    warningSurface: "#fff3df",
    warningText: "#8a5200",
    dangerSurface: "#ffe9e7",
    dangerText: "#c00500",
    successSurface: "#e3f5ec",
    successText: "#006b47",
    highlight: "#ffb300",
    overlay: "rgba(10, 10, 10, 0.4)",
  },
  typography,
  space,
  radius,
  shadow: {
    node: "none",
    nodeHover: "none",
    floating: "0 0 0 1px #d4d4d4",
    overlay: "0 0 0 1px #d4d4d4",
  },
  motion,
};

export const darkTheme: ThemeTokens = {
  name: "Endash dark",
  scheme: "dark",
  color: {
    canvas: "#0a0a0a",
    canvasDot: "#232323",
    surface: "#0a0a0a",
    surfaceRaised: "#121212",
    surfaceSunken: "#151515",
    surfaceHover: "#1c1c1c",
    surfacePressed: "#262626",
    border: "#2a2a2a",
    borderStrong: "#474747",
    controlStroke: "#8a8a8a",
    text: "#f5f5f5",
    textMuted: "#c2c2c2",
    textSubtle: "#9a9a9a",
    textOnInverse: "#0a0a0a",
    inverse: "#f5f5f5",
    block: "#262626",
    card: "#131313",
    sidebar: "#171717",
    sidebarField: "#212121",
    textOnBlock: "#f5f5f5",
    focus: "#9a9a9a",
    edge: "#f5f5f5",
    edgeConsult: "#a58cff",
    actionCreate: "#f5f5f5",
    actionTask: "#6f9bff",
    actionResult: "#3fcf8e",
    actionAsk: "#ffb340",
    actionConsult: "#a58cff",
    stateIdle: "#6e6e6e",
    stateActive: "#f5f5f5",
    stateWaiting: "#ffb340",
    stateDone: "#3fcf8e",
    stateError: "#ff5a4f",
    stateOverBudget: "#ff8a3d",
    warningSurface: "#2a1f08",
    warningText: "#ffc766",
    dangerSurface: "#2e0f0d",
    dangerText: "#ff8478",
    successSurface: "#0b2a1d",
    successText: "#6fe0ad",
    highlight: "#ffb340",
    overlay: "rgba(0, 0, 0, 0.6)",
  },
  typography,
  space,
  radius,
  shadow: {
    node: "none",
    nodeHover: "none",
    floating: "0 0 0 1px #333333",
    overlay: "0 0 0 1px #333333",
  },
  motion,
};

export interface ThemePair {
  readonly light: ThemeTokens;
  readonly dark: ThemeTokens;
}

export const defaultThemes: ThemePair = { light: lightTheme, dark: darkTheme };
